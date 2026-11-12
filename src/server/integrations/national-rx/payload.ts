import type { PrismaClient } from "@/generated/prisma/client";
import { dateToDateOnly } from "@/shared/clinic-date";
import { PRESCRIPTION_GROUPS, type PrescriptionGroup } from "@/shared/medicine-national";
import type { DoseSlot } from "@/shared/national-prescription";
import { buildNationalPrescriptionPayloads, type NationalPrescriptionOrder } from "@/shared/national-prescription-payload";
import { getNationalRxSettings } from "./settings";

export type NationalPrescriptionPreview = { enabled: boolean; signatureStatus: "PENDING"; orders: NationalPrescriptionOrder[] };

const isGroup = (value: string): value is PrescriptionGroup => (PRESCRIPTION_GROUPS as readonly string[]).includes(value);

/** Xem trước các đơn quốc gia của một phiếu khám (chưa gửi, chưa ký). Cờ tắt thì không dựng gì. */
export async function previewNationalPrescriptions(prisma: PrismaClient, visitId: string): Promise<NationalPrescriptionPreview | null> {
  const settings = await getNationalRxSettings(prisma);
  if (!settings.enabled) return { enabled: false, signatureStatus: "PENDING", orders: [] };
  const visit = await prisma.visit.findUnique({
    where: { id: visitId },
    include: {
      patient: true, diagnoses: { orderBy: { position: "asc" } },
      prescription: { include: { lines: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { medicine: true } }, nationalCodes: { where: { status: "ACTIVE" } } } },
    },
  });
  if (!visit) return null;
  const doctor = await prisma.doctorAccount.findUnique({ where: { id: visit.createdBy }, select: { nationalRxCode: true, practiceLicenseNo: true } });
  const codes: Partial<Record<PrescriptionGroup, string>> = {};
  for (const row of visit.prescription?.nationalCodes ?? []) if (isGroup(row.groupCode)) codes[row.groupCode] = row.code;
  const orders = buildNationalPrescriptionPayloads({
    visitDate: dateToDateOnly(visit.visitDate), issuedAt: visit.status === "CONFIRMED" ? (visit.prescription?.updatedAt ?? new Date()) : new Date(),
    recommendation: visit.recommendation, revisitDate: visit.revisitDate ? dateToDateOnly(visit.revisitDate) : null, weightKg: visit.weightKg, treatmentForm: visit.treatmentForm,
    diagnoses: visit.diagnoses.map((row) => ({ icdCode: row.icdCode, icdName: row.icdName, conclusion: row.conclusion })),
    patient: {
      fullName: visit.patient.fullName, gender: visit.patient.gender, birthDate: visit.patient.birthDate ? dateToDateOnly(visit.patient.birthDate) : null, healthId: visit.patient.healthId, nationalId: visit.patient.nationalId,
      insuranceNumber: visit.patient.insuranceNumber, address: visit.patient.address, phone: visit.patient.phoneRaw, guardianName: visit.patient.guardianName, guardianPhone: visit.patient.guardianPhone, guardianAddress: visit.patient.guardianAddress,
    },
    doctor, facilityReady: settings.ready, codes,
    lines: (visit.prescription?.lines ?? []).map((line) => ({
      medicineName: line.medicine.name, group: isGroup(line.medicine.prescriptionGroup) ? line.medicine.prescriptionGroup : "c", registrationNumber: line.medicine.registrationNumber, activeIngredient: line.medicine.activeIngredient,
      strength: line.medicine.strength, prescribingUnit: line.medicine.prescribingUnit, administrationRoute: line.medicine.administrationRoute,
      quantityBase: line.quantityBase,
      dosePerTime: line.dosePerTime ? line.dosePerTime.toNumber() : null, timesPerDay: line.timesPerDay, days: line.days, doseSchedule: Array.isArray(line.doseSchedule) ? (line.doseSchedule as unknown as DoseSlot[]) : null, mealRelation: line.mealRelation, asNeeded: line.asNeeded, notes: line.notes,
    })),
  });
  return { enabled: true, signatureStatus: "PENDING", orders };
}
