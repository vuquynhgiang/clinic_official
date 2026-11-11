import type { AuthenticatedDoctor } from "@/server/auth/application/auth-service";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { effectivePermissions, rbacMode } from "./authorize";
import type { Permission } from "./permissions";
import { getRoleOverrides } from "./role-overrides";

/**
 * Nhóm dữ liệu của phiếu khám có quyền xem riêng (spec-trang-phieu-kham.md mục 4). `visit.view` cho mở phiếu và xem thông tin chung (người bệnh,
 * mã phiếu, ngày khám, trạng thái); các nhóm dưới đây cần thêm quyền tương ứng.
 */
export const VISIT_GROUPS = ["clinical", "paraclinical", "prescription", "billing"] as const;
export type VisitGroup = (typeof VISIT_GROUPS)[number];

const GROUP_PERMISSION: Record<VisitGroup, Permission> = {
  clinical: "visit.clinical.view", paraclinical: "paraclinical.view", prescription: "prescription.view", billing: "billing.view",
};

export type VisitAccess = Record<VisitGroup, boolean> & { patientContact: boolean; hidden: VisitGroup[] };

const FULL_ACCESS: VisitAccess = { clinical: true, paraclinical: true, prescription: true, billing: true, patientContact: true, hidden: [] };

/**
 * Nhóm nào người dùng được xem, theo chế độ RBAC: `off` xem hết như trước; `shadow` xem hết nhưng ghi log những nhóm lẽ ra bị che; `enforce` che thật.
 * Server là nơi quyết định, giao diện chỉ phản ánh `hiddenGroups` để hiện thông báo thay vì để trống.
 */
export async function visitAccessFor(doctor: AuthenticatedDoctor, where: string): Promise<VisitAccess> {
  const mode = rbacMode();
  if (mode === "off") return FULL_ACCESS;
  const granted = new Set<Permission>(effectivePermissions(doctor, await getEntitlementState(), await getRoleOverrides()));
  const access = Object.fromEntries(VISIT_GROUPS.map((group) => [group, granted.has(GROUP_PERMISSION[group])])) as Record<VisitGroup, boolean>;
  const hidden = VISIT_GROUPS.filter((group) => !access[group]);
  const contact = granted.has("patient.view");
  if (mode === "shadow") {
    for (const group of hidden) console.warn("rbac_would_deny", { permission: GROUP_PERMISSION[group], reason: "DENIED_ROLE", doctorId: doctor.id, where });
    return FULL_ACCESS;
  }
  return { ...access, patientContact: contact, hidden };
}

type RedactableVisit = {
  reasonForVisit: string; symptoms: string; examFindings: string; diagnosis: string; conclusion: string; recommendation: string; revisitDate: Date | string | null; weightKg: number | null; treatmentForm: string | null; diagnoses: unknown[];
  bodySites: unknown[]; serviceFee: number; totalAmount: number; paraclinicalAmount: number; paraclinicalOpenOrders: number; paraclinicalResultedOrders: number;
  prescription: { totalAmount: number } & Record<string, unknown>; patient: { phoneRaw: string | null } & Record<string, unknown>;
};

/** Bản phiếu khám chỉ còn các nhóm người dùng được xem; phần bị che về giá trị rỗng và có `hiddenGroups`. */
export function redactVisit<T extends RedactableVisit>(visit: T, access: VisitAccess): T & { hiddenGroups: VisitGroup[] } {
  const next = { ...visit, hiddenGroups: access.hidden } as T & { hiddenGroups: VisitGroup[] };
  if (!access.clinical) Object.assign(next, { reasonForVisit: "", symptoms: "", examFindings: "", diagnosis: "", conclusion: "", recommendation: "", weightKg: null, treatmentForm: null, diagnoses: [], revisitDate: null, bodySites: [] });
  if (!access.paraclinical) Object.assign(next, { paraclinicalOpenOrders: 0, paraclinicalResultedOrders: 0 });
  if (!access.billing) Object.assign(next, { serviceFee: 0, totalAmount: 0, paraclinicalAmount: 0, prescription: { ...visit.prescription, totalAmount: 0 } });
  if (!access.patientContact) Object.assign(next, { patient: { ...visit.patient, phoneRaw: null } });
  return next;
}
