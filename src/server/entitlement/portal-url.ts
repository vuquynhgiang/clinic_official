/**
 * Liên kết sang cổng quản lý phòng khám của Ecosystem (nơi chủ phòng khám sửa nhân sự, chi nhánh, vai trò).
 * `ECOSYSTEM_PORTAL_URL` là địa chỉ web công khai của Ecosystem (khác ECOSYSTEM_URL là địa chỉ API gọi từ server);
 * chưa đặt hoặc không phải http(s) thì không hiện liên kết.
 */
export function ecosystemPortalLink(path: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.ECOSYSTEM_PORTAL_URL?.trim();
  if (!raw) return null;
  try {
    const base = new URL(raw);
    if (base.protocol !== "http:" && base.protocol !== "https:") return null;
    return `${base.origin}${base.pathname.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
  } catch { return null; }
}

/** Trang trong cổng /clinic của Ecosystem tương ứng với từng tab Cấu hình hệ thống. */
export const PORTAL_PATHS = { branches: "/clinic/settings/company", staff: "/clinic/settings/staff", roles: "/clinic/settings/permissions", subscription: "/clinic/subscription" } as const;
