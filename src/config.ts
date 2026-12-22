// Supabase 연결 설정.
//
// 사용자가 Supabase 프로젝트를 만들고 supabase-schema.sql을 실행한 뒤
// 아래 두 값을 채우면 서버 연동(아이디 중복 확인 / 기기 간 동기화 /
// 그룹 공유)이 켜집니다. 비어 있으면 지금처럼 로컬 전용으로 동작합니다.
//
// 넣어도 되는 것: Project URL, publishable(anon) key.
// 절대 넣으면 안 되는 것: service_role key, secret key, DB 비밀번호.
// publishable 키는 브라우저에 공개되는 키이고, 실제 권한 검사는
// 서버 RPC가 토큰으로 합니다 (supabase-schema.sql 참고).

export const SUPABASE_URL = "https://hdkyclrvtxdjfoentarq.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_HveNerUJxkRKAsZYajSUMQ_6-sof7Sl";

export const serverEnabled = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
