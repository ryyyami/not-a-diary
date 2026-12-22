-- ============================================================================
-- not a diary — Supabase schema
-- 아이디 + PIN 로그인, 기기 간 데이터 연동, 그룹 완성작 공유
--
-- 실행 방법: Supabase 대시보드 → SQL Editor → 이 파일 전체 붙여넣기 → Run
-- 여러 번 실행해도 안전하게 만들었습니다 (idempotent).
--
-- 보안 원칙 (cafe-luke에서 배운 것 적용)
--  1. 테이블은 anon/authenticated 역할에 직접 열지 않습니다.
--     RLS를 켜고 정책을 만들지 않으므로 REST로 테이블을 직접 읽을 수 없습니다.
--  2. 모든 접근은 아래 RPC 함수(security definer)로만 합니다.
--     각 RPC가 토큰을 서버에서 검증하고, 본인 데이터/소속 그룹만 반환합니다.
--  3. PIN은 bcrypt 해시로만 저장합니다. 토큰은 SHA-256 해시로만 저장합니다.
--     원본 PIN/토큰은 DB에 남지 않습니다.
--  4. 로그인 실패 5회 → 15분 잠금. 로그인 실패 메시지는
--     아이디 존재 여부를 알려주지 않도록 하나로 통일했습니다.
--  5. 관리자(is_admin)는 남의 일기 데이터를 볼 수 없습니다.
--     할 수 있는 건 PIN 잠금 해제/초기화뿐입니다.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ----------------------------------------------------------------------------
-- 테이블
-- ----------------------------------------------------------------------------

create table if not exists public.profiles (
  id            uuid primary key default gen_random_uuid(),
  username      text not null,               -- 표시용 원본 표기
  username_key  text not null unique,        -- 소문자 정규화 (중복 확인 기준)
  pin_hash      text not null,
  is_admin      boolean not null default false,
  failed_logins int  not null default 0,
  locked_until  timestamptz,
  created_at    timestamptz not null default now(),
  constraint profiles_username_len check (char_length(username) between 2 and 24),
  constraint profiles_username_chars check (username ~ '^[A-Za-z0-9_.-]+$')
);

create table if not exists public.sessions (
  token_hash text primary key,               -- 토큰 원본이 아닌 SHA-256 해시
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '180 days')
);
create index if not exists sessions_user_idx on public.sessions(user_id);

-- 사용자별 앱 데이터 전체 (다이어리/폴라로이드/우표/스티커/아이디어/설정).
-- 그룹은 아래 테이블들로 따로 관리하므로 이 JSON에는 넣지 않습니다.
create table if not exists public.user_data (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint user_data_size check (pg_column_size(data) <= 26214400)  -- 25MB
);

