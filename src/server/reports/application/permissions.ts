import { ReportDomainError } from "../domain/report-errors";

/** Quyền của tính năng báo cáo (xem bao-cao-dong.md mục 3). `dataset.<tên>` gắn với `DatasetDef.permission`. */
export const REPORT_PERMISSIONS = ["report.view", "report.create", "report.manage", "dataset.inventory", "dataset.clinical", "dataset.payment"] as const;
export type ReportPermission = (typeof REPORT_PERMISSIONS)[number];

/**
 * `permissions` (chế độ RBAC enforce): đúng các quyền này mới được dùng; thiếu danh sách thì cho qua như trước khi có RBAC.
 * `shadowPermissions` (chế độ shadow): cho qua nhưng ghi log những lần lẽ ra bị chặn.
 */
export type ReportActor = { id: string; permissions?: ReadonlySet<string>; shadowPermissions?: ReadonlySet<string> };

type PermissionResolver = (actor: ReportActor, permission: string) => boolean;
// Chưa có RBAC và mọi tài khoản hiện là chủ phòng khám nên mặc định cho qua. Khi RBAC ra đời, thay resolver này; test dùng
// setPermissionResolver để mô phỏng người dùng thiếu quyền.
let resolver: PermissionResolver = () => true;
export function setPermissionResolver(next: PermissionResolver | null): void { resolver = next ?? (() => true); }

/**
 * Điểm kiểm tra quyền DUY NHẤT của báo cáo. Mọi route/engine phải gọi qua đây (kể cả khi chạy báo cáo đã lưu của người khác),
 * không kiểm tra ở giao diện.
 */
export function hasPermission(actor: ReportActor, permission: string): boolean {
  if (!resolver(actor, permission)) return false;
  if (actor.permissions) return actor.permissions.has(permission);
  if (actor.shadowPermissions && !actor.shadowPermissions.has(permission)) console.warn("rbac_would_deny", { permission, doctorId: actor.id, where: "report" });
  return true;
}

export function requirePermission(actor: ReportActor, permission: string): void {
  if (!hasPermission(actor, permission)) throw new ReportDomainError("FORBIDDEN", "Bạn không có quyền thực hiện thao tác này.");
}
