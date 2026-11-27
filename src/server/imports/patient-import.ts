import type { PrismaClient } from "@/generated/prisma/client";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { createPatient, updatePatient, type PatientRecord } from "@/server/clinical/application/patient-service";
import { normalizePhone, PatientDomainError, PatientGenderSchema, PatientInputSchema } from "@/server/clinical/domain/patient-command";
import { dateOnlyToDate } from "@/shared/clinic-date";
import { choice, dateOnly, integer, looseKey, mapColumns, pickCells, text, type ColumnSpec } from "./columns";
import type { ImportTable } from "./table";
import { countRows, zodMessages, type CommitDecision, type CommitResult, type ImportPreview, type PreviewRow } from "./types";

/** Nhập danh sách bệnh nhân. Trùng (theo quy tắc trùng của màn thêm bệnh nhân) thì người dùng chọn ghi đè hay bỏ qua. */

type Key = "fullName" | "gender" | "birthDate" | "birthYear" | "phoneRaw" | "address" | "notes" | "nationalId" | "healthId" | "insuranceNumber" | "guardianName" | "guardianPhone" | "guardianAddress";

export const PATIENT_COLUMNS: ReadonlyArray<ColumnSpec<Key>> = [
  { key: "fullName", header: "Họ và tên", aliases: ["Họ tên", "Tên bệnh nhân", "Tên"], required: true, hint: "Bắt buộc.", example: "Nguyễn Văn An" },
  { key: "gender", header: "Giới tính", aliases: ["Phái"], required: true, hint: "Nam, Nữ, Khác hoặc Chưa xác định.", example: "Nam" },
  { key: "birthDate", header: "Ngày sinh", hint: "Ngày dd/mm/yyyy (hoặc ô kiểu ngày của Excel). Chỉ điền một trong Ngày sinh hoặc Năm sinh.", example: "15/03/1985" },
  { key: "birthYear", header: "Năm sinh", hint: "Khi không biết ngày sinh cụ thể.", example: "" },
  { key: "phoneRaw", header: "Số điện thoại", aliases: ["SĐT", "Điện thoại", "Di động"], hint: "Dùng để nhận biết bệnh nhân trùng.", example: "0901234567" },
  { key: "address", header: "Địa chỉ", hint: "", example: "12 Lê Lợi, Phường 1" },
  { key: "nationalId", header: "CCCD", aliases: ["Số CCCD", "Số định danh", "Căn cước"], hint: "12 chữ số.", example: "" },
  { key: "healthId", header: "Mã định danh y tế", hint: "10 ký tự chữ hoặc số.", example: "" },
  { key: "insuranceNumber", header: "Số thẻ BHYT", aliases: ["BHYT", "Thẻ BHYT"], hint: "10 chữ số (thẻ mới) hoặc 15 ký tự (thẻ cũ).", example: "" },
  { key: "notes", header: "Ghi chú", hint: "", example: "" },
  { key: "guardianName", header: "Người giám hộ", aliases: ["Họ tên người giám hộ"], hint: "Cho trẻ em.", example: "" },
  { key: "guardianPhone", header: "SĐT người giám hộ", aliases: ["Số điện thoại người giám hộ"], hint: "", example: "" },
  { key: "guardianAddress", header: "Địa chỉ người giám hộ", hint: "", example: "" },
];

const LABELS = Object.fromEntries(PATIENT_COLUMNS.map((column) => [column.key, column.header]));
const GENDER_ALIASES = { nu: "Nữ", female: "Nữ", f: "Nữ", male: "Nam", m: "Nam", other: "Khác", "khong ro": "Chưa xác định", "chua ro": "Chưa xác định" } as const;

/** Giá trị đọc từ file; chỉ có khóa của các cột có trong file (cột vắng = giữ nguyên khi ghi đè). */
export type PatientImportValues = Partial<Record<Key, string | number | null>>;

