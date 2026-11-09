import type { Entitlement } from "./entitlement-client";

export const SUBSCRIPTION_READ_ONLY_CODE = "SUBSCRIPTION_READ_ONLY";
export const SUBSCRIPTION_READ_ONLY_MESSAGE = "Phòng khám đang ở chế độ chỉ xem do thuê bao tạm ngưng hoặc đã lưu trữ. Liên hệ quản trị viên để gia hạn.";

/** Thuê bao tạm ngưng (SUSPENDED) hoặc đã lưu trữ (ARCHIVED) thì chỉ được xem. TRIAL, ACTIVE, GRACE_PERIOD dùng đầy đủ. */
export function isReadOnlyStatus(status: Entitlement["status"] | undefined): boolean {
  return status === "SUSPENDED" || status === "ARCHIVED";
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Request nào bị chặn khi chỉ xem: mọi phương thức ghi vào /api/*. Route /api/auth/* (đăng nhập, đăng xuất, đổi mật khẩu,
 * làm mới phiên) nằm ngoài matcher của proxy nên luôn đi qua, người dùng vẫn đăng xuất được.
 */
/** POST nhưng chỉ đọc: chạy/xuất báo cáo (nhận định nghĩa trong body, không ghi dữ liệu) nên vẫn dùng được khi chỉ xem. */
const READ_ONLY_POST_PATHS = new Set(["/api/reports/run"]);

export function isWriteApiRequest(method: string, pathname: string): boolean {
  if (READ_ONLY_POST_PATHS.has(pathname)) return false;
  return pathname.startsWith("/api/") && !SAFE_METHODS.has(method.toUpperCase());
}
