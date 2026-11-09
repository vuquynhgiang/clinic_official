import { ReportDomainError } from "../domain/report-errors";

/** Quyền của tính năng báo cáo (xem bao-cao-dong.md mục 3). `dataset.<tên>` gắn với `DatasetDef.permission`. */
export const REPORT_PERMISSIONS = ["report.view", "report.create", "report.manage", "dataset.inventory", "dataset.clinical"] as const;
export type ReportPermission = (typeof REPORT_PERMISSIONS)[number];

export type ReportActor = { id: string };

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
  return resolver(actor, permission);
}

export function requirePermission(actor: ReportActor, permission: string): void {
  if (!hasPermission(actor, permission)) throw new ReportDomainError("FORBIDDEN", "Bạn không có quyền thực hiện thao tác này.");
}
