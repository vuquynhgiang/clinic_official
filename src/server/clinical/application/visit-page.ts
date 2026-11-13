import type { PrismaClient } from "@/generated/prisma/client";
import { listTreatmentForms } from "@/server/clinical/application/diagnosis-catalog";
import { nationalRxPrescribingBlockers } from "@/server/integrations/national-rx/prescribable";
import type { AuthenticatedDoctor } from "@/server/auth/application/auth-service";
import { redactVisit, visitAccessFor, type VisitGroup } from "@/server/authz/visit-access";
import { PrismaPrescriptionRepository } from "../adapters/prisma-prescription-repository";
import { PrismaVisitRepository } from "../adapters/prisma-visit-repository";
import { isNationalRxEnabled } from "@/server/integrations/national-rx/settings";
import { getPrescription } from "./prescription-service";
import { getVisitPaymentInfo, type VisitPaymentInfo } from "./payment-info";
import { getVisit } from "./visit-service";

/** Dữ liệu trang phiếu khám, đã chỉ còn các nhóm người dùng được xem (xem spec-trang-phieu-kham.md). Ngày dạng YYYY-MM-DD, giờ dạng ISO. */
export type VisitPageData = {
  hiddenGroups: VisitGroup[];
  /** Lý do chưa kê được đơn thuốc quốc gia (rỗng nếu tính năng tắt hoặc đủ điều kiện); chỉ tính khi có quyền kê hoặc xem toa. */
  prescribingBlockers: string[];
  /** Hình thức điều trị chọn được (mã đang bật và mã đã lưu trên phiếu). */
  treatmentFormOptions: Array<{ code: string; name: string }>;
  visit: {
    id: string; visitCode: string | null; visitDate: string; status: "DRAFT" | "CONFIRMED" | "CANCELLED";
    patient: { id: string; patientCode: string; fullName: string; gender: string; phoneRaw: string | null; birthDate: string | null };
    reasonForVisit: string; symptoms: string; examFindings: string; diagnosis: string; conclusion: string; recommendation: string; revisitDate: string | null; weightKg: number | null;
    treatmentForm: string | null; diagnoses: Array<{ icdCode: string; icdName: string; conclusion: string }>;
    bodySites: Array<{ regionCode: string; side: "LEFT" | "RIGHT" | "NONE" }>;
    cancelReason: string | null; cancelledAt: string | null; reopenReason: string | null; reopenedAt: string | null;
    serviceFee: number; paraclinicalAmount: number; totalAmount: number; paraclinicalOpenOrders: number; paraclinicalResultedOrders: number;
    prescription: { id: string; status: string; totalAmount: number; billedWithVisit: boolean };
  };
  /** Chỉ có khi được xem nhóm Toa thuốc. */
  prescriptionLines: Array<{ id: string; medicineId: string; medicineName: string; quantityBase: number; unit: string; conversion: number; unitPrice: number | null; amount: number | null; externalPurchase: boolean; dosePerTime: number | null; timesPerDay: number | null; days: number | null; doseSchedule: Array<{ slot: "morning" | "noon" | "afternoon" | "evening"; dose: number }> | null; mealRelation: string | null; asNeeded: boolean; notes: string; /** Đường dùng của thuốc (Uống, Tiêm...) để viết cách dùng. */ administrationRoute: string | null }> | null;
  /** Cờ đơn thuốc quốc gia (đã bật và đủ cấu hình): bật thì form toa có nhập liều có cấu trúc. */
  nationalRxEnabled: boolean;
  /** Mã đơn thuốc quốc gia còn hiệu lực của phiếu (có sau khi hoàn thành). Chỉ có khi được xem nhóm Toa thuốc. */
  nationalCodes: Array<{ code: string; group: string }>;
  /** Chỉ có khi được xem nhóm Chi phí: các dòng tính tiền (phí khám, dịch vụ cận lâm sàng, thuốc bán tại phòng khám) và tình hình thu. */
  billing: { lines: Array<{ label: string; quantity: number; unitPrice: number; amount: number }>; payment: VisitPaymentInfo } | null;
};

const iso = (value: Date | null) => value?.toISOString() ?? null;
const dateOnly = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

