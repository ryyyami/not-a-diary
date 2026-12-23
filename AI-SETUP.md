# not a diary 아이디어 AI 정리 켜는 법

구조: 앱 → Supabase Edge Function(`dynamic-service`) → Gemini.
AI 키는 Edge Function secret에만 있고 앱 코드에는 없습니다.
관리자(`is_admin=true`, Ryangki) 로그인 토큰일 때만 서버가 호출을 허용합니다.
함수/키가 없으면 앱은 지금까지처럼 수동 저장만 됩니다 (AI 체크 실패해도 저장은 유지).

## 1. Gemini 무료 키 발급 (2분)

1. https://aistudio.google.com 접속 → 구글 계정 로그인
2. 왼쪽 **Get API key** → **Create API key**
3. 키 복사 (`AIza...`로 시작). ⚠️ 이 키는 뮤키한테 보내지 마세요. 아래 secret에만 넣습니다.
   - 무료 티어라 카드 등록 없이 쓸 수 있고, 하루 수백~1,500회 수준 제한이 있습니다.
   - 무료 티어는 입력 데이터가 구글 제품 개선에 쓰일 수 있다는 조건이 있습니다.
     카톡 캡처처럼 민감한 건 넣기 전에 한 번 생각해 주세요.

## 2. Supabase에 secret 등록

1. Supabase 대시보드 → not-a-diary 프로젝트 → 왼쪽 **Edge Functions** → **Secrets**
   (안 보이면 Project Settings → Edge Functions)
2. **Add new secret**:
   - Name: `GEMINI_API_KEY`
   - Value: 1번에서 복사한 키
3. **Save**

## 3. Edge Function 배포 (복붙으로 가능)

1. 왼쪽 **Edge Functions** → **Deploy a new function** → **Via Editor**
2. Function name: `dynamic-service` (정확히 이 이름)
3. 기본 템플릿 코드를 지우고, `supabase/functions/dynamic-service/index.ts`
   파일 내용 전체를 붙여넣기
4. **Deploy function** 클릭 → 성공 메시지 확인
5. 배포된 함수 → **Settings** (또는 Details)에서 **Verify JWT**를 **끄기**
   - 앱 로그인 토큰을 함수 안에서 직접 검증하므로 게이트웨이 JWT 검증은 꺼야 합니다.
   - 껐다고 아무나 쓸 수 있는 게 아닙니다. 관리자 토큰이 아니면 함수가 403으로 막습니다.

## 4. 관리자 지정 확인

앱에서 Ryangki로 가입한 뒤 SQL Editor에서 한 번 실행했는지 확인:

```sql
update public.profiles set is_admin = true
 where username_key = lower('Ryangki');
```

## 5. 테스트

1. 폰에서 앱 새로고침 → Ryangki로 로그인 상태인지 확인
2. 아이디어 탭에서 메모/이미지 넣고 **AI 체크 켜고** 저장
3. 폴더 카드에 제목/요약/태그/팔레트/활용 포인트가 채워지면 성공
4. 실패하면 카드는 수동 저장 상태로 남고, 카드 안 AI 다시 버튼으로 재시도할 수 있습니다.
   그래도 안 되면 Edge Functions → dynamic-service → Logs에서 오류를 확인해 주세요.

## 알아둘 것

- 모델은 기본 `gemini-3.5-flash-lite`입니다. 바꾸고 싶으면 secret에
  `GEMINI_MODEL`을 추가해 모델명을 넣으면 됩니다.
- 이미지는 최대 3장까지 AI에 보냅니다 (비용/속도 때문).
- 친구 계정은 AI를 쓸 수 없습니다. 아이디어 탭 자체도 Ryangki에게만 보입니다.
