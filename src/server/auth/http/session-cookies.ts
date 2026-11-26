import { ACCESS_EXPIRES_COOKIE, REFRESH_COOKIE, SESSION_COOKIE } from "../domain/session";

/** Gắn cookie phiên web (access, refresh, mốc hết hạn) vào phản hồi. Dùng chung cho đăng nhập bằng mật khẩu và SSO. */
export function appendSessionCookies(headers: Headers, session: { token: string; refreshToken: string; expiresAt: Date }) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  headers.append("set-cookie", `${SESSION_COOKIE}=${session.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=900${secure}`);
  headers.append("set-cookie", `${REFRESH_COOKIE}=${session.refreshToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secure}`);
  headers.append("set-cookie", `${ACCESS_EXPIRES_COOKIE}=${session.expiresAt.getTime()}; Path=/; SameSite=Lax; Max-Age=900${secure}`);
}