/** Gom dữ liệu trang; trả null khi không có phiếu. Phần ngoài nhóm được xem không bao giờ rời server. */
export async function buildVisitPage(prisma: PrismaClient, doctor: AuthenticatedDoctor, id: string): Promise<VisitPageData | null> {
  const visit = await getVisit(id, new PrismaVisitRepository(prisma)).catch(() => null);
  if (!visit) return null;
  const access = await visitAccessFor(doctor, "page /visits/:id");
  const safe = redactVisit(visit, access);
  const prescription = access.prescription || access.billing ? await getPrescription(id, new PrismaPrescriptionRepository(prisma)).catch(() => null) : null;

  const lines = prescription?.lines ?? [];
  const billingLines = access.billing ? [
    { label: "Phí khám", quantity: 1, unitPrice: visit.serviceFee, amount: visit.serviceFee },
    ...(await prisma.paraclinicalOrder.findMany({ where: { visitId: id, status: { not: "CANCELLED" } }, orderBy: [{ orderedAt: "asc" }, { id: "asc" }], select: { serviceName: true, price: true } })).map((order) => ({ label: order.serviceName, quantity: 1, unitPrice: order.price, amount: order.price })),
    // Tiền thuốc chỉ nằm trong chi phí của phiếu theo quy trình cũ; toa mới tính tiền ở phiếu bán thuốc tại quầy dược.
    ...(visit.prescription.billedWithVisit ? lines.filter((line) => !line.externalPurchase) : []).map((line) => ({ label: line.medicine.name, quantity: line.quantityBase, unitPrice: line.unitPriceSnapshot, amount: line.lineAmount })),
  ] : null;

  const prescribingBlockers = access.prescription ? await nationalRxPrescribingBlockers(prisma, visit.patientId) : [];

  return {
    hiddenGroups: access.hidden,
    prescribingBlockers,
    treatmentFormOptions: access.clinical ? (await listTreatmentForms(prisma, { keepCode: visit.treatmentForm })).map((form) => ({ code: form.code, name: form.name })) : [],
    visit: {
      id: safe.id, visitCode: safe.visitCode, visitDate: dateOnly(safe.visitDate)!, status: safe.status,
      patient: { id: safe.patient.id, patientCode: safe.patient.patientCode, fullName: safe.patient.fullName, gender: safe.patient.gender, phoneRaw: safe.patient.phoneRaw, birthDate: dateOnly(safe.patient.birthDate) },
      reasonForVisit: safe.reasonForVisit, symptoms: safe.symptoms, examFindings: safe.examFindings, diagnosis: safe.diagnosis, conclusion: safe.conclusion, recommendation: safe.recommendation, weightKg: safe.weightKg, treatmentForm: safe.treatmentForm, diagnoses: safe.diagnoses,
      revisitDate: dateOnly(safe.revisitDate), bodySites: safe.bodySites, cancelReason: safe.cancelReason, cancelledAt: iso(safe.cancelledAt), reopenReason: safe.reopenReason, reopenedAt: iso(safe.reopenedAt),
      serviceFee: safe.serviceFee, paraclinicalAmount: safe.paraclinicalAmount, totalAmount: safe.totalAmount, paraclinicalOpenOrders: safe.paraclinicalOpenOrders, paraclinicalResultedOrders: safe.paraclinicalResultedOrders,
      prescription: { id: safe.prescription.id, status: safe.prescription.status, totalAmount: safe.prescription.totalAmount, billedWithVisit: safe.prescription.billedWithVisit },
    },
    prescriptionLines: access.prescription && prescription ? lines.map((line) => ({
      id: line.id, medicineId: line.medicineId, medicineName: line.medicine.name, quantityBase: line.quantityBase, unit: line.quantityUnit, conversion: line.conversionUnitSnapshot,
      // Giá và thành tiền của dòng chỉ cho người xem Chi phí; người xem toa (vd. dược sĩ) thấy thuốc và số lượng.
      unitPrice: access.billing ? line.unitPriceSnapshot : null, amount: access.billing ? line.lineAmount : null, externalPurchase: line.externalPurchase, dosePerTime: line.dosePerTime, timesPerDay: line.timesPerDay, days: line.days, doseSchedule: line.doseSchedule, mealRelation: line.mealRelation, asNeeded: line.asNeeded, notes: line.notes, administrationRoute: line.medicine.administrationRoute ?? null,
    })) : null,
    nationalRxEnabled: await isNationalRxEnabled(prisma),
    nationalCodes: access.prescription ? (await prisma.nationalPrescription.findMany({ where: { prescriptionId: safe.prescription.id, status: "ACTIVE" }, orderBy: { groupCode: "asc" }, select: { code: true, groupCode: true } })).map((row) => ({ code: row.code, group: row.groupCode })) : [],
    billing: billingLines ? { lines: billingLines, payment: await getVisitPaymentInfo(prisma, id) } : null,
  };
}

/** Phiếu trắng cho trang tạo mới (`/visits/new`): cùng bố cục với trang xem, chưa có id; bệnh nhân chọn trên trang. */
export function blankVisitPage(today: string): VisitPageData {
  return {
    hiddenGroups: [], prescribingBlockers: [], treatmentFormOptions: [],
    visit: {
      id: "", visitCode: null, visitDate: today, status: "DRAFT",
      patient: { id: "", patientCode: "", fullName: "", gender: "", phoneRaw: null, birthDate: null },
      reasonForVisit: "", symptoms: "", examFindings: "", diagnosis: "", conclusion: "", recommendation: "", revisitDate: null, weightKg: null, treatmentForm: null, diagnoses: [], bodySites: [],
      cancelReason: null, cancelledAt: null, reopenReason: null, reopenedAt: null,
      serviceFee: 0, paraclinicalAmount: 0, totalAmount: 0, paraclinicalOpenOrders: 0, paraclinicalResultedOrders: 0, prescription: { id: "", status: "DRAFT", totalAmount: 0, billedWithVisit: false },
    },
    prescriptionLines: [],
    nationalRxEnabled: false,
    nationalCodes: [],
    billing: null,
  };
}
