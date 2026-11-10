import type { AssignableRole } from "@/shared/ecosystem-roles";
import { PERMISSIONS, type Permission } from "./permissions";

/**
 * Ma trận vai trò → quyền (rbac-spec.md mục 5, đã duyệt). Vai trò lấy nguyên từ Ecosystem; OWNER không nằm ở đây vì chủ phòng
 * khám là cờ `isOwner` và luôn có mọi quyền. Ma trận nằm trong code, không trong DB (quyết định D26 của Ecosystem).
 */
export const ROLE_PERMISSIONS: Record<AssignableRole, readonly Permission[]> = {
  MANAGER: [
    "patient.view", "patient.manage", "appointment.view", "appointment.manage", "queue.view", "queue.manage",
    "visit.view", "visit.write", "visit.complete", "visit.reopen", "payment.collect", "payment.void", "catalog.view", "catalog.manage",
    "stock.view", "stock.cost.view", "stock.receive", "stock.adjust",
    "report.view", "report.create", "dataset.inventory", "dataset.clinical", "dataset.payment", "assistant.use", "staff.view", "staff.manage",
  ],
  RECEPTIONIST: ["patient.view", "patient.manage", "appointment.view", "appointment.manage", "queue.view", "queue.manage"],
  DOCTOR: ["patient.view", "appointment.view", "queue.view", "queue.manage", "visit.view", "visit.write", "visit.complete", "catalog.view", "assistant.use"],
  TECHNICIAN: ["patient.view", "visit.view"],
  CASHIER: ["patient.view", "queue.view", "visit.view", "payment.collect", "report.view", "dataset.payment"],
  PHARMACIST: ["visit.view", "visit.complete", "catalog.view", "catalog.manage", "stock.view", "report.view", "dataset.inventory", "assistant.use"],
  STOREKEEPER: ["catalog.view", "catalog.manage", "stock.view", "stock.cost.view", "stock.receive", "stock.adjust", "report.view", "dataset.inventory", "assistant.use"],
};

export const OWNER_PERMISSIONS: readonly Permission[] = PERMISSIONS;

/**
 * Cờ gói cước mà một quyền đòi hỏi. Quyền hiệu lực = quyền theo vai trò giao cờ gói (Invariant 2 của Ecosystem).
 * Danh mục thuốc (`catalog.*`) không gắn cờ kho vì kê toa cần tra thuốc kể cả khi gói không có tính năng kho.
 */
export const PERMISSION_PLAN_FLAGS: Partial<Record<Permission, string>> = {
  "assistant.use": "ALLOW_ASSISTANT",
  "stock.view": "ALLOW_INVENTORY",
  "stock.cost.view": "ALLOW_INVENTORY",
  "stock.receive": "ALLOW_INVENTORY",
  "stock.adjust": "ALLOW_INVENTORY",
  "dataset.inventory": "ALLOW_INVENTORY",
};
