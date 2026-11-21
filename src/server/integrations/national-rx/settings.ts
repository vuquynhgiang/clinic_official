import { z } from "zod";
import { upsertBy } from "@/server/shared/upsert";
import type { PrismaClient } from "@/generated/prisma/client";
import { clinicToday } from "@/shared/clinic-date";
import { GUARDIAN_AGE_LIMIT_MONTHS } from "@/shared/patient-identifiers";
import { nationalGapWhere } from "@/server/medicine/adapters/prisma-medicine-repository";
import { createDomainErrorClass } from "@/server/shared/domain-error";

export class NationalRxSettingsError extends createDomainErrorClass<"VALIDATION_ERROR">("NationalRxSettingsError") {}

/** Mã bảo hiểm của cơ sở khám chữa bệnh: 5 ký tự đầu của mã đơn thuốc 14 ký tự (`xxxxxyyyyyyy-z`). */
export const INSURANCE_CODE_PATTERN = /^[0-9A-Za-z]{5}$/;

const UpdateSchema = z.object({
  enabled: z.boolean({ message: "Cờ bật kết nối không hợp lệ." }).optional(),
  facilityInsuranceCode: z.string().trim().refine((value) => value === "" || INSURANCE_CODE_PATTERN.test(value), "Mã bảo hiểm cơ sở gồm đúng 5 ký tự chữ hoặc số.").nullable().optional(),
  facilityLinkCode: z.string().trim().max(50, "Mã liên thông cơ sở tối đa 50 ký tự.").nullable().optional(),
}).strict();

export type NationalRxSettingsView = { enabled: boolean; facilityInsuranceCode: string; facilityLinkCode: string; ready: boolean; updatedAt: string | null };

const clean = (value: string | null | undefined) => value?.trim() ?? "";
const toView = (row: { enabled: boolean; facilityInsuranceCode: string | null; facilityLinkCode: string | null; updatedAt: Date } | null): NationalRxSettingsView => ({
  enabled: row?.enabled ?? false, facilityInsuranceCode: clean(row?.facilityInsuranceCode), facilityLinkCode: clean(row?.facilityLinkCode),
  ready: Boolean(clean(row?.facilityInsuranceCode) && clean(row?.facilityLinkCode)), updatedAt: row?.updatedAt.toISOString() ?? null,
});

export async function getNationalRxSettings(prisma: PrismaClient): Promise<NationalRxSettingsView> {
  return toView(await prisma.nationalRxSettings.findUnique({ where: { id: 1 } }));
}

/** Cổng cho mọi tính năng đơn thuốc quốc gia: chỉ bật khi đã cấu hình đủ mã cơ sở. Cờ tắt thì hệ thống chạy như cũ. */
export async function isNationalRxEnabled(prisma: PrismaClient): Promise<boolean> {
  const view = await getNationalRxSettings(prisma);
  return view.enabled && view.ready;
}

export async function saveNationalRxSettings(prisma: PrismaClient, input: unknown, actorId: string): Promise<NationalRxSettingsView> {
  const parsed = UpdateSchema.safeParse(input ?? {});
  if (!parsed.success) throw new NationalRxSettingsError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Cấu hình không hợp lệ.");
  const current = await getNationalRxSettings(prisma);
  const next = {
    enabled: parsed.data.enabled ?? current.enabled,
    facilityInsuranceCode: parsed.data.facilityInsuranceCode === undefined ? current.facilityInsuranceCode : clean(parsed.data.facilityInsuranceCode),
    facilityLinkCode: parsed.data.facilityLinkCode === undefined ? current.facilityLinkCode : clean(parsed.data.facilityLinkCode),
  };
  if (next.enabled && !(next.facilityInsuranceCode && next.facilityLinkCode)) throw new NationalRxSettingsError("VALIDATION_ERROR", "Nhập mã bảo hiểm cơ sở và mã liên thông cơ sở trước khi bật kết nối.");
  const data = { enabled: next.enabled, facilityInsuranceCode: next.facilityInsuranceCode || null, facilityLinkCode: next.facilityLinkCode || null, updatedBy: actorId };
  await prisma.$transaction(async (transaction) => {
    await upsertBy(transaction.nationalRxSettings, { id: 1 }, { id: 1, ...data }, data);
    await transaction.auditEvent.create({ data: { actorId, action: "NATIONAL_RX_SETTINGS_UPDATED", objectType: "NationalRxSettings", objectId: "1", metadata: { enabled: next.enabled, wasEnabled: current.enabled, insuranceCodeChanged: next.facilityInsuranceCode !== current.facilityInsuranceCode, linkCodeChanged: next.facilityLinkCode !== current.facilityLinkCode } } });
  });
  return getNationalRxSettings(prisma);
}

