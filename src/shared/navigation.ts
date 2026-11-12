import type { Permission } from "@/server/authz/permissions";

/** Quyền cần để vào từng mục điều hướng (rbac-spec mục 7.6). Menu, trang chủ và trang 403 dùng chung bảng này. */
export const NAV_PERMISSIONS: Record<string, Permission> = {
  "/patients": "patient.view",
  "/appointments": "appointment.view",
  "/waiting-room": "queue.view",
  "/visits": "visit.view",
  "/debts": "payment.collect",
  "/pharmacy": "pharmacy.dispense",
  "/paraclinical": "paraclinical.perform",
  "/settings/catalogs": "catalog.view",
  "/inventory/stock": "stock.view",
  "/inventory/count": "stock.view",
  "/inventory/operations": "stock.view",
  "/inventory/receipts": "stock.view",
  "/inventory/dispatch": "stock.view",
  "/reports": "report.view",
  "/settings": "org.view",
};

/**
 * Vào được mục "Tổ chức" (doanh nghiệp, chi nhánh, vai trò) khi có ít nhất một quyền quản trị. Không dùng `org.view` làm cổng
 * vì đó là quyền nền của mọi nhân viên (xem banner thuê bao, danh sách chi nhánh).
 */
export const ORGANIZATION_PERMISSIONS: readonly Permission[] = ["org.manage", "workflow.manage", "print.manage", "staff.view", "staff.manage"];

/** Trang đầu tiên người dùng vào được, theo thứ tự ưu tiên công việc hằng ngày; dùng khi họ không có Trợ lý AI ở trang chủ. */
const LANDING_ORDER = ["/appointments", "/waiting-room", "/visits", "/patients", "/inventory/stock", "/settings/catalogs", "/reports", "/settings"];

export function firstAllowedPath(can: (permission: Permission) => boolean): string {
  return LANDING_ORDER.find((path) => can(NAV_PERMISSIONS[path])) ?? "/settings";
}
