# not a diary 서버 연동 켜는 법 (Supabase)

아이디 중복 확인, 다른 기기 로그인 시 데이터 연동, 그룹 완성작 공유를 켜는 단계입니다.
cafe-luke랑은 별개 프로젝트로 만드는 걸 추천합니다 (데이터가 섞이지 않게).

## 1. Supabase 프로젝트 만들기

1. https://supabase.com 접속 → 로그인
2. **New project** 클릭
3. 이름: `not-a-diary` (아무거나 가능)
4. Database Password: 아무거나 정해서 **개인 메모에만** 보관 (뮤키한테 주지 마세요)
5. Region: 가까운 곳 (예: Northeast Asia (Seoul) 또는 Singapore)
6. **Create new project** → 1~2분 기다리기

## 2. SQL 실행하기

1. 왼쪽 메뉴 **SQL Editor** 클릭
2. `supabase-schema.sql` 파일 내용 전체를 복사해서 붙여넣기
3. **Run** 클릭 → 성공 메시지 확인 (여러 번 실행해도 안전합니다)

## 3. URL과 키 복사해서 뮤키한테 주기

1. 왼쪽 메뉴 **Project Settings** (톱니바퀴) → **API** (또는 **Data API**)
2. 아래 두 개만 복사해서 뮤키한테 보내기
   - **Project URL** (예: `https://abcdefghijkl.supabase.co`)
   - **publishable key** (예: `sb_publishable_...`) — 구버전 화면이면 **anon public** 키
3. ⚠️ **service_role / secret 키, DB 비밀번호는 절대 보내지 마세요.**
   publishable 키는 브라우저에 공개돼도 되는 키이고, 실제 권한 검사는 서버가 합니다.

## 4. 뮤키가 할 일 (키 받은 뒤)

1. `src/config.ts`에 URL/키 입력
2. 로그인/가입 화면 연결 (아이디 중복 확인 포함)
3. 첫 로그인 때 지금 폰에 있는 로컬 데이터 자동 업로드
4. 그룹 탭을 서버 그룹으로 전환
5. 빌드 + 재배포 + 다른 기기에서 로그인해 연동 확인

## 5. 관리자 지정 (가입한 뒤 한 번)

앱에서 본인 아이디(예: `Ryangki`)로 가입한 뒤, SQL Editor에서 실행:

```sql
update public.profiles set is_admin = true
 where username_key = lower('Ryangki');
```

관리자가 할 수 있는 건 친구 계정 잠금 해제/PIN 초기화뿐이고,
남의 일기 데이터는 관리자도 볼 수 없습니다.

## 알아둘 것

- 로그인: 아이디(영문/숫자/`_.-`, 2~24자, 대소문자 구분 없이 중복 불가) + PIN(숫자 4~8자리)
- PIN 5회 틀리면 15분 잠금
- 데이터는 사용자별 JSON 한 덩어리로 동기화됩니다. 두 기기에서 동시에 고치면
  나중에 저장한 쪽이 충돌로 표시되고, 덮어쓸지 고를 수 있게 만들 예정입니다.
- 그룹 공유는 완성작 압축 이미지 한 장만 올라갑니다 (장당 최대 약 2MB).
  원본 사진/레이어는 공유되지 않습니다.
- 무료 플랜 용량(500MB)이 차면 오래된 공유 이미지를 지우는 식으로 관리하면 됩니다.
