import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { IcdCsvError, ICD_CODE_PATTERN, normalizeIcdCode, chapterOf, parseIcd10Csv } from "@/shared/icd10-csv";

export { ICD_CODE_PATTERN, normalizeIcdCode, chapterOf };

export class CatalogDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND">("CatalogDomainError") {}


export type TreatmentFormView = { code: string; name: string; note: string | null; active: boolean };

export async function listTreatmentForms(prisma: PrismaClient, options: { includeInactive?: boolean; keepCode?: string | null } = {}): Promise<TreatmentFormView[]> {
  const rows = await prisma.treatmentForm.findMany({
    where: options.includeInactive ? {} : { OR: [{ active: true }, ...(options.keepCode ? [{ code: options.keepCode }] : [])] },
    orderBy: { sortOrder: "asc" }, select: { code: true, name: true, note: true, active: true },
  });
  return rows;
}

export async function setTreatmentFormActive(prisma: PrismaClient, code: string, active: unknown, actorId: string): Promise<TreatmentFormView> {
  if (typeof active !== "boolean") throw new CatalogDomainError("VALIDATION_ERROR", "Trạng thái không hợp lệ.");
  const existing = await prisma.treatmentForm.findUnique({ where: { code } });
  if (!existing) throw new CatalogDomainError("NOT_FOUND", "Không tìm thấy hình thức điều trị.");
  if (existing.active === active) return { code: existing.code, name: existing.name, note: existing.note, active: existing.active };
  const updated = await prisma.$transaction(async (transaction) => {
    const row = await transaction.treatmentForm.update({ where: { code }, data: { active } });
    await transaction.auditEvent.create({ data: { actorId, action: "TREATMENT_FORM_TOGGLED", objectType: "TreatmentForm", objectId: code, metadata: { active } } });
    return row;
  });
  return { code: updated.code, name: updated.name, note: updated.note, active: updated.active };
}

export type IcdSearchItem = { code: string; name: string };

/** Tìm mã bệnh theo đầu mã hoặc một phần tên (không phân biệt hoa thường); mã khớp đầu mã xếp trước. */
export async function searchIcd10(prisma: PrismaClient, query: string, limit = 20): Promise<IcdSearchItem[]> {
  const text = query.trim().slice(0, 100);
  if (!text) return [];
  const take = Math.min(Math.max(Math.trunc(limit) || 20, 1), 50);
  const byCode = await prisma.icd10Code.findMany({ where: { active: true, code: { startsWith: normalizeIcdCode(text) } }, orderBy: { code: "asc" }, take, select: { code: true, name: true } });
  if (byCode.length >= take) return byCode;
  const byName = await prisma.icd10Code.findMany({ where: { active: true, name: { contains: text, mode: "insensitive" }, code: { notIn: byCode.map((item) => item.code) } }, orderBy: { code: "asc" }, take: take - byCode.length, select: { code: true, name: true } });
  return [...byCode, ...byName];
}

export type IcdSummary = { total: number; chapters: Array<{ chapter: string; rangeCode: string; name: string; count: number }>; unassigned: number };

export async function getIcd10Summary(prisma: PrismaClient): Promise<IcdSummary> {
  const [chapters, counts, total] = await Promise.all([
    prisma.icd10Chapter.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.icd10Code.groupBy({ by: ["chapter"], _count: { _all: true } }),
    prisma.icd10Code.count(),
  ]);
  const countOf = new Map(counts.map((item) => [item.chapter, item._count._all]));
  return { total, chapters: chapters.map((item) => ({ chapter: item.chapter, rangeCode: item.rangeCode, name: item.name, count: countOf.get(item.chapter) ?? 0 })), unassigned: countOf.get(null) ?? 0 };
}

/** Chương chứa một mã bệnh: so sánh 3 ký tự đầu của mã với dải "A00–B99". */
export type IcdImportResult = { rows: number; added: number; updated: number; skipped: number; errors: string[] };

/**
 * Nhập danh mục mã bệnh từ CSV (UTF-8): cột mã bệnh và tên bệnh, có hoặc không có dòng tiêu đề. Mã đã có thì cập nhật tên; dòng sai bị bỏ qua và báo lý do.
 * Dòng đầu tiên là tiêu đề nếu ô mã không giống mã ICD.
 */
export async function importIcd10Csv(prisma: PrismaClient, text: string, actorId: string): Promise<IcdImportResult> {
  const chapters = await prisma.icd10Chapter.findMany({ select: { chapter: true, rangeCode: true } });
  let parsedFile;
  try {
    parsedFile = parseIcd10Csv(text, chapters);
  } catch (error) {
    if (error instanceof IcdCsvError) throw new CatalogDomainError("VALIDATION_ERROR", error.message);
    throw error;
  }
  const { rows: rowCount, entries, skipped, errors } = parsedFile;
  const before = await prisma.icd10Code.count({ where: { code: { in: entries.map(([code]) => code) } } });
  await prisma.$transaction(async (transaction) => {
    for (let start = 0; start < entries.length; start += 500) {
      const batch = entries.slice(start, start + 500);
      await transaction.$executeRaw(Prisma.sql`INSERT INTO icd10_codes (code, name, chapter, active, updated_at) VALUES ${Prisma.join(batch.map(([code, value]) => Prisma.sql`(${code}, ${value.name}, ${value.chapter}, true, now())`))}
        ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, chapter = EXCLUDED.chapter, active = true, updated_at = now()`);
    }
    await transaction.auditEvent.create({ data: { actorId, action: "ICD10_IMPORTED", objectType: "Icd10Code", objectId: null, metadata: { codes: entries.length, updated: before, skipped } } });
  }, { timeout: 60_000 });
  return { rows: rowCount, added: entries.length - before, updated: before, skipped, errors };
}
