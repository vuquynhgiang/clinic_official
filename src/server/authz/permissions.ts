/**
 * Danh mục quyền của TH Clinic (xem _bmad-output/planning-artifacts/rbac-spec.md mục 4). Đặt tên `<đối tượng>.<hành động>`;
 * các khóa báo cáo và dataset giữ nguyên tên đã có. Một nguồn sự thật duy nhất: ma trận vai trò, route và giao diện đều tham chiếu từ đây.
 */
export const PERMISSIONS = [
  "patient.view", "patient.manage",
  "appointment.view", "appointment.manage", "queue.view", "queue.manage",
  "visit.view", "visit.write", "visit.complete", "visit.reopen",
  "visit.clinical.view", "paraclinical.view", "prescription.view", "billing.view",
  "payment.collect", "payment.void",
  "paraclinical.order", "paraclinical.perform", "paraclinical.catalog",
  "catalog.view", "catalog.manage",
  "stock.view", "stock.cost.view", "stock.receive", "stock.adjust",
  "pharmacy.dispense", "pharmacy.void",
  "report.view", "report.create", "report.manage", "dataset.inventory", "dataset.clinical", "dataset.payment",
  "assistant.use",
  "org.view", "org.manage", "workflow.manage", "print.manage", "staff.view", "staff.manage", "audit.view",
  "subscription.view",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Mọi nhân viên đăng nhập đều có (xem banner thuê bao, danh sách chi nhánh). */
export const BASELINE_PERMISSIONS: readonly Permission[] = ["org.view", "subscription.view"];

export const isPermission = (value: string): value is Permission => (PERMISSIONS as readonly string[]).includes(value);
