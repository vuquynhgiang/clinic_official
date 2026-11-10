import { createDomainErrorClass } from "@/server/shared/domain-error";

/**
 * Permission key của trợ lý (xem SPEC_TRO_LY_AI_KHO.md mục 5). Hệ thống hiện chỉ có một vai trò
 * (mọi tài khoản bác sĩ ngang quyền) nên mọi key đều được cấp cho mọi tài khoản. Trợ lý chỉ tạo nháp
 * (`*.draft.create`); chỉ người dùng bấm xác nhận (`draft.confirm`) mới ghi vào kho.
 */
export const ASSISTANT_PERMISSIONS = ["stock.read", "stock.cost.read", "report.read", "receipt.draft.create", "issue.draft.create", "draft.confirm", "document.confirm"] as const;
export type AssistantPermission = (typeof ASSISTANT_PERMISSIONS)[number];

/** `effective`: quyền nghiệp vụ đầy đủ của người chat khi RBAC bật enforce (dùng cho dataset báo cáo); để trống khi chưa áp quyền. */
export type AssistantActor = { doctorId: string; displayName: string; permissions: ReadonlySet<AssistantPermission>; effective?: ReadonlySet<string> };

export class AssistantDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "FORBIDDEN" | "INTERNAL_ERROR">("AssistantDomainError") {}

/**
 * Danh tính và quyền chỉ lấy từ phiên đăng nhập phía server, không bao giờ từ client hay nội dung chat.
 * Khi hệ thống thêm role model, chỉ cần thay bảng ánh xạ ở đây; các tool vẫn gọi `assertPermission`.
 */
export function resolveAssistantActor(doctor: { id: string; displayName: string }): AssistantActor {
  return { doctorId: doctor.id, displayName: doctor.displayName, permissions: new Set(ASSISTANT_PERMISSIONS) };
}

export function hasPermission(actor: AssistantActor, permission: AssistantPermission): boolean {
  return actor.permissions.has(permission);
}

export function assertPermission(actor: AssistantActor, permission: AssistantPermission): void {
  if (!hasPermission(actor, permission)) throw new AssistantDomainError("FORBIDDEN", "Bạn chưa có quyền thực hiện thao tác này.");
}
