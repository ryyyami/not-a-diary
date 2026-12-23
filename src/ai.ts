// 아이디어 AI 정리 클라이언트.
// 실제 AI 호출은 Supabase Edge Function(dynamic-service)이 하고, AI 키는
// 그쪽 secret에만 있습니다. 여기서는 앱 로그인 토큰과 메모/이미지를 보내고
// 제목/요약/태그/팔레트/활용 포인트를 받아옵니다.
// 함수가 아직 배포 안 됐거나 키가 없으면 예외를 던지고, 호출 쪽이
// 수동 저장으로 폴백합니다.

import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, serverEnabled } from "./config";
import { session } from "./supabase";

export type AiOrganized = {
  title: string;
  summary: string;
  tags: string[];
  palette: string[];
  usePoint: string;
};

// AI 체크를 켤 수 있는 상태인지 (관리자 로그인). 최종 권한 검사는
// Edge Function이 서버에서 is_admin으로 합니다.
export function aiAvailable(): boolean {
  return serverEnabled && session.signedIn && session.username.trim().toLowerCase() === "ryangki";
}

export async function organizeWithAi(args: {
  memo: string;
  sourceLabel?: string;
  sourceUrl?: string;
  images: { dataBase64: string; mimeType: string }[];
}): Promise<AiOrganized> {
  if (!aiAvailable()) throw new Error("ai_unavailable");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/dynamic-service`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
    },
    body: JSON.stringify({
      token: session.token,
      memo: args.memo,
      sourceLabel: args.sourceLabel ?? "",
      sourceUrl: args.sourceUrl ?? "",
      images: args.images.slice(0, 3),
    }),
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({} as Record<string, unknown>));
    const code = String((errBody as Record<string, unknown>).error ?? "");
    const detail = String((errBody as Record<string, unknown>).detail ?? "");
    throw new Error([`ai_${code || "failed"}_${res.status}`, detail].filter(Boolean).join(": "));
  }
  const body = await res.json();
  return {
    title: String(body.title ?? ""),
    summary: String(body.summary ?? ""),
    tags: Array.isArray(body.tags) ? body.tags.map(String) : [],
    palette: Array.isArray(body.palette) ? body.palette.map(String) : [],
    usePoint: String(body.usePoint ?? ""),
  };
}
