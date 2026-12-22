// Supabase RPC 클라이언트 (의존성 없이 fetch만 사용).
// 테이블 직접 접근은 서버에서 막혀 있고, 모든 호출은 RPC로 갑니다.
// config.ts가 비어 있으면 serverEnabled=false이고 아무것도 호출하지 않습니다.

import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, serverEnabled } from "./config";

export { serverEnabled };

const TOKEN_KEY = "not-a-diary-token";
const USERNAME_KEY = "not-a-diary-username";
const SYNCED_AT_KEY = "not-a-diary-synced-at";

export const session = {
  get token(): string | null {
    try { return window.localStorage.getItem(TOKEN_KEY); } catch { return null; }
  },
  get username(): string {
    try { return window.localStorage.getItem(USERNAME_KEY) ?? ""; } catch { return ""; }
  },
  get syncedAt(): string | null {
    try { return window.localStorage.getItem(SYNCED_AT_KEY); } catch { return null; }
  },
  save(token: string, username: string) {
    try {
      window.localStorage.setItem(TOKEN_KEY, token);
      window.localStorage.setItem(USERNAME_KEY, username);
    } catch { /* private mode 등 */ }
  },
  saveSyncedAt(updatedAt: string | null) {
    try {
      if (updatedAt) window.localStorage.setItem(SYNCED_AT_KEY, updatedAt);
      else window.localStorage.removeItem(SYNCED_AT_KEY);
    } catch { /* ignore */ }
  },
  clear() {
    try {
      window.localStorage.removeItem(TOKEN_KEY);
      window.localStorage.removeItem(USERNAME_KEY);
      window.localStorage.removeItem(SYNCED_AT_KEY);
    } catch { /* ignore */ }
  },
  get signedIn(): boolean {
    return serverEnabled && Boolean(this.token);
  },
};

// 서버 예외 메시지를 앱에서 쓰기 좋은 코드로 정규화합니다.
export class ServerError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

const KNOWN_CODES = [
  "invalid_username", "invalid_pin", "username_taken", "invalid_credentials",
  "account_locked", "not_signed_in", "forbidden", "user_not_found",
  "invalid_data", "data_too_large", "invalid_group_name",
  "invite_code_not_found", "invalid_color", "invalid_image", "image_too_large",
];

export async function rpc<T = any>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!serverEnabled) throw new ServerError("server_disabled");
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
      },
      body: JSON.stringify(args),
    });
  } catch {
    throw new ServerError("network_error");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message = String(body?.message ?? "");
    const code = KNOWN_CODES.find((c) => message.includes(c)) ?? "server_error";
    throw new ServerError(code);
  }
  return body as T;
}

// ---------------------------------------------------------------------------
// 계정
// ---------------------------------------------------------------------------

export type AuthResult = { token: string; username: string; isAdmin: boolean };

export async function checkUsername(username: string): Promise<{ available: boolean; reason?: string }> {
  return rpc("check_username", { p_username: username });
}

export async function signup(username: string, pin: string): Promise<AuthResult> {
  const result = await rpc<AuthResult>("signup", { p_username: username, p_pin: pin });
  session.save(result.token, result.username);
  session.saveSyncedAt(null); // 첫 업로드(로컬 데이터 마이그레이션) 표시
  return result;
}

export async function login(username: string, pin: string): Promise<AuthResult> {
  const result = await rpc<AuthResult>("login", { p_username: username, p_pin: pin });
  session.save(result.token, result.username);
  return result;
}

export async function logout(): Promise<void> {
  const token = session.token;
  session.clear();
  if (token && serverEnabled) {
    await rpc("logout", { p_token: token }).catch(() => undefined);
  }
}

export async function changePin(currentPin: string, newPin: string): Promise<void> {
  const result = await rpc<{ token: string }>("change_pin", {
    p_token: session.token, p_current_pin: currentPin, p_new_pin: newPin,
  });
  session.save(result.token, session.username);
}
