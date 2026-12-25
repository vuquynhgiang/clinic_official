import type { AssignableRole } from "@/shared/ecosystem-roles";
import { PERMISSIONS, type Permission } from "./permissions";

/**
 * Ma trận vai trò → quyền (rbac-spec.md mục 5, đã duyệt). Vai trò lấy nguyên từ Ecosystem; OWNER không nằm ở đây vì chủ phòng
 * khám là cờ `isOwner` và luôn có mọi quyền. Ma trận nằm trong code, không trong DB (quyết định D26 của Ecosystem).
 */
export const ROLE_PERMISSIONS: Record<AssignableRole, readonly Permission[]> = {
  MANAGER: [
    "patient.view", "patient.manage", "appointment.view", "appointment.manage", "queue.view", "queue.manage",
    "visit.view", "visit.write", "visit.complete", "visit.reopen", "visit.clinical.view", "paraclinical.view", "prescription.view", "billing.view", "payment.collect", "payment.void", "paraclinical.order", "paraclinical.perform", "paraclinical.catalog", "catalog.view", "catalog.manage",
    "stock.view", "stock.cost.view", "stock.receive", "stock.adjust", "pharmacy.dispense", "pharmacy.void",
    "report.view", "report.create", "dataset.inventory", "dataset.clinical", "dataset.payment", "assistant.use", "print.manage", "staff.view", "staff.manage",
  ],
  RECEPTIONIST: ["patient.view", "patient.manage", "appointment.view", "appointment.manage", "queue.view", "queue.manage"],
  DOCTOR: ["patient.view", "appointment.view", "queue.view", "queue.manage", "visit.view", "visit.write", "visit.complete", "visit.clinical.view", "paraclinical.view", "prescription.view", "billing.view", "paraclinical.order", "paraclinical.perform", "catalog.view", "assistant.use"],
  TECHNICIAN: ["patient.view", "visit.view", "paraclinical.view", "paraclinical.perform"],
  CASHIER: ["patient.view", "queue.view", "visit.view", "billing.view", "payment.collect", "report.view", "dataset.payment"],
  PHARMACIST: ["visit.view", "prescription.view", "pharmacy.dispense", "catalog.view", "catalog.manage", "stock.view", "report.view", "dataset.inventory", "assistant.use"],
  STOREKEEPER: ["catalog.view", "catalog.manage", "stock.view", "stock.cost.view", "stock.receive", "stock.adjust", "report.view", "dataset.inventory", "assistant.use"],
};

export const OWNER_PERMISSIONS: readonly Permission[] = PERMISSIONS;

/**
 * Ai ghi được một nhóm dữ liệu của phiếu khám thì mặc nhiên xem được nhóm đó. Áp lúc tính quyền, nên chủ phòng khám bỏ tick quyền xem trong tab Vai trò
 * mà vẫn để quyền ghi thì người đó vẫn xem được (không thể ghi mà không thấy).
 */
export const IMPLIED_PERMISSIONS: Partial<Record<Permission, readonly Permission[]>> = {
  "visit.write": ["visit.clinical.view", "prescription.view", "paraclinical.view"],
  "visit.complete": ["prescription.view"],
  "paraclinical.order": ["paraclinical.view"],
  "paraclinical.perform": ["paraclinical.view"],
  "payment.collect": ["billing.view"],
  "payment.void": ["billing.view"],
};

/**
 * Cờ gói cước mà một quyền đòi hỏi. Quyền hiệu lực = quyền theo vai trò giao cờ gói (Invariant 2 của Ecosystem).
 * Danh mục thuốc (`catalog.*`) không gắn cờ kho vì kê toa cần tra thuốc kể cả khi gói không có tính năng kho.
 */
export const PERMISSION_PLAN_FLAGS: Partial<Record<Permission, string>> = {
  "assistant.use": "ALLOW_ASSISTANT",
  "stock.view": "ALLOW_INVENTORY",
  "pharmacy.dispense": "ALLOW_INVENTORY",
  "pharmacy.void": "ALLOW_INVENTORY",
  "stock.cost.view": "ALLOW_INVENTORY",
  "stock.receive": "ALLOW_INVENTORY",
  "stock.adjust": "ALLOW_INVENTORY",
  "dataset.inventory": "ALLOW_INVENTORY",
  "paraclinical.order": "ALLOW_SUBCLINICAL",
  "paraclinical.perform": "ALLOW_SUBCLINICAL",
  "paraclinical.catalog": "ALLOW_SUBCLINICAL",
  "paraclinical.view": "ALLOW_SUBCLINICAL",
};
