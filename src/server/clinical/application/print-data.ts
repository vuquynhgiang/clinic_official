import { formatDateOnlyVi } from "@/shared/clinic-date";
import type { PatientFieldKey } from "@/shared/print-templates";

type PrintPatient = {
  patientCode: string; fullName: string; gender: string | null; phoneRaw: string | null; birthDate: Date | null; birthYear: number | null;
  address?: string | null; ward?: { name: string } | null; province?: { name: string } | null;
};
type PrintVisit = { visitCode: string | null; visitDate: Date | string; diagnosis?: string | null };

const toDateOnly = (value: Date | string) => (typeof value === "string" ? value : value.toISOString().slice(0, 10));

/** Giá trị cho các trường thông tin của mẫu in; trường nào dữ liệu chưa có thì để chuỗi trống (khối in sẽ hiện "—"). */
export function buildPrintValues(patient: PrintPatient | null, visit: PrintVisit): Partial<Record<PatientFieldKey, string>> {
  const address = [patient?.address, patient?.ward?.name, patient?.province?.name].filter(Boolean).join(", ");
  return {
    fullName: patient?.fullName ?? "", gender: patient?.gender ?? "", patientCode: patient?.patientCode ?? "", phone: patient?.phoneRaw ?? "", address,
    birthYear: patient?.birthDate ? String(patient.birthDate.getUTCFullYear()) : patient?.birthYear ? String(patient.birthYear) : "",
    birthDate: patient?.birthDate ? formatDateOnlyVi(toDateOnly(patient.birthDate)) : "",
    visitCode: visit.visitCode ?? "", visitDate: formatDateOnlyVi(toDateOnly(visit.visitDate)), diagnosis: visit.diagnosis ?? "",
  };
}

/** Tên các người ký có thể có trên phiếu: người tạo phiếu khám, người ghi kết quả, người thu tiền, bệnh nhân và người đang in. */
export async function loadSignerNames(
  prisma: import("@/generated/prisma/client").PrismaClient,
  input: { visitId: string; patientName: string; printerName: string; specialistId?: string | null; cashierId?: string | null },
): Promise<Partial<Record<import("@/shared/print-templates").SignerKey, string>>> {
  const visit = await prisma.visit.findUnique({ where: { id: input.visitId }, select: { createdBy: true } });
  const ids = [visit?.createdBy, input.specialistId, input.cashierId].filter((id): id is string => Boolean(id));
  const accounts = ids.length ? await prisma.doctorAccount.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } }) : [];
  const nameOf = (id: string | null | undefined) => accounts.find((account) => account.id === id)?.displayName ?? "";
  return { TREATING_DOCTOR: nameOf(visit?.createdBy), SPECIALIST: nameOf(input.specialistId), CASHIER: nameOf(input.cashierId), PATIENT: input.patientName, PRINTER: input.printerName };
}

/**
 * Thời điểm phát hành của phiếu thuộc một lượt khám: phiếu đã hoàn thành thì là lần hoàn thành gần nhất (mở lại rồi hoàn thành lại thì tính lần sau), phiếu còn nháp
 * thì chưa phát hành (null: in theo mẫu hiện hành). Phiếu in lại luôn theo phiên bản mẫu có hiệu lực lúc đó.
 */
export async function visitIssuedAt(prisma: import("@/generated/prisma/client").PrismaClient, visitId: string): Promise<Date | null> {
  const visit = await prisma.visit.findUnique({ where: { id: visitId }, select: { status: true } });
  if (visit?.status !== "CONFIRMED") return null;
  const event = await prisma.auditEvent.findFirst({ where: { action: "VISIT_COMPLETED", objectType: "Visit", objectId: visitId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  return event?.createdAt ?? null;
}
