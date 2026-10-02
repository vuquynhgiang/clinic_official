import { clearDisplayName, clearRefreshToken, getRefreshToken, saveDisplayName, saveRefreshToken } from "./auth";

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "http://192.168.1.9:3000";
let accessToken: string | null = null;
let refreshPromise: Promise<boolean> | null = null;

type ApiError = { error?: { code?: string; message?: string } };
export class ApiRequestError extends Error { constructor(public status: number, message: string) { super(message); } }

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

export async function mobileFetch<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, { ...init, headers: { ...(init.body && !(init.body instanceof FormData) ? { "content-type": "application/json" } : {}), ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}), ...init.headers } });
  if (response.status === 401 && retry) {
    refreshPromise ??= refreshAccessToken().finally(() => { refreshPromise = null; });
    if (await refreshPromise) return mobileFetch<T>(path, init, false);
  }
  const body = await response.json().catch(() => ({})) as T & ApiError;
  if (!response.ok) throw new ApiRequestError(response.status, body.error?.message ?? "Không thể kết nối máy chủ.");
  return body as T;
}

export async function loginMobile(username: string, password: string) {
  const body = await mobileFetch<{ accessToken: string; refreshToken: string; user: { displayName: string } }>("/api/auth/mobile/login", { method: "POST", body: JSON.stringify({ username, password }) }, false);
  accessToken = body.accessToken;
  await saveRefreshToken(body.refreshToken);
  await saveDisplayName(body.user.displayName);
  return body.user;
}

export function getAccessToken(): string | null { return accessToken; }

export async function logoutMobile() { const token = await getRefreshToken(); if (token) await fetch(`${API_URL}/api/auth/mobile/logout`, { method: "POST", headers: { authorization: `Bearer ${token}` } }); accessToken = null; await clearRefreshToken(); await clearDisplayName(); }
