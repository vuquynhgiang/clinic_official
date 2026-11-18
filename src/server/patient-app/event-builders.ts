import type { PrismaClient } from "@/generated/prisma/client";
import { getFileStorage } from "@/server/storage";
import { describeDose, type DoseSlot } from "@/shared/national-prescription";
import { billedPrescriptionAmount, visitAmountDue } from "@/shared/visit-amount";
import { pickThumbnails } from "./medicine-thumbnails";

/** Sự kiện gửi sang patient-api (xem docs/patient-app-giai-doan-1.md mục 6). `status`: CONFIRMED hoặc RETRACTED với khám/toa; ACTIVE hoặc VOID với phiếu bán. */
export type PatientEvent = {
  type: "VISIT" | "PRESCRIPTION" | "PURCHASE";
  externalId: string;
  externalPatientId: string;
  version: number;
  status: "CONFIRMED" | "RETRACTED" | "ACTIVE" | "VOID";
  occurredAt: string;
  payload: Record<string, unknown>;
};

const SCHEMA = 1;
const unitOf = (medicine: { prescribingUnit: string | null }) => medicine.prescribingUnit?.trim() || "Cái";
const dateOnly = (value: Date) => value.toISOString().slice(0, 10);

/**
 * Dựng sự kiện khám và toa từ trạng thái HIỆN TẠI của phiếu khám: phiếu đã hoàn thành thì gửi nội dung, phiếu đã mở lại hoặc hủy thì gửi
 * bản rút lại (app ẩn khỏi lịch sử). Sự kiện khám gồm chẩn đoán, kết luận, dặn dò, cận lâm sàng (tên, kết quả khi đã có) và chi phí của phiếu
 * (phí khám, tiền cận lâm sàng, tiền toa theo quy trình cũ, tổng phải thu, cùng công thức `visitAmountDue`). Không bao giờ gửi ghi chú nội bộ,
 * lý do khám, triệu chứng, khám thực thể, ghi chú chỉ định của bác sĩ hay thông tin nhân viên ngoài tên bác sĩ. Trả mảng rỗng khi phiếu không còn tồn tại.
 */
export async function buildVisitEvents(prisma: PrismaClient, visitId: string, version: number, clinicName: string | null): Promise<PatientEvent[]> {
  const visit = await prisma.visit.findUnique({
    where: { id: visitId },
    include: {
      diagnoses: { orderBy: { position: "asc" }, select: { icdCode: true, icdName: true } },
      prescription: { include: { lines: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { medicine: true } } } },
      paraclinicalOrders: { where: { status: { not: "CANCELLED" } }, orderBy: [{ orderedAt: "asc" }, { id: "asc" }], select: { serviceName: true, price: true, status: true, resultDescription: true, resultText: true } },
    },
  });
  if (!visit) return [];
  const confirmed = visit.status === "CONFIRMED";
  const occurredAt = visit.createdAt.toISOString();
  const doctor = confirmed ? await prisma.doctorAccount.findUnique({ where: { id: visit.createdBy }, select: { displayName: true } }) : null;
  const paraclinical = visit.paraclinicalOrders.map((order) => ({
    name: order.serviceName, status: order.status, price: order.price,
    description: order.status === "RESULTED" ? order.resultDescription : null, result: order.status === "RESULTED" ? order.resultText : null,
  }));
  const paraclinicalAmount = visit.paraclinicalOrders.reduce((total, order) => total + order.price, 0);
  const prescriptionAmount = billedPrescriptionAmount(visit.prescription);
  const bill = { serviceFee: visit.serviceFee, paraclinicalAmount, prescriptionAmount, total: visitAmountDue({ serviceFee: visit.serviceFee, prescriptionAmount, paraclinicalAmount }) };
  const events: PatientEvent[] = [{
    type: "VISIT", externalId: visit.id, externalPatientId: visit.patientId, version, occurredAt, status: confirmed ? "CONFIRMED" : "RETRACTED",
    payload: confirmed
      ? { schema: SCHEMA, visitId: visit.id, visitCode: visit.visitCode, visitDate: dateOnly(visit.visitDate), clinicName, doctorName: doctor?.displayName ?? null, diagnosis: visit.diagnosis, diagnoses: visit.diagnoses, conclusion: visit.conclusion, recommendation: visit.recommendation, revisitDate: visit.revisitDate ? dateOnly(visit.revisitDate) : null, paraclinical, bill }
      : { schema: SCHEMA },
  }];
  const prescription = visit.prescription;
  if (prescription) {
    const hasLines = prescription.lines.length > 0;
    // Ảnh thuốc thu nhỏ để bệnh nhân nhận ra thuốc: ảnh mặc định của thuốc, không có thì ảnh thu nhỏ cũ ở chính thuốc, rồi ảnh thu nhỏ đầu tiên.
    const thumbnails = confirmed && hasLines ? await loadThumbnails(prisma, prescription.lines.map((line) => line.medicine)) : new Map<string, string[]>();
    const nationalCodes = confirmed ? (await prisma.nationalPrescription.findMany({ where: { prescriptionId: prescription.id, status: "ACTIVE" }, orderBy: { createdAt: "asc" }, select: { code: true } })).map((item) => item.code) : [];
    events.push({
      type: "PRESCRIPTION", externalId: prescription.id, externalPatientId: visit.patientId, version, occurredAt, status: confirmed && hasLines ? "CONFIRMED" : "RETRACTED",
      payload: confirmed && hasLines
        ? {
          schema: SCHEMA, visitId: visit.id, visitCode: visit.visitCode, visitDate: dateOnly(visit.visitDate), clinicName, nationalCodes,
          lines: prescription.lines.map((line) => {
            const doseSchedule = Array.isArray(line.doseSchedule) ? (line.doseSchedule as unknown as DoseSlot[]) : null;
            const unit = unitOf(line.medicine);
            const dose = { dosePerTime: line.dosePerTime ? line.dosePerTime.toNumber() : null, timesPerDay: line.timesPerDay, days: line.days, doseSchedule, mealRelation: line.mealRelation, asNeeded: line.asNeeded };
            return {
              medicineName: line.medicine.name, activeIngredient: line.medicine.activeIngredient, strength: line.medicine.strength,
              quantity: line.quantityBase, unit, ...dose, usage: describeDose(dose, unit, line.medicine.administrationRoute), notes: line.notes,
              imageThumbs: thumbnails.get(line.medicine.id) ?? [],
            };
          }),
        }
        : { schema: SCHEMA },
    });
  }
  return events;
}

