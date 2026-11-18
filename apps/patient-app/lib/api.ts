import type { KeyValueStore } from "./kv";

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly retryAfterSeconds?: number) { super(message); }
}

export type Tokens = { accessToken: string; refreshToken: string; expiresIn: number };
const REFRESH_KEY = "thhealth.refresh-token";
/** Làm mới sớm hơn hạn một chút để không gửi request bằng token sắp hết hạn. */
const EXPIRY_SKEW_MS = 30_000;

type Options = { baseUrl: string; store: KeyValueStore; fetchFn?: typeof fetch; now?: () => number; onSessionLost?: () => void; deviceLabel?: string };

/**
 * Client gọi patient-api. Giữ access token trong bộ nhớ, refresh token trong kho an toàn; tự làm mới khi sắp hết hạn hoặc gặp 401
 * (chỉ một lần làm mới tại một thời điểm dù nhiều request cùng cần). Refresh token xoay vòng nên phải lưu bản mới ngay.
 */
export function createApiClient(options: Options) {
  const { baseUrl, store, fetchFn = fetch, now = Date.now, onSessionLost, deviceLabel } = options;
  let access: { token: string; expiresAt: number } | null = null;
  let refreshing: Promise<boolean> | null = null;

  async function send(path: string, init: { method?: string; body?: unknown; token?: string | null }): Promise<Response> {
    try {
      return await fetchFn(`${baseUrl.replace(/\/$/, "")}${path}`, {
        method: init.method ?? "GET",
        headers: { "content-type": "application/json", ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      });
    } catch {
      throw new ApiError(0, "NETWORK", "Không kết nối được máy chủ. Kiểm tra mạng và thử lại.");
    }
  }

  async function toError(response: Response): Promise<ApiError> {
    const body = await response.json().catch(() => null);
    const error = body?.error ?? {};
    return new ApiError(response.status, error.code ?? "ERROR", error.message ?? `Lỗi ${response.status}`, error.retryAfterSeconds);
  }

  function remember(tokens: Tokens) {
    access = { token: tokens.accessToken, expiresAt: now() + tokens.expiresIn * 1000 };
    return store.set(REFRESH_KEY, tokens.refreshToken);
  }

  async function refresh(): Promise<boolean> {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      const refreshToken = await store.get(REFRESH_KEY);
      if (!refreshToken) return false;
      const response = await send("/patient/auth/refresh", { method: "POST", body: { refreshToken, ...(deviceLabel ? { deviceLabel } : {}) } });
      if (response.status === 401) { await signOutLocal(); return false; }
      if (!response.ok) throw await toError(response); // lỗi tạm thời: giữ phiên
      await remember((await response.json()) as Tokens);
      return true;
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  async function signOutLocal() {
    access = null;
    await store.remove(REFRESH_KEY);
    onSessionLost?.();
  }

  async function accessToken(): Promise<string | null> {
    if (access && access.expiresAt - EXPIRY_SKEW_MS > now()) return access.token;
    return (await refresh()) ? access!.token : null;
  }

  async function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    let token = await accessToken();
    if (!token) throw new ApiError(401, "UNAUTHORIZED", "Phiên đăng nhập đã hết hạn.");
    let response = await send(path, { ...init, token });
    if (response.status === 401) {
      access = null;
      token = (await refresh()) ? access!.token : null;
      if (!token) throw new ApiError(401, "UNAUTHORIZED", "Phiên đăng nhập đã hết hạn.");
      response = await send(path, { ...init, token });
    }
    if (!response.ok) throw await toError(response);
    return (await response.json()) as T;
  }

  async function publicRequest<T>(path: string, body: unknown): Promise<T> {
    const response = await send(path, { method: "POST", body });
    if (!response.ok) throw await toError(response);
    return (await response.json()) as T;
  }

  return {
    request,
    requestOtp: (phone: string) => publicRequest<{ expiresInSeconds: number; resendAfterSeconds: number }>("/patient/auth/request-otp", { phone }),
    async verifyOtp(phone: string, code: string) {
      const result = await publicRequest<Tokens & { isNew: boolean; account: { id: string; phone: string } }>("/patient/auth/verify-otp", { phone, code, ...(deviceLabel ? { deviceLabel } : {}) });
      await remember(result);
      return result;
    },
    /** Có phiên đã lưu thì thử làm mới để biết còn dùng được không. */
    async restore(): Promise<boolean> {
      if (!(await store.get(REFRESH_KEY))) return false;
      try { return await refresh(); } catch { return true; /* chưa biết (mất mạng): vẫn vào app, request sau sẽ làm mới */ }
    },
    async logout() {
      const refreshToken = await store.get(REFRESH_KEY);
      if (refreshToken) await send("/patient/auth/logout", { method: "POST", body: { refreshToken } }).catch(() => undefined);
      access = null;
      await store.remove(REFRESH_KEY);
    },
  };
}
export type ApiClient = ReturnType<typeof createApiClient>;