export type NationalRxDataGaps = { medicines: number; patientsWithoutBirthDate: number; minorsWithoutGuardian: number };
export type NationalRxSection = NationalRxSettingsView & { doctors: DoctorReadiness[]; dataGaps: NationalRxDataGaps };

/** Báo cáo thiếu dữ liệu để kê đơn quốc gia: thuốc đang dùng thiếu SĐK/hoạt chất/đơn vị kê, bệnh nhân thiếu ngày sinh đầy đủ, trẻ dưới 72 tháng thiếu người giám hộ. */
export async function getNationalRxDataGaps(prisma: PrismaClient, today: string = clinicToday()): Promise<NationalRxDataGaps> {
  const cutoff = new Date(`${today}T00:00:00.000Z`);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - GUARDIAN_AGE_LIMIT_MONTHS);
  const [medicines, patientsWithoutBirthDate, minorsWithoutGuardian] = await Promise.all([
    prisma.medicine.count({ where: { active: true, ...nationalGapWhere } }),
    prisma.patient.count({ where: { birthDate: null } }),
    // Sinh sau mốc cutoff (cùng ngày trừ 72 tháng) tức dưới 72 tháng tuổi; cutoff đúng ngày thì đã đủ 72 tháng.
    prisma.patient.count({ where: { birthDate: { gt: cutoff }, OR: [{ guardianName: null }, { guardianName: "" }, { guardianPhone: null }, { guardianPhone: "" }] } }),
  ]);
  return { medicines, patientsWithoutBirthDate, minorsWithoutGuardian };
}

/** Phần cấu hình đơn thuốc quốc gia hiển thị trong Thông tin doanh nghiệp, kèm danh sách bác sĩ đã đủ hồ sơ hành nghề hay chưa. */
export async function getNationalRxSection(prisma: PrismaClient): Promise<NationalRxSection> {
  return { ...(await getNationalRxSettings(prisma)), doctors: await listDoctorReadiness(prisma), dataGaps: await getNationalRxDataGaps(prisma) };
}

export type DoctorReadiness = { id: string; displayName: string; practiceLicenseNo: string; nationalRxCode: string; ready: boolean };

/** Tài khoản có vai trò Bác sĩ đang hoạt động và hồ sơ hành nghề: ai đã đủ số chứng chỉ hành nghề và mã liên thông để kê đơn quốc gia. */
export async function listDoctorReadiness(prisma: PrismaClient): Promise<DoctorReadiness[]> {
  const rows = await prisma.doctorAccount.findMany({ where: { active: true, roles: { has: "DOCTOR" } }, orderBy: [{ displayName: "asc" }, { id: "asc" }], select: { id: true, displayName: true, practiceLicenseNo: true, nationalRxCode: true } });
  return rows.map((row) => ({ id: row.id, displayName: row.displayName, practiceLicenseNo: clean(row.practiceLicenseNo), nationalRxCode: clean(row.nationalRxCode), ready: Boolean(clean(row.practiceLicenseNo) && clean(row.nationalRxCode)) }));
}
