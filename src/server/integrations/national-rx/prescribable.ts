import type { PrismaClient } from "@/generated/prisma/client";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { clinicToday } from "@/shared/clinic-date";
import { GUARDIAN_AGE_LIMIT_MONTHS, needsGuardian } from "@/shared/patient-identifiers";
import { isNationalRxEnabled } from "./settings";

export class NationalRxBlockedError extends createDomainErrorClass<"CONFLICT">("NationalRxBlockedError") {}

/**
 * Lý do một bệnh nhân chưa kê được đơn thuốc quốc gia (danh sách rỗng là đủ điều kiện). Chỉ kiểm tra khi tính năng đơn thuốc quốc gia đang bật; tắt thì luôn rỗng
 * để phòng khám chưa dùng không bị ảnh hưởng.
 * - Phải có **ngày sinh đầy đủ** (chỉ có năm sinh hoặc chưa nhập thì chặn).
 * - Trẻ dưới 72 tháng tuổi phải có họ tên và số điện thoại người giám hộ.
 */
export async function nationalRxPrescribingBlockers(prisma: PrismaClient, patientId: string, onDate: string = clinicToday()): Promise<string[]> {
  if (!await isNationalRxEnabled(prisma)) return [];
  const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { birthDate: true, guardianName: true, guardianPhone: true } });
  if (!patient) return [];
  if (!patient.birthDate) return ["Bệnh nhân chưa có ngày sinh đầy đủ (chỉ có năm sinh hoặc chưa nhập). Cập nhật hồ sơ bệnh nhân trước khi kê đơn thuốc."];
  const blockers: string[] = [];
  if (needsGuardian(patient.birthDate.toISOString().slice(0, 10), onDate) && !(patient.guardianName?.trim() && patient.guardianPhone?.trim())) {
    blockers.push(`Bệnh nhân dưới ${GUARDIAN_AGE_LIMIT_MONTHS} tháng tuổi cần họ tên và số điện thoại người giám hộ trong hồ sơ bệnh nhân.`);
  }
  return blockers;
}

/** Ném lỗi nếu lượt khám thuộc bệnh nhân chưa đủ điều kiện kê đơn thuốc quốc gia. */
export async function assertNationalRxPrescribable(prisma: PrismaClient, visitId: string): Promise<void> {
  const visit = await prisma.visit.findUnique({ where: { id: visitId }, select: { patientId: true } });
  if (!visit) return;
  const blockers = await nationalRxPrescribingBlockers(prisma, visit.patientId);
  if (blockers.length > 0) throw new NationalRxBlockedError("CONFLICT", blockers.join(" "));
}

/** Khi hoàn thành phiếu: chỉ kiểm tra nếu toa có ít nhất một dòng thuốc (phiếu không kê thuốc thì không có đơn nào để gửi). */
export async function assertNationalRxPrescribableIfHasLines(prisma: PrismaClient, visitId: string): Promise<void> {
  if (await prisma.prescriptionLine.count({ where: { prescription: { visitId } } }) === 0) return;
  await assertNationalRxPrescribable(prisma, visitId);
}
