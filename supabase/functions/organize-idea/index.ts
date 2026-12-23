// not a diary — 아이디어 AI 정리 Edge Function
//
// 앱(GitHub Pages)에는 AI 키를 넣을 수 없으므로, 키는 여기 서버 쪽
// secret(GEMINI_API_KEY)으로만 둡니다. 호출자는 앱 로그인 토큰을 보내고,
// 이 함수가 토큰 → 세션 → profiles.is_admin 을 서버에서 검증한 뒤에만
// Gemini를 호출합니다. 관리자(Ryangki)가 아니면 403입니다.
//
// 필요한 secret (Supabase 대시보드 → Edge Functions → Secrets):
//   GEMINI_API_KEY   Google AI Studio에서 발급한 무료 키 (필수)
//   GEMINI_MODEL     선택. 기본값 gemini-3.5-flash-lite (덜 붐빔).
//                    모델이 혼잡하면 다른 모델로 자동 폴백+재시도합니다.
// SUPABASE_URL / service role 키는 Supabase가 자동으로 넣어줍니다.
//
// 배포: 대시보드 → Edge Functions → Deploy a new function → Via Editor
//       이름 dynamic-service, 이 파일 전체 붙여넣기 → Deploy.
//       함수 설정에서 Verify JWT는 꺼주세요 (앱 토큰을 이 함수가 직접 검증합니다).

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function serviceKey(): string {
  const direct = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (direct) return direct;
  // 새 키 체계 프로젝트는 SUPABASE_SECRET_KEYS(JSON)로 들어올 수 있습니다.
  try {
    const parsed = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    return String(parsed.default ?? Object.values(parsed)[0] ?? "");
  } catch {
    return "";
  }
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// 토큰이 관리자 세션인지 서버에서 확인합니다. 테이블은 RLS로 잠겨 있어
// service role 키로만 조회할 수 있습니다.
async function requireAdmin(token: string): Promise<"ok" | "not_signed_in" | "not_admin" | "server_config"> {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const key = serviceKey();
  if (!url || !key) return "server_config";
  if (!token) return "not_signed_in";
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const hash = await sha256Hex(token);
  const sessionRes = await fetch(
    `${url}/rest/v1/sessions?token_hash=eq.${hash}&expires_at=gt.${new Date().toISOString()}&select=user_id`,
    { headers },
  );
  if (!sessionRes.ok) return "server_config";
  const sessions = await sessionRes.json().catch(() => []);
  const userId = sessions?.[0]?.user_id;
  if (!userId) return "not_signed_in";
  const profileRes = await fetch(
    `${url}/rest/v1/profiles?id=eq.${userId}&select=is_admin`,
    { headers },
  );
  if (!profileRes.ok) return "server_config";
  const profiles = await profileRes.json().catch(() => []);
  return profiles?.[0]?.is_admin === true ? "ok" : "not_admin";
}

type ImageInput = { dataBase64: string; mimeType: string };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const geminiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
  if (!geminiKey) return json({ error: "ai_not_configured" }, 503);

  let body: {
    token?: string;
    memo?: string;
    sourceLabel?: string;
    sourceUrl?: string;
    images?: ImageInput[];
  };
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const auth = await requireAdmin(String(body.token ?? ""));
  if (auth !== "ok") return json({ error: auth }, auth === "server_config" ? 500 : 403);

  const memo = String(body.memo ?? "").slice(0, 8000);
  const images = (Array.isArray(body.images) ? body.images : [])
    .filter((i) => i && typeof i.dataBase64 === "string" && i.dataBase64.length < 4_000_000)
    .slice(0, 3);
  if (!memo.trim() && images.length === 0) return json({ error: "empty_input" }, 400);

  const prompt = [
    "너는 디자인 아이디어 아카이브를 정리하는 도우미야.",
    "아래 메모와 이미지를 보고 JSON만 출력해. 다른 설명은 쓰지 마.",
    '형식: {"title":"short english title","summary":"2-3문장 요약","tags":["태그",...],"palette":["#rrggbb",...],"usePoint":"활용 포인트 한 문장"}',
    "규칙: title은 핵심만 담은 짧은 영어 제목으로, 2-5단어·24자 이내, 영어만 사용하고 한국어는 넣지 마. 문장형 설명이 아니라 키워드형으로. 예: \"checker tape mood\", \"pink star stickers\". summary와 usePoint는 한국어 유지. tags는 3-6개, 한국어 또는 영어 단어. palette는 이미지/메모에서 뽑은 대표 색 3-5개 hex. usePoint는 카페/다이어리/디자인 작업에 어떻게 쓸지 구체적으로.",
    body.sourceLabel ? `출처: ${String(body.sourceLabel).slice(0, 200)}` : "",
    body.sourceUrl ? `원본 링크: ${String(body.sourceUrl).slice(0, 500)}` : "",
    memo ? `메모:\n${memo}` : "메모 없음 (이미지만 있음)",
  ].filter(Boolean).join("\n");

  const parts: unknown[] = [{ text: prompt }];
  for (const img of images) {
    parts.push({
      inlineData: {
        mimeType: /^image\/(jpeg|png|webp)$/.test(img.mimeType) ? img.mimeType : "image/jpeg",
        data: img.dataBase64,
      },
    });
  }

  // 모델 폴백: 기본은 덜 붐비는 flash-lite. 혼잡(429/503/high demand)이면
  // 잠깐 쉬고 재시도한 뒤 다음 모델로 넘어갑니다.
  const preferred = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";
  const models = [...new Set([preferred, "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest"])];
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let aiBody: { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null = null;
  let lastStatus = 0;
  let lastDetail = "";
  outer:
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const aiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.4 },
          }),
        },
      ).catch(() => null);
      if (aiRes?.ok) {
        aiBody = await aiRes.json().catch(() => null);
        if (aiBody) break outer;
        lastStatus = 502; lastDetail = "empty response";
        continue;
      }
      lastStatus = aiRes?.status ?? 0;
      const errText = aiRes ? await aiRes.text().catch(() => "") : "network error";
      try { lastDetail = String(JSON.parse(errText)?.error?.message ?? "").slice(0, 200); } catch { lastDetail = errText.slice(0, 200); }
      const busy = lastStatus === 429 || lastStatus === 503 || /high demand|overloaded|quota/i.test(lastDetail);
      const unavailable = lastStatus === 404 || /no longer available|not available|not found|unsupported|deprecated/i.test(lastDetail);
      // 모델 사용 불가면 재시도 없이 다음 모델로
      if (unavailable) break;
      // 키 오류 등 재시도해도 안 되는 건 바로 중단
      if (!busy && lastStatus >= 400 && lastStatus < 500) break outer;
      if (attempt === 0) await sleep(1200);
    }
  }
  if (!aiBody) {
    return json({ error: "gemini_failed", status: lastStatus, detail: lastDetail }, 502);
  }
  const text = aiBody?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text);
  } catch {
    return json({ error: "ai_bad_output" }, 502);
  }

  const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
  const list = (v: unknown, max: number) =>
    (Array.isArray(v) ? v : []).map((x) => str(x, 40)).filter(Boolean).slice(0, max);
  return json({
    title: str(parsed.title, 32),
    summary: str(parsed.summary, 600),
    tags: list(parsed.tags, 6),
    palette: list(parsed.palette, 5).filter((h) => /^#[0-9a-fA-F]{6}$/.test(h)),
    usePoint: str(parsed.usePoint, 300),
  });
});
