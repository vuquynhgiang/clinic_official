/** Nhãn tiếng Việt cho vai trò phòng khám của EcosystemClinic (khóa là mã vai trò phía Ecosystem). */
export const ROLE_LABELS: Record<string, string> = {
  OWNER: "Chủ phòng khám", MANAGER: "Quản lý", RECEPTIONIST: "Lễ tân", DOCTOR: "Bác sĩ", TECHNICIAN: "Kỹ thuật viên",
  CASHIER: "Thu ngân", PHARMACIST: "Dược sĩ", STOREKEEPER: "Thủ kho",
};
export const roleLabel = (role: string): string => ROLE_LABELS[role] ?? role;

/** Vai trò gán được (không gồm OWNER: chủ là cờ riêng `isOwner`). */
export const ASSIGNABLE_ROLES = ["MANAGER", "RECEPTIONIST", "DOCTOR", "TECHNICIAN", "CASHIER", "PHARMACIST", "STOREKEEPER"] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

/** Nhãn vai trò hiển thị dưới tên người dùng: chủ phòng khám, hoặc các vai trò được gán. */
export function roleSummary(isOwner: boolean, roles: readonly string[]): string {
  if (isOwner) return ROLE_LABELS.OWNER;
  return roles.length > 0 ? roles.map(roleLabel).join(", ") : "Nhân viên";
}