async function loadThumbnails(prisma: PrismaClient, medicines: Array<{ id: string; imageThumbnailKey: string | null }>): Promise<Map<string, string[]>> {
  const ids = [...new Set(medicines.map((medicine) => medicine.id))];
  const images = await prisma.medicineImage.findMany({ where: { medicineId: { in: ids }, thumbnailKey: { not: null } }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: { medicineId: true, thumbnailKey: true } });
  const keysOf = new Map<string, string[]>();
  for (const image of images) if (image.thumbnailKey) keysOf.set(image.medicineId, [...(keysOf.get(image.medicineId) ?? []), image.thumbnailKey]);
  for (const medicine of medicines) if (!keysOf.has(medicine.id) && medicine.imageThumbnailKey) keysOf.set(medicine.id, [medicine.imageThumbnailKey]);
  const storage = getFileStorage();
  return pickThumbnails(ids.filter((id) => keysOf.has(id)).map((id) => ({ medicineId: id, keys: keysOf.get(id) as string[] })), (key) => storage.get(key));
}

/** Sự kiện mua thuốc từ phiếu bán: thuốc, số lượng, đơn vị (chưa gửi tiền ở giai đoạn 1). Phiếu đã hủy gửi trạng thái VOID. */
export async function buildSaleEvents(prisma: PrismaClient, saleId: string, version: number, clinicName: string | null): Promise<PatientEvent[]> {
  const sale = await prisma.pharmacySale.findUnique({ where: { id: saleId }, include: { lines: { orderBy: { id: "asc" } } } });
  if (!sale) return [];
  const [visit, medicines] = await Promise.all([
    prisma.visit.findUnique({ where: { id: sale.visitId }, select: { patientId: true, visitCode: true } }),
    prisma.medicine.findMany({ where: { id: { in: sale.lines.map((line) => line.medicineId) } }, select: { id: true, name: true, prescribingUnit: true } }),
  ]);
  if (!visit) return [];
  const byId = new Map(medicines.map((medicine) => [medicine.id, medicine]));
  return [{
    type: "PURCHASE", externalId: sale.id, externalPatientId: visit.patientId, version, occurredAt: sale.soldAt.toISOString(), status: sale.status === "VOID" ? "VOID" : "ACTIVE",
    payload: {
      schema: SCHEMA, saleCode: sale.saleCode, visitCode: visit.visitCode, soldAt: sale.soldAt.toISOString(), clinicName,
      lines: sale.lines.map((line) => { const medicine = byId.get(line.medicineId); return { medicineName: medicine?.name ?? "", quantity: line.quantity, unit: medicine ? unitOf(medicine) : "Cái" }; }),
    },
  }];
}
