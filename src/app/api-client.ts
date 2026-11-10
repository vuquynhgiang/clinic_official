"use client";

/**
 * Định dạng lỗi chung của mọi API route trong dự án — xem docs/api.md.
 * `candidates` chỉ có ở lỗi DUPLICATE_CANDIDATES/CONFLICT của hồ sơ bệnh nhân,
 * nhưng để ở đây (optional, unknown) để không phải khai báo type riêng cho từng route.
 */
export type ApiErrorBody = { error?: { code?: string; message?: string; candidates?: unknown } };

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; data: ApiErrorBody; networkError?: false }
  | { ok: false; status: 0; data: null; networkError: true };

export type ApiFetchOptions = {
  method?: string;
  body?: unknown;
  /** Gửi kèm header Idempotency-Key khi có; bỏ trống thì không gửi header này. */
  idempotencyKey?: string;
  headers?: Record<string, string>;
};

let refreshPromise: Promise<boolean> | null = null;

/**
 * fetch() dùng chung cho mọi request tới /api/...: set content-type khi có body,
 * gửi Idempotency-Key nhất quán, parse JSON, và không tự throw — trả về ApiResult
 * để caller tự đọc `data.error.code`/`candidates` khi cần xử lý riêng (ví dụ hồ sơ
 * trùng lặp), thay vì chỉ có message chung.
 *
 * Không tự redirect khi 401: một số nơi cần tự quyết định (ví dụ giữ nguyên form
 * đang nhập). Dùng `isUnauthorized(result)` ở nơi gọi để tự xử lý khi cần.
 */
export async function apiFetch<T = unknown>(path: string, options: ApiFetchOptions = {}): Promise<ApiResult<T>> {
  const { method = options.body ? "POST" : "GET", body, idempotencyKey, headers } = options;
  try {
    const request = () => fetch(path, {
      method,
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let response = await request();
    if (response.status === 401 && path !== "/api/auth/refresh") {
      refreshPromise ??= fetch("/api/auth/refresh", { method: "POST" }).then((refreshed) => refreshed.ok).catch(() => false).finally(() => { refreshPromise = null; });
      if (await refreshPromise) response = await request();
    }
    const data = (await response.json().catch(() => ({}))) as T & ApiErrorBody;
    if (response.ok) return { ok: true, status: response.status, data: data as T };
    return { ok: false, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: null, networkError: true };
  }
}

/**
 * fetch() trả về nguyên `Response` nhưng tự làm mới phiên một lần khi gặp 401 (access token chỉ sống 15 phút) rồi gửi lại.
 * Dành cho màn hình đang dùng fetch thô; màn mới nên dùng `apiFetch`.
 */
export async function fetchWithRefresh(input: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  if (response.status !== 401) return response;
  refreshPromise ??= fetch("/api/auth/refresh", { method: "POST" }).then((refreshed) => refreshed.ok).catch(() => false).finally(() => { refreshPromise = null; });
  return (await refreshPromise) ? fetch(input, init) : response;
}

/** Thông báo lỗi chung để hiển thị, ưu tiên message từ backend, rồi lỗi kết nối, rồi fallback. */
export function apiErrorMessage(result: ApiResult<unknown>, fallback: string): string {
  if (result.ok) return "";
  if (result.networkError) return "Không thể kết nối tới máy chủ.";
  return result.data?.error?.message ?? fallback;
}

export function isUnauthorized(result: ApiResult<unknown>): boolean {
  return !result.ok && result.status === 401;
}