function readRow(cells: Partial<Record<Key, unknown>>, present: Set<Key>): { values: PatientImportValues; errors: string[] } {
  const values: PatientImportValues = {};
  const errors: string[] = [];
  for (const key of present) {
    const cell = cells[key] as Parameters<typeof text>[0];
    if (key === "gender") {
      const gender = choice(cell, PatientGenderSchema.options, GENDER_ALIASES);
      if (gender === "invalid") errors.push(`Giới tính "${text(cell)}" không hợp lệ (Nam, Nữ, Khác, Chưa xác định).`);
      else values.gender = gender;
    } else if (key === "birthDate") {
      const date = dateOnly(cell);
      if (date === "invalid") errors.push(`Ngày sinh "${text(cell)}" không đọc được (dùng dd/mm/yyyy).`);
      else values.birthDate = date;
    } else if (key === "birthYear") {
      const year = integer(cell);
      if (Number.isNaN(year)) errors.push(`Năm sinh "${text(cell)}" không phải số.`);
      else values.birthYear = year;
    } else values[key] = text(cell);
  }
  return { values, errors };
}

/** Đổi giá trị từ file sang dữ liệu nhập của hồ sơ bệnh nhân; `base` là hồ sơ đang có khi ghi đè (giữ nguyên cột vắng). */
function toInput(values: PatientImportValues, base?: PatientRecord): Record<string, unknown> {
  const fromBase = base ? {
    fullName: base.fullName, gender: base.gender, birthDate: base.birthDate, birthYear: base.birthYear, phoneRaw: base.phoneRaw, address: base.address,
    provinceId: base.provinceId, wardId: base.wardId, notes: base.notes, nationalId: base.nationalId, healthId: base.healthId, insuranceNumber: base.insuranceNumber,
    guardianName: base.guardianName, guardianPhone: base.guardianPhone, guardianAddress: base.guardianAddress,
  } : {};
  const input: Record<string, unknown> = { ...fromBase };
  for (const [key, value] of Object.entries(values)) {
    // Ô trống trong file không xóa dữ liệu đang có khi ghi đè.
    if (value === null && base) continue;
    input[key] = key === "birthDate" && typeof value === "string" ? dateOnlyToDate(value) : value;
  }
  // Ngày sinh và năm sinh loại trừ nhau: file có cái nào thì bỏ cái kia của hồ sơ cũ.
  if (values.birthDate) input.birthYear = null;
  if (values.birthYear) input.birthDate = null;
  return input;
}

const describe = (candidate: { patientCode: string; fullName: string; phoneRaw: string | null; birthDate: Date | null; birthYear: number | null }) => ({
  label: `${candidate.patientCode} · ${candidate.fullName}`,
  detail: [candidate.phoneRaw, candidate.birthDate ? candidate.birthDate.toISOString().slice(0, 10) : candidate.birthYear].filter(Boolean).join(" · "),
});

