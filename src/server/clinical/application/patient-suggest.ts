import type { PrismaClient } from "@/generated/prisma/client";
import { clinicToday, dateToDateOnly } from "@/shared/clinic-date";
import { ageInMonths } from "@/shared/patient-identifiers";
import { foldVi, scoreSimilarity, type SimilarityQuery } from "@/shared/patient-similarity";

export type PatientSuggestion = {
  id: string; patientCode: string; fullName: string; gender: string; birthDate: string | null; birthYear: number | null;
  phone: string | null; ageYears: number | null; lastVisitDate: string | null; score: number; level: "strong" | "likely" | "weak"; reasons: string[];
};

const MAX_RESULTS = 6;
const MIN_SCORE = 40;
function ageYears(birthDate: string | null, birthYear: number | null): number | null {
  if (birthDate) return Math.max(0, Math.floor(ageInMonths(birthDate, clinicToday()) / 12));
  if (birthYear) return Math.max(0, Number(clinicToday().slice(0, 4)) - birthYear);
  return null;
}
const genderLabel: Record<string, string> = { MALE: "Nam", FEMALE: "Nữ", OTHER: "Khác", UNKNOWN: "Chưa xác định" };

/**
 * Gợi ý hồ sơ đang có gần giống thông tin vừa gõ để tránh tạo trùng. Chỉ trả trường tối thiểu (họ tên, giới tính, tuổi, số điện thoại); người gọi đã có quyền tạo/xem bệnh nhân.
 * So khớp trong bộ nhớ trên các hồ sơ đang hoạt động (chỉ đọc vài cột) vì CSDL chưa có chỉ mục tìm tên không dấu; đủ nhanh ở quy mô một phòng khám.
 */
export async function suggestPatients(prisma: PrismaClient, query: SimilarityQuery): Promise<PatientSuggestion[]> {
  if (foldVi(query.name).length < 2 && !query.nationalId && !query.healthId && !query.insuranceNumber && !(query.phone && query.phone.replace(/\D/g, "").length >= 8)) return [];
  const rows = await prisma.patient.findMany({
    where: { active: true },
    select: { id: true, patientCode: true, fullName: true, gender: true, birthDate: true, birthYear: true, phoneRaw: true, phoneNormalized: true, nationalId: true, healthId: true, insuranceNumber: true },
  });
  const scored = rows
    .map((row) => ({ row, result: scoreSimilarity(query, { fullName: row.fullName, birthDate: row.birthDate ? dateToDateOnly(row.birthDate) : null, birthYear: row.birthYear, phoneNormalized: row.phoneNormalized, nationalId: row.nationalId, healthId: row.healthId, insuranceNumber: row.insuranceNumber }) }))
    .filter((entry) => entry.result.score >= MIN_SCORE)
    .sort((a, b) => b.result.score - a.result.score || a.row.fullName.localeCompare(b.row.fullName, "vi"))
    .slice(0, MAX_RESULTS);
  if (scored.length === 0) return [];
  const visits = await prisma.visit.groupBy({ by: ["patientId"], where: { patientId: { in: scored.map((entry) => entry.row.id) } }, _max: { visitDate: true } });
  const lastVisit = new Map(visits.map((visit) => [visit.patientId, visit._max.visitDate ? dateToDateOnly(visit._max.visitDate) : null]));
  return scored.map(({ row, result }) => ({
    id: row.id, patientCode: row.patientCode, fullName: row.fullName, gender: genderLabel[row.gender] ?? "Chưa xác định",
    birthDate: row.birthDate ? dateToDateOnly(row.birthDate) : null, birthYear: row.birthYear, phone: row.phoneRaw, ageYears: ageYears(row.birthDate ? dateToDateOnly(row.birthDate) : null, row.birthYear),
    lastVisitDate: lastVisit.get(row.id) ?? null, score: result.score, level: result.level, reasons: result.reasons,
  }));
}