create table if not exists public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 40),
  invite_code text not null unique,
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id     uuid not null references public.groups(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  folder_color text not null default '#e3d3ae',
  joined_at    timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user_idx on public.group_members(user_id);

-- 그룹에 공유된 완성작. 압축 이미지 한 장(data URL)만 저장합니다.
-- 원본 사진/레이어/낙서는 공유되지 않습니다.
create table if not exists public.shared_posts (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.groups(id) on delete cascade,
  author_id  uuid not null references public.profiles(id) on delete cascade,
  image_url  text not null check (char_length(image_url) <= 2097152),  -- 약 2MB
  caption    text not null default '' check (char_length(caption) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists shared_posts_group_idx on public.shared_posts(group_id, created_at desc);

-- ----------------------------------------------------------------------------
-- RLS: 켜기만 하고 정책은 만들지 않습니다.
-- → anon 키로는 어떤 테이블도 직접 읽거나 쓸 수 없습니다. RPC만 통로입니다.
-- ----------------------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.sessions      enable row level security;
alter table public.user_data     enable row level security;
alter table public.groups        enable row level security;
alter table public.group_members enable row level security;
alter table public.shared_posts  enable row level security;

revoke all on public.profiles, public.sessions, public.user_data,
              public.groups, public.group_members, public.shared_posts
  from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 내부 헬퍼 (클라이언트에 공개하지 않음)
-- ----------------------------------------------------------------------------

create or replace function public._hash_token(p_token text)
returns text language sql immutable set search_path = public, extensions as
$$ select encode(digest(p_token, 'sha256'), 'hex') $$;

-- 토큰 → 사용자 id. 없거나 만료됐으면 예외.
create or replace function public._require_user(p_token text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare v_user uuid;
begin
  if p_token is null or p_token = '' then
    raise exception 'not_signed_in';
  end if;
  select user_id into v_user
    from public.sessions
   where token_hash = public._hash_token(p_token)
     and expires_at > now();
  if v_user is null then
    raise exception 'not_signed_in';
  end if;
  return v_user;
end $$;

create or replace function public._new_session(p_user uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_token text;
begin
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into public.sessions (token_hash, user_id)
  values (public._hash_token(v_token), p_user);
  -- 만료된 세션 정리
  delete from public.sessions where user_id = p_user and expires_at <= now();
  return v_token;
end $$;

create or replace function public._make_invite_code()
returns text language plpgsql security definer set search_path = public, extensions as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text; i int;
begin
  loop
    v_code := 'GRP-';
    for i in 1..6 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.groups where invite_code = v_code);
  end loop;
  return v_code;
end $$;

revoke all on function public._hash_token(text)    from public, anon, authenticated;
revoke all on function public._require_user(text)  from public, anon, authenticated;
revoke all on function public._new_session(uuid)   from public, anon, authenticated;
revoke all on function public._make_invite_code()  from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 계정: 아이디 중복 확인 / 가입 / 로그인 / 로그아웃 / PIN 변경
-- ----------------------------------------------------------------------------

-- 아이디 중복 확인. 가입 화면에서 입력할 때마다 호출해도 됩니다.
create or replace function public.check_username(p_username text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_key text := lower(trim(coalesce(p_username, '')));
begin
  if v_key !~ '^[a-z0-9_.-]{2,24}$' then
    return jsonb_build_object('available', false, 'reason', 'invalid');
  end if;
  if exists (select 1 from public.profiles where username_key = v_key) then
    return jsonb_build_object('available', false, 'reason', 'taken');
  end if;
  return jsonb_build_object('available', true);
end $$;

create or replace function public.signup(p_username text, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_name text := trim(coalesce(p_username, ''));
  v_key  text := lower(trim(coalesce(p_username, '')));
  v_id   uuid;
begin
  if v_key !~ '^[a-z0-9_.-]{2,24}$' then
    raise exception 'invalid_username';
  end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4,8}$' then
    raise exception 'invalid_pin';
  end if;
  insert into public.profiles (username, username_key, pin_hash)
  values (v_name, v_key, crypt(p_pin, gen_salt('bf', 10)))
  returning id into v_id;
  insert into public.user_data (user_id) values (v_id);
  return jsonb_build_object(
    'token', public._new_session(v_id),
    'username', v_name,
    'isAdmin', false
  );
exception when unique_violation then
  raise exception 'username_taken';
end $$;

create or replace function public.login(p_username text, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_key text := lower(trim(coalesce(p_username, '')));
  v_row public.profiles%rowtype;
begin
  select * into v_row from public.profiles where username_key = v_key;
  -- 아이디가 없어도 PIN이 틀려도 같은 메시지 (존재 여부 비공개)
  if not found then
    raise exception 'invalid_credentials';
  end if;
  if v_row.locked_until is not null and v_row.locked_until > now() then
    raise exception 'account_locked';
  end if;
  if v_row.pin_hash <> crypt(coalesce(p_pin, ''), v_row.pin_hash) then
    update public.profiles
       set failed_logins = failed_logins + 1,
           locked_until = case when failed_logins + 1 >= 5
                               then now() + interval '15 minutes' else locked_until end
     where id = v_row.id;
    raise exception 'invalid_credentials';
  end if;
  update public.profiles set failed_logins = 0, locked_until = null where id = v_row.id;
  return jsonb_build_object(
    'token', public._new_session(v_row.id),
    'username', v_row.username,
    'isAdmin', v_row.is_admin
  );
end $$;

create or replace function public.logout(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
begin
  delete from public.sessions where token_hash = public._hash_token(coalesce(p_token, ''));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.change_pin(p_token text, p_current_pin text, p_new_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_user uuid := public._require_user(p_token); v_hash text;
begin
  if coalesce(p_new_pin, '') !~ '^[0-9]{4,8}$' then
    raise exception 'invalid_pin';
  end if;
  select pin_hash into v_hash from public.profiles where id = v_user;
  if v_hash <> crypt(coalesce(p_current_pin, ''), v_hash) then
    raise exception 'invalid_credentials';
  end if;
  update public.profiles
     set pin_hash = crypt(p_new_pin, gen_salt('bf', 10)),
         failed_logins = 0, locked_until = null
   where id = v_user;
  -- 다른 기기 세션은 전부 끊고, 지금 기기만 새 토큰 발급
  delete from public.sessions where user_id = v_user;
  return jsonb_build_object('token', public._new_session(v_user));
end $$;

-- 관리자 전용: 잠긴 계정 풀기 / PIN 초기화.
-- 관리자는 남의 데이터를 볼 수 없고, 이 두 가지만 할 수 있습니다.
create or replace function public.admin_unlock(p_token text, p_username text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_user uuid := public._require_user(p_token);
begin
  if not exists (select 1 from public.profiles where id = v_user and is_admin) then
    raise exception 'forbidden';
  end if;
  update public.profiles set failed_logins = 0, locked_until = null
   where username_key = lower(trim(coalesce(p_username, '')));
  if not found then raise exception 'user_not_found'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_reset_pin(p_token text, p_username text, p_new_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_user uuid := public._require_user(p_token); v_target uuid;
begin
  if not exists (select 1 from public.profiles where id = v_user and is_admin) then
    raise exception 'forbidden';
  end if;
  if coalesce(p_new_pin, '') !~ '^[0-9]{4,8}$' then
    raise exception 'invalid_pin';
  end if;
  update public.profiles
     set pin_hash = crypt(p_new_pin, gen_salt('bf', 10)),
         failed_logins = 0, locked_until = null
   where username_key = lower(trim(coalesce(p_username, '')))
  returning id into v_target;
  if v_target is null then raise exception 'user_not_found'; end if;
  delete from public.sessions where user_id = v_target;
  return jsonb_build_object('ok', true);
end $$;

-- ----------------------------------------------------------------------------
-- 내 데이터 연동 (기기 간 동기화)
-- ----------------------------------------------------------------------------

create or replace function public.get_my_data(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_user uuid := public._require_user(p_token); v_row public.user_data%rowtype;
begin
  select * into v_row from public.user_data where user_id = v_user;
  if not found then
    insert into public.user_data (user_id) values (v_user) returning * into v_row;
  end if;
  return jsonb_build_object('data', v_row.data, 'updatedAt', v_row.updated_at);
end $$;

-- p_expected_updated_at: 클라이언트가 마지막으로 본 서버 updated_at.
-- 다른 기기가 먼저 저장했으면 덮어쓰지 않고 conflict를 돌려줍니다.
-- 처음 업로드(마이그레이션)할 때는 null로 보내면 무조건 저장합니다.
create or replace function public.save_my_data(
  p_token text, p_data jsonb, p_expected_updated_at timestamptz default null
)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_user uuid := public._require_user(p_token);
  v_current timestamptz;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'invalid_data';
  end if;
  if pg_column_size(p_data) > 26214400 then
    raise exception 'data_too_large';
  end if;
  insert into public.user_data (user_id) values (v_user)
  on conflict (user_id) do nothing;
  select updated_at into v_current from public.user_data where user_id = v_user for update;
  if p_expected_updated_at is not null and v_current <> p_expected_updated_at then
    return jsonb_build_object('ok', false, 'conflict', true, 'updatedAt', v_current);
  end if;
  update public.user_data set data = p_data, updated_at = now()
   where user_id = v_user
  returning updated_at into v_current;
  return jsonb_build_object('ok', true, 'updatedAt', v_current);
end $$;

-- ----------------------------------------------------------------------------
-- 그룹: 만들기 / 초대 코드로 가입 / 목록 / 나가기 / 삭제 / 멤버 관리
-- ----------------------------------------------------------------------------

create or replace function public.create_group(p_token text, p_name text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_user uuid := public._require_user(p_token);
  v_name text := trim(coalesce(p_name, ''));
  v_id uuid; v_code text;
begin
  if char_length(v_name) not between 1 and 40 then
    raise exception 'invalid_group_name';
  end if;
  v_code := public._make_invite_code();
  insert into public.groups (name, invite_code, owner_id)
  values (v_name, v_code, v_user) returning id into v_id;
  insert into public.group_members (group_id, user_id) values (v_id, v_user);
  return jsonb_build_object('id', v_id, 'inviteCode', v_code);
end $$;

create or replace function public.join_group(p_token text, p_invite_code text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_user uuid := public._require_user(p_token);
  v_group public.groups%rowtype;
begin
  select * into v_group from public.groups
   where invite_code = upper(trim(coalesce(p_invite_code, '')));
  if not found then raise exception 'invite_code_not_found'; end if;
  insert into public.group_members (group_id, user_id) values (v_group.id, v_user)
  on conflict (group_id, user_id) do nothing;
  return jsonb_build_object('groupId', v_group.id, 'groupName', v_group.name);
end $$;

-- 초대 코드 재발급 (그룹 주인만). 옛 코드는 바로 무효가 됩니다.
create or replace function public.regenerate_invite_code(p_token text, p_group_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_user uuid := public._require_user(p_token); v_code text;
begin
  if not exists (select 1 from public.groups where id = p_group_id and owner_id = v_user) then
    raise exception 'forbidden';
  end if;
  v_code := public._make_invite_code();
  update public.groups set invite_code = v_code where id = p_group_id;
  return jsonb_build_object('inviteCode', v_code);
end $$;

-- 내가 속한 그룹만, 멤버와 공유 게시물까지 한 번에.
-- 초대 코드는 그룹 주인에게만 보여줍니다.
create or replace function public.list_my_groups(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_user uuid := public._require_user(p_token);
begin
  return coalesce((
    select jsonb_agg(g order by g->>'createdAt' desc)
    from (
      select jsonb_build_object(
        'id', gr.id,
        'name', gr.name,
        'inviteCode', case when gr.owner_id = v_user then gr.invite_code else null end,
        'isOwner', gr.owner_id = v_user,
        'folderColor', me.folder_color,
        'createdAt', gr.created_at,
        'members', coalesce((
          select jsonb_agg(jsonb_build_object(
                   'username', pr.username,
                   'isOwner', pr.id = gr.owner_id,
                   'joinedAt', gm.joined_at) order by gm.joined_at)
            from public.group_members gm
            join public.profiles pr on pr.id = gm.user_id
           where gm.group_id = gr.id
        ), '[]'::jsonb),
        'posts', coalesce((
          select jsonb_agg(jsonb_build_object(
                   'id', sp.id,
                   'imageUrl', sp.image_url,
                   'caption', sp.caption,
                   'authorName', pr.username,
                   'mine', sp.author_id = v_user,
                   'createdAt', sp.created_at) order by sp.created_at desc)
            from public.shared_posts sp
            join public.profiles pr on pr.id = sp.author_id
           where sp.group_id = gr.id
        ), '[]'::jsonb)
      ) as g
      from public.groups gr
      join public.group_members me on me.group_id = gr.id and me.user_id = v_user
    ) sub
  ), '[]'::jsonb);
end $$;

create or replace function public.update_group_folder_color(p_token text, p_group_id uuid, p_color text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_user uuid := public._require_user(p_token);
begin
  if coalesce(p_color, '') !~ '^#[0-9a-fA-F]{6}$' then
    raise exception 'invalid_color';
  end if;
  update public.group_members set folder_color = lower(p_color)
   where group_id = p_group_id and user_id = v_user;
  if not found then raise exception 'forbidden'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- 그룹 나가기. 주인이 나가면 그룹 전체가 삭제됩니다.
create or replace function public.leave_group(p_token text, p_group_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_user uuid := public._require_user(p_token);
begin
  if exists (select 1 from public.groups where id = p_group_id and owner_id = v_user) then
    delete from public.groups where id = p_group_id;
    return jsonb_build_object('ok', true, 'deleted', true);
  end if;
  delete from public.group_members where group_id = p_group_id and user_id = v_user;
  if not found then raise exception 'forbidden'; end if;
  return jsonb_build_object('ok', true, 'deleted', false);
end $$;

-- 멤버 내보내기 (그룹 주인만, 본인은 불가 — 본인은 leave_group 사용)
create or replace function public.remove_group_member(p_token text, p_group_id uuid, p_username text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_user uuid := public._require_user(p_token); v_target uuid;
begin
  if not exists (select 1 from public.groups where id = p_group_id and owner_id = v_user) then
    raise exception 'forbidden';
  end if;
  select id into v_target from public.profiles
   where username_key = lower(trim(coalesce(p_username, '')));
  if v_target is null or v_target = v_user then
    raise exception 'user_not_found';
  end if;
  delete from public.group_members where group_id = p_group_id and user_id = v_target;
  if not found then raise exception 'user_not_found'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- ----------------------------------------------------------------------------
-- 그룹 완성작 공유
-- ----------------------------------------------------------------------------

create or replace function public.share_post(
  p_token text, p_group_id uuid, p_image_url text, p_caption text default ''
)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_user uuid := public._require_user(p_token); v_id uuid;
begin
  if not exists (select 1 from public.group_members
                  where group_id = p_group_id and user_id = v_user) then
    raise exception 'forbidden';
  end if;
  if coalesce(p_image_url, '') !~ '^data:image/(png|jpeg|webp);base64,' then
    raise exception 'invalid_image';
  end if;
  if char_length(p_image_url) > 2097152 then
    raise exception 'image_too_large';
  end if;
  insert into public.shared_posts (group_id, author_id, image_url, caption)
  values (p_group_id, v_user, p_image_url, left(trim(coalesce(p_caption, '')), 200))
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;

-- 게시물 삭제: 쓴 사람 본인 또는 그룹 주인만
create or replace function public.delete_post(p_token text, p_post_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_user uuid := public._require_user(p_token);
begin
  delete from public.shared_posts sp
   using public.groups gr
   where sp.id = p_post_id and gr.id = sp.group_id
     and (sp.author_id = v_user or gr.owner_id = v_user);
  if not found then raise exception 'forbidden'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- ----------------------------------------------------------------------------
-- 공개 RPC 권한: anon(publishable 키)으로 호출 가능하게.
-- 실제 권한 검사는 각 함수 안에서 토큰으로 합니다.
-- ----------------------------------------------------------------------------
grant execute on function
  public.check_username(text),
  public.signup(text, text),
  public.login(text, text),
  public.logout(text),
  public.change_pin(text, text, text),
  public.admin_unlock(text, text),
  public.admin_reset_pin(text, text, text),
  public.get_my_data(text),
  public.save_my_data(text, jsonb, timestamptz),
  public.create_group(text, text),
  public.join_group(text, text),
  public.regenerate_invite_code(text, uuid),
  public.list_my_groups(text),
  public.update_group_folder_color(text, uuid, text),
  public.leave_group(text, uuid),
  public.remove_group_member(text, uuid, text),
  public.share_post(text, uuid, text, text),
  public.delete_post(text, uuid)
to anon, authenticated;

-- ============================================================================
-- 관리자 지정 (가입한 뒤에 한 번만 실행하세요)
-- 아래 Ryangki를 본인 아이디로 바꿔서 SQL Editor에서 실행하면
-- 그 계정이 관리자가 됩니다. 관리자도 남의 일기는 볼 수 없습니다.
--
--   update public.profiles set is_admin = true
--    where username_key = lower('Ryangki');
-- ============================================================================