export async function previewPatientImport(prisma: PrismaClient, table: ImportTable): Promise<ImportPreview<PatientImportValues>> {
  const { mapping, missing } = mapColumns(table.headers, PATIENT_COLUMNS);
  if (missing.length) throw new PatientDomainError("VALIDATION_ERROR", `File thiếu cột bắt buộc: ${missing.map((column) => column.header).join(", ")}.`);
  const present = new Set(mapping.values());
  const repository = new PrismaPatientRepository(prisma);
  const seenInFile = new Map<string, number>();
  const rows: PreviewRow<PatientImportValues>[] = [];
  for (const row of table.rows) {
    const { values, errors } = readRow(pickCells(row, mapping), present);
    const summary = [values.fullName, values.phoneRaw, values.birthDate ?? values.birthYear].filter(Boolean).join(" · ");
    if (errors.length) { rows.push({ rowNumber: row.rowNumber, status: "error", errors, values, summary }); continue; }
    const parsed = PatientInputSchema.safeParse(toInput(values));
    if (!parsed.success) { rows.push({ rowNumber: row.rowNumber, status: "error", errors: zodMessages(parsed.error.issues, LABELS), values, summary }); continue; }
    const fileKey = `${looseKey(parsed.data.fullName)}|${normalizePhone(parsed.data.phoneRaw) ?? parsed.data.birthDate?.toISOString() ?? ""}`;
    const earlier = seenInFile.get(fileKey);
    if (earlier && (parsed.data.phoneRaw || parsed.data.birthDate)) { rows.push({ rowNumber: row.rowNumber, status: "error", errors: [`Trùng với dòng ${earlier} trong file.`], values, summary }); continue; }
    seenInFile.set(fileKey, row.rowNumber);
    const candidates = await repository.findDuplicateCandidates(parsed.data);
    rows.push(candidates.length
      ? { rowNumber: row.rowNumber, status: "duplicate", errors: [], values, summary, duplicates: candidates.map((candidate) => ({ id: candidate.id, ...describe(candidate) })) }
      : { rowNumber: row.rowNumber, status: "ok", errors: [], values, summary });
  }
  return { kind: "patients", rows, counts: countRows(rows), ignoredColumns: table.headers.filter((header) => header && !mapping.has(header)) };
}

/**
 * Ghi các dòng đã chọn. Mỗi dòng độc lập (dòng lỗi không chặn dòng khác) và được kiểm tra lại từ đầu, kể cả trùng:
 * - `create`: tạo mới; nếu lúc này đã có hồ sơ trùng thì không tạo (báo lỗi), tránh tạo trùng ngoài ý muốn.
 * - `overwrite`: chỉ ghi đè hồ sơ nằm trong danh sách trùng hiện tại; cột vắng hoặc ô trống giữ nguyên dữ liệu cũ.
 * Tạo mới dùng khóa idempotency theo lần nhập + số dòng, nên bấm Nhập lại không tạo trùng.
 */
export async function commitPatientImport(prisma: PrismaClient, actorId: string, batchId: string, decisions: CommitDecision<PatientImportValues>[]): Promise<CommitResult[]> {
  const repository = new PrismaPatientRepository(prisma);
  const results: CommitResult[] = [];
  for (const decision of decisions) {
    if (decision.action === "skip") { results.push({ rowNumber: decision.rowNumber, outcome: "skipped" }); continue; }
    try {
      const fresh = PatientInputSchema.safeParse(toInput(decision.values));
      if (!fresh.success) { results.push({ rowNumber: decision.rowNumber, outcome: "failed", message: zodMessages(fresh.error.issues, LABELS).join(" ") }); continue; }
      if (decision.action === "create") {
        const created = await createPatient(toInput(decision.values), actorId, repository, { idempotencyKey: `import:${batchId}:${decision.rowNumber}` });
        results.push({ rowNumber: decision.rowNumber, outcome: "created", id: created.id });
        continue;
      }
      const candidates = await repository.findDuplicateCandidates(fresh.data);
      const target = candidates.find((candidate) => candidate.id === decision.targetId);
      if (!target) { results.push({ rowNumber: decision.rowNumber, outcome: "failed", message: "Hồ sơ cần ghi đè không còn trùng với dòng này." }); continue; }
      const current = await repository.findById(target.id);
      if (!current) { results.push({ rowNumber: decision.rowNumber, outcome: "failed", message: "Không tìm thấy hồ sơ cần ghi đè." }); continue; }
      const updated = await updatePatient(current.id, toInput(decision.values, current), actorId, repository);
      results.push({ rowNumber: decision.rowNumber, outcome: "updated", id: updated.id });
    } catch (error) {
      if (error instanceof PatientDomainError) {
        const message = error.code === "DUPLICATE_CANDIDATES" ? "Đã có hồ sơ trùng; chọn ghi đè hoặc bỏ qua." : error.message;
        results.push({ rowNumber: decision.rowNumber, outcome: "failed", message });
      } else throw error;
    }
  }
  return results;
}
