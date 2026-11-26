import { clearApiBase, clearDisplayName, clearPersonToken, clearRefreshToken, getRefreshToken, getSavedApiBase, saveApiBase, saveDisplayName, saveRefreshToken } from "./auth";

const DEFAULT_API_URL = process.env.EXPO_PUBLIC_API_URL ?? "http://192.168.1.9:3000";
const TENANT_SCHEME = process.env.EXPO_PUBLIC_TENANT_SCHEME ?? "https";
/** Tên miền gốc để mở rộng dạng ngắn `tên@slug` thành `slug.<gốc>`, ví dụ `thclinic.vn`. */
const TENANT_BASE_DOMAIN = (process.env.EXPO_PUBLIC_TENANT_BASE_DOMAIN ?? "").trim().toLowerCase();
/**
 * Địa chỉ máy chủ. Mỗi phòng khám có tên miền riêng: tên đăng nhập dạng `ten@phongkham.example.vn` cho biết máy chủ là
 * `https://phongkham.example.vn` (lưu lại sau khi đăng nhập thành công). Tên đăng nhập không có @ dùng máy chủ mặc định (EXPO_PUBLIC_API_URL).
 */
export let API_URL = DEFAULT_API_URL;
export function apiBaseForUsername(username: string): string | null {
  const at = username.lastIndexOf("@");
  const suffix = at > 0 ? username.slice(at + 1).trim().toLowerCase() : "";
  const host = suffix && !suffix.includes(".") ? (TENANT_BASE_DOMAIN ? `${suffix}.${TENANT_BASE_DOMAIN}` : "") : suffix;
  return /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d+)?$/.test(host) ? `${TENANT_SCHEME}://${host}` : null;
}
/** Khôi phục máy chủ đã lưu khi mở app (gọi trước bootstrapSession). */
export async function restoreApiBase() { API_URL = (await getSavedApiBase()) || DEFAULT_API_URL; }
let accessToken: string | null = null;
let refreshPromise: Promise<boolean> | null = null;

type ApiError = { error?: { code?: string; message?: string; [key: string]: unknown } };
export class ApiRequestError extends Error { constructor(public status: number, message: string, public code?: string, public details?: unknown) { super(message); } }

async function refreshAccessToken() {
  const refreshToken = await getRefreshToken();
  if (!refreshToken) return false;
  const response = await fetch(`${API_URL}/api/auth/mobile/refresh`, { method: "POST", headers: { authorization: `Bearer ${refreshToken}` } });
  if (!response.ok) { accessToken = null; await clearRefreshToken(); return false; }
  const body = await response.json() as { accessToken: string; refreshToken: string };
  accessToken = body.accessToken;
  await saveRefreshToken(body.refreshToken);
  return true;
}

/**
 * refreshToken được rotate ở mỗi lần refresh thành công; gọi refresh song
 * song từ 2 nơi (vd mobileFetch đang 401-retry và bootstrapSession/AuthImage
 * cùng lúc) khiến request sau dùng token đã bị rotate, bị server coi là
 * reuse và revoke toàn bộ session family. refreshPromise dedupe mọi lệnh
 * gọi refresh về đúng 1 request tại một thời điểm — luôn đi qua hàm này,
 * không gọi refreshAccessToken() trực tiếp ở nơi khác.
 */
function refreshAccessTokenOnce() {
  refreshPromise ??= refreshAccessToken().finally(() => { refreshPromise = null; });
  return refreshPromise;
}

export async function mobileFetch<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, { ...init, headers: { ...(init.body && !(init.body instanceof FormData) ? { "content-type": "application/json" } : {}), ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}), ...init.headers } });
  if (response.status === 401 && retry) {
    if (await refreshAccessTokenOnce()) return mobileFetch<T>(path, init, false);
  }
  const body = await response.json().catch(() => ({})) as T & ApiError;
  if (!response.ok) throw new ApiRequestError(response.status, body.error?.message ?? "Không thể kết nối máy chủ.", body.error?.code, body.error);
  return body as T;
}

export async function loginMobile(username: string, password: string) {
  const previousUrl = API_URL;
  const tenantBase = apiBaseForUsername(username);
  API_URL = tenantBase ?? DEFAULT_API_URL;
  let body;
  try {
    body = await mobileFetch<{ accessToken: string; refreshToken: string; user: { displayName: string } }>("/api/auth/mobile/login", { method: "POST", body: JSON.stringify({ username, password }) }, false);
  } catch (error) { API_URL = previousUrl; throw error; }
  await adoptSession(tenantBase, body);
  return body.user;
}

export type MobileSession = { accessToken: string; refreshToken: string; user: { displayName: string } };

/** Nhận phiên vừa cấp: dùng máy chủ `base` (null = máy chủ mặc định) và lưu refresh token. Dùng chung cho đăng nhập thường và SSO. */
export async function adoptSession(base: string | null, body: MobileSession) {
  API_URL = base ?? DEFAULT_API_URL;
  accessToken = body.accessToken;
  if (base) await saveApiBase(base); else await clearApiBase();
  await saveRefreshToken(body.refreshToken);
  await saveDisplayName(body.user.displayName);
}

/** Thu hồi phiên phòng khám đang dùng (khi đổi sang phòng khám khác), không đụng tới phiên người của tài khoản hệ thống. */
export async function endClinicSession() {
  const token = await getRefreshToken();
  if (token) await fetch(`${API_URL}/api/auth/mobile/logout`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {});
  accessToken = null;
  await clearRefreshToken();
}

export function getAccessToken(): string | null { return accessToken; }

/**
 * accessToken chỉ tồn tại trong RAM (không persist), nên mất sau mỗi lần app
 * reload (Fast Refresh, bị kill, mở lại...). mobileFetch tự phục hồi được vì
 * refresh khi gặp 401, nhưng <Image> tự fetch kèm header, không đi qua
 * mobileFetch nên không tự retry. Gọi hàm này một lần lúc app khởi động để
 * khôi phục accessToken từ refreshToken trước khi màn hình nào cần tới nó.
 */
export async function bootstrapSession(): Promise<boolean> {
  if (accessToken) return true;
  return refreshAccessTokenOnce();
}

/**
 * Buộc lấy accessToken mới (dù đang có sẵn) — dùng khi một request không đi
 * qua mobileFetch (ví dụ <Image>) nhận lỗi 401 vì accessToken đã hết hạn
 * (15 phút) giữa lúc màn hình mở lâu, và cần retry với token mới.
 */
export async function forceRefreshAccessToken(): Promise<boolean> {
  return refreshAccessTokenOnce();
}

export async function logoutMobile() { const token = await getRefreshToken(); if (token) await fetch(`${API_URL}/api/auth/mobile/logout`, { method: "POST", headers: { authorization: `Bearer ${token}` } }); accessToken = null; await clearRefreshToken(); await clearDisplayName(); await clearApiBase(); await clearPersonToken(); API_URL = DEFAULT_API_URL; }

/**
 * Upload file qua XMLHttpRequest thay vì fetch(): Expo SDK 57's global fetch
 * polyfill (winter/fetch) chưa hỗ trợ đúng RN-style FormData file part
 * { uri, name, type } lẫn tạo Blob từ ArrayBuffer trên native, nên multipart
 * upload qua fetch() luôn lỗi (ném "Unsupported FormDataPart implementation"
 * hoặc tạo buffer rỗng). XHR là implementation độc lập của RN, không đi qua
 * polyfill này, và nhận đúng RN-style FormData part như trước giờ.
 */
export async function mobileUploadFile<T>(path: string, fieldName: string, file: { uri: string; name: string; type: string }, retry = true): Promise<T> {
  const formData = new FormData();
  formData.append(fieldName, { uri: file.uri, name: file.name, type: file.type } as unknown as Blob);

  const { status, responseText } = await new Promise<{ status: number; responseText: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}${path}`);
    if (accessToken) xhr.setRequestHeader("authorization", `Bearer ${accessToken}`);
    xhr.onload = () => resolve({ status: xhr.status, responseText: xhr.responseText });
    xhr.onerror = () => reject(new Error("Không thể kết nối máy chủ."));
    xhr.send(formData);
  });

  if (status === 401 && retry) {
    if (await refreshAccessTokenOnce()) return mobileUploadFile<T>(path, fieldName, file, false);
  }
  const body = (() => { try { return JSON.parse(responseText); } catch { return {}; } })() as T & ApiError;
  if (status < 200 || status >= 300) throw new ApiRequestError(status, body.error?.message ?? "Không thể kết nối máy chủ.", body.error?.code, body.error);
  return body as T;
}

/**
 * Tải ảnh cần auth về dạng data URI (base64) để gán thẳng vào <Image
 * source={{uri: dataUri}}>. <Image headers={...}> không dùng được: trên
 * Android, native image loader (OkHttp) gửi request KHÔNG kèm header
 * authorization dù JS truyền source dạng mảng [{uri, headers}] đúng chuẩn —
 * xác nhận qua log server (chỉ thấy header mặc định OkHttp, không có
 * authorization). Đây là giới hạn/bug ở tầng native, không vá được từ JS,
 * nên phải tự fetch ảnh (qua XHR, có header đúng) rồi nhúng base64.
 */
export async function fetchImageAsDataUri(path: string, retry = true): Promise<string> {
  const { status, response } = await new Promise<{ status: number; response: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", `${API_URL}${path}`);
    xhr.responseType = "blob";
    if (accessToken) xhr.setRequestHeader("authorization", `Bearer ${accessToken}`);
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) { resolve({ status: xhr.status, response: "" }); return; }
      const reader = new FileReader();
      reader.onloadend = () => resolve({ status: xhr.status, response: typeof reader.result === "string" ? reader.result : "" });
      reader.onerror = () => reject(new Error("Không thể đọc dữ liệu ảnh."));
      reader.readAsDataURL(xhr.response as Blob);
    };
    xhr.onerror = () => reject(new Error("Không thể kết nối máy chủ."));
    xhr.send();
  });

  if (status === 401 && retry) {
    if (await refreshAccessTokenOnce()) return fetchImageAsDataUri(path, false);
  }
  if (status < 200 || status >= 300) throw new ApiRequestError(status, "Không thể tải ảnh.");
  return response;
}
