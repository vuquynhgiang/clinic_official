import type { PrismaClient } from "@/generated/prisma/client";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { findNationalDrugByRegistration } from "@/server/medicine/application/national-drug-service";
import { createMedicine, parseMedicineFilter, updateMedicine, type MedicineRecord } from "@/server/medicine/application/medicine-service";
import { MedicineDomainError, MedicineInputSchema, MedicineTypeSchema } from "@/server/medicine/domain/medicine-command";
import { PRESCRIPTION_GROUP_LABEL, PRESCRIPTION_GROUPS } from "@/shared/medicine-national";
import { MEDICINE_BASE_UNIT_LABELS } from "@/shared/medicine-units";
import { STORAGE_CONDITIONS } from "@/shared/storage-rules";
import { choice, integer, looseKey, mapColumns, pickCells, text, type ColumnSpec } from "./columns";
import type { ImportTable } from "./table";
import { countRows, zodMessages, type CommitDecision, type CommitResult, type ImportPreview, type PreviewRow } from "./types";

/** Nhập danh mục thuốc (không đụng tồn kho). Trùng theo mã vạch hoặc tên thì người dùng chọn ghi đè hay bỏ qua. */

type Key = "code" | "name" | "unitBase" | "medicineType" | "conversionUnit" | "price" | "purchasePrice" | "reorderThreshold" | "barcode" | "registrationNumber" | "activeIngredient" | "strength" | "dosageForm" | "prescriptionGroup" | "prescribingUnit" | "administrationRoute" | "storageCondition" | "description";

export const MEDICINE_COLUMNS: ReadonlyArray<ColumnSpec<Key>> = [
  { key: "code", header: "Mã thuốc", aliases: ["Mã", "Mã hàng", "Mã sản phẩm"], hint: "Bỏ trống để hệ thống tự cấp (T00001…). Có mã cũ (vd từ AppSheet) thì giữ nguyên mã đó; mã đã cấp không đổi được.", example: "" },
  { key: "name", header: "Tên thuốc", aliases: ["Tên", "Tên sản phẩm", "Tên hàng"], hint: "Bắt buộc với thuốc mới. Thuốc đang có nhận ra theo Mã thuốc, Barcode hoặc Tên.", example: "Paracetamol 500mg" },
  { key: "unitBase", header: "Đơn vị", aliases: ["Đơn vị tính", "ĐVT", "Đơn vị cơ sở"], hint: `Bắt buộc với thuốc mới. Một trong: ${MEDICINE_BASE_UNIT_LABELS.join(", ")}.`, example: "Hộp" },
  { key: "conversionUnit", header: "Quy đổi", aliases: ["Đơn vị quy đổi", "Số viên/đơn vị", "Hệ số quy đổi"], hint: "Số đơn vị nhỏ nhất trong một đơn vị (vd 1 hộp = 100 viên thì ghi 100). Trống = 1.", example: 100 },
  { key: "price", header: "Giá bán", aliases: ["Đơn giá bán"], hint: "Bắt buộc với thuốc mới. Giá bán một đơn vị nhỏ nhất, số nguyên (đồng).", example: 1500 },
  { key: "purchasePrice", header: "Giá mua", aliases: ["Giá nhập", "Đơn giá nhập"], hint: "Bắt buộc với thuốc mới. Giá mua một đơn vị (theo cột Đơn vị), số nguyên (đồng).", example: 120000 },
  { key: "medicineType", header: "Loại", aliases: ["Loại thuốc"], hint: `${MedicineTypeSchema.options.join(", ")}. Trống = Thuốc uống.`, example: "Thuốc uống" },
  { key: "reorderThreshold", header: "Ngưỡng tồn", aliases: ["Tồn tối thiểu", "Mức tồn tối thiểu"], hint: "Báo sắp hết hàng khi tồn dưới mức này. Trống = 0.", example: 50 },
  { key: "barcode", header: "Barcode", aliases: ["Mã vạch"], hint: "Dùng để quét và nhận biết thuốc trùng.", example: "8934567890123" },
  { key: "registrationNumber", header: "Số đăng ký", aliases: ["SĐK"], hint: "Ví dụ VD-12345-19.", example: "" },
  { key: "activeIngredient", header: "Hoạt chất", hint: "", example: "Paracetamol" },
  { key: "strength", header: "Hàm lượng", hint: "", example: "500mg" },
  { key: "dosageForm", header: "Dạng bào chế", hint: "", example: "Viên nén" },
  { key: "prescriptionGroup", header: "Nhóm kê đơn", hint: `${PRESCRIPTION_GROUPS.map((group) => PRESCRIPTION_GROUP_LABEL[group]).join(", ")}.`, example: "Thuốc thường" },
  { key: "prescribingUnit", header: "Đơn vị kê đơn", hint: "", example: "Viên" },
  { key: "administrationRoute", header: "Đường dùng", hint: "", example: "Uống" },
  { key: "storageCondition", header: "Bảo quản", aliases: ["Điều kiện bảo quản"], hint: "Thường, Mát hoặc Lạnh.", example: "Thường" },
  { key: "description", header: "Mô tả", aliases: ["Ghi chú"], hint: "", example: "" },
];

const LABELS = Object.fromEntries(MEDICINE_COLUMNS.map((column) => [column.key, column.header]));
const GROUP_ALIASES = Object.fromEntries(PRESCRIPTION_GROUPS.map((group) => [PRESCRIPTION_GROUP_LABEL[group], group]));
const STORAGE_ALIASES: Record<string, (typeof STORAGE_CONDITIONS)[number]> = { thuong: "NORMAL", mat: "COOL", lanh: "COLD", normal: "NORMAL", cool: "COOL", cold: "COLD" };

export type MedicineImportValues = Partial<Record<Key, string | number | null>>;

function readRow(cells: Partial<Record<Key, unknown>>, present: Set<Key>): { values: MedicineImportValues; errors: string[] } {
  const values: MedicineImportValues = {};
  const errors: string[] = [];
  const bad = (key: Key, raw: unknown, expected: string) => errors.push(`${LABELS[key]} "${text(raw as Parameters<typeof text>[0])}" không hợp lệ (${expected}).`);
  for (const key of present) {
    const cell = cells[key] as Parameters<typeof text>[0];
    if (key === "unitBase") { const v = choice(cell, MEDICINE_BASE_UNIT_LABELS); if (v === "invalid") bad(key, cell, MEDICINE_BASE_UNIT_LABELS.join(", ")); else values.unitBase = v; }
    else if (key === "medicineType") { const v = choice(cell, MedicineTypeSchema.options); if (v === "invalid") bad(key, cell, MedicineTypeSchema.options.join(", ")); else values.medicineType = v; }
    else if (key === "prescriptionGroup") { const v = choice(cell, PRESCRIPTION_GROUPS, GROUP_ALIASES); if (v === "invalid") bad(key, cell, Object.keys(GROUP_ALIASES).join(", ")); else values.prescriptionGroup = v; }
    else if (key === "storageCondition") { const v = choice(cell, STORAGE_CONDITIONS, STORAGE_ALIASES); if (v === "invalid") bad(key, cell, "Thường, Mát, Lạnh"); else values.storageCondition = v; }
    else if (key === "conversionUnit" || key === "price" || key === "purchasePrice" || key === "reorderThreshold") {
      const v = integer(cell);
      if (Number.isNaN(v)) bad(key, cell, "số nguyên"); else values[key] = v;
    } else values[key] = text(cell);
  }
  return { values, errors };
}

/** Dữ liệu nhập của thuốc từ giá trị file; `base` là thuốc đang có khi ghi đè (cột vắng, ô trống giữ nguyên). */
function toInput(values: MedicineImportValues, base?: MedicineRecord): Record<string, unknown> {
  const input: Record<string, unknown> = base ? {
    name: base.name, medicineType: base.medicineType, unitBase: base.unitBase, description: base.description, price: base.price, purchasePrice: base.purchasePrice,
    conversionUnit: base.conversionUnit, reorderThreshold: base.reorderThreshold, barcode: base.barcode, registrationNumber: base.registrationNumber,
    activeIngredient: base.activeIngredient, strength: base.strength, dosageForm: base.dosageForm, prescriptionGroup: base.prescriptionGroup,
    prescribingUnit: base.prescribingUnit, administrationRoute: base.administrationRoute, storageCondition: base.storageCondition,
  } : { conversionUnit: 1, reorderThreshold: 0 };
  for (const [key, value] of Object.entries(values)) {
    if (value === null && (base || key === "conversionUnit" || key === "reorderThreshold")) continue;
    input[key] = value;
  }
  return input;
}

/** Thuốc trùng: cùng mã thuốc, cùng barcode (đang hiệu lực), hoặc cùng tên (không phân biệt dấu, hoa thường), kể cả thuốc đã ngừng. */
async function duplicatesOf(repository: PrismaMedicineRepository, name: string, barcode: string | null | undefined, code?: string | null): Promise<MedicineRecord[]> {
  const found = new Map<string, MedicineRecord>();
  const normalizedCode = code?.trim().toUpperCase();
  if (normalizedCode) for (const item of (await repository.list(parseMedicineFilter({ search: normalizedCode, active: "all", pageSize: 100 }))).items) if (item.code === normalizedCode) found.set(item.id, item);
  if (barcode) { const hit = await repository.lookupBarcode(barcode); if (hit) found.set(hit.medicine.id, hit.medicine); }
  if (name) {
    const byName = await repository.list(parseMedicineFilter({ search: name, active: "all", pageSize: 100 }));
    for (const item of byName.items) if (looseKey(item.name) === looseKey(name)) found.set(item.id, item);
  }
  return [...found.values()];
}

const describe = (medicine: MedicineRecord) => ({ id: medicine.id, label: medicine.name, detail: [medicine.code, medicine.unitBase, medicine.barcode, medicine.active ? null : "đã ngừng dùng"].filter(Boolean).join(" · ") });

export async function previewMedicineImport(prisma: PrismaClient, table: ImportTable): Promise<ImportPreview<MedicineImportValues>> {
  const { mapping } = mapColumns(table.headers, MEDICINE_COLUMNS);
  const present = new Set(mapping.values());
  // Cập nhật thuốc đang có (vd bổ sung số đăng ký, hoạt chất cho đơn thuốc quốc gia) chỉ cần một cột nhận ra thuốc và các cột cần đổi.
  if (!present.has("code") && !present.has("name") && !present.has("barcode")) throw new MedicineDomainError("VALIDATION_ERROR", "File cần ít nhất một cột để nhận ra thuốc: Mã thuốc, Barcode hoặc Tên thuốc.");
  const repository = new PrismaMedicineRepository(prisma);
  const seenNames = new Map<string, number>();
  const seenBarcodes = new Map<string, number>();
  const seenCodes = new Map<string, number>();
  const rows: PreviewRow<MedicineImportValues>[] = [];
  for (const row of table.rows) {
    const { values, errors } = readRow(pickCells(row, mapping), present);
    const summary = [values.code, values.name, values.unitBase, values.barcode].filter(Boolean).join(" · ");
    if (errors.length) { rows.push({ rowNumber: row.rowNumber, status: "error", errors, values, summary }); continue; }
    const name = typeof values.name === "string" ? values.name : "";
    const barcode = typeof values.barcode === "string" ? values.barcode : null;
    const code = typeof values.code === "string" ? values.code.trim().toUpperCase() : null;
    if (!name && !barcode && !code) { rows.push({ rowNumber: row.rowNumber, status: "error", errors: ["Cần Mã thuốc, Barcode hoặc Tên thuốc để nhận ra thuốc."], values, summary }); continue; }
    const earlier = (name ? seenNames.get(looseKey(name)) : undefined) ?? (barcode ? seenBarcodes.get(barcode) : undefined) ?? (code ? seenCodes.get(code) : undefined);
    if (earlier) { rows.push({ rowNumber: row.rowNumber, status: "error", errors: [`Trùng với dòng ${earlier} trong file.`], values, summary }); continue; }
    if (name) seenNames.set(looseKey(name), row.rowNumber);
    if (barcode) seenBarcodes.set(barcode, row.rowNumber);
    if (code) seenCodes.set(code, row.rowNumber);
    const candidates = await duplicatesOf(repository, name, barcode, code);
    if (candidates.length === 0 && !name) { rows.push({ rowNumber: row.rowNumber, status: "error", errors: ["Không tìm thấy thuốc theo Mã thuốc/Barcode; thuốc mới cần Tên thuốc."], values, summary }); continue; }
    // Dòng trùng sẽ được ghép vào thuốc đang có (cột vắng giữ nguyên), nên kiểm tra dữ liệu SAU khi ghép, không phải như tạo mới.
    const parsed = MedicineInputSchema.safeParse(toInput(values, candidates[0]));
    if (!parsed.success) { rows.push({ rowNumber: row.rowNumber, status: "error", errors: zodMessages(parsed.error.issues, LABELS), values, summary }); continue; }
    rows.push(candidates.length
      ? { rowNumber: row.rowNumber, status: "duplicate", errors: [], values, summary, duplicates: candidates.map(describe) }
      : { rowNumber: row.rowNumber, status: "ok", errors: [], values, summary });
  }
  return { kind: "medicines", rows, counts: countRows(rows), ignoredColumns: table.headers.filter((header) => header && !mapping.has(header)) };
}

/** Ghi các dòng đã chọn, mỗi dòng độc lập và kiểm tra lại từ đầu (xem `commitPatientImport`). */
/** Tự liên kết danh mục quốc gia khi số đăng ký khớp một thuốc chuẩn; không khớp thì giữ liên kết cũ (không gửi khóa). */
async function withNationalLink<T extends { registrationNumber?: string | null }>(prisma: PrismaClient, input: T): Promise<T & { nationalDrugId?: string }> {
  const drug = await findNationalDrugByRegistration(prisma, input.registrationNumber);
  return drug ? { ...input, nationalDrugId: drug.id } : input;
}

export async function commitMedicineImport(prisma: PrismaClient, actorId: string, decisions: CommitDecision<MedicineImportValues>[]): Promise<CommitResult[]> {
  const repository = new PrismaMedicineRepository(prisma);
  const results: CommitResult[] = [];
  for (const decision of decisions) {
    if (decision.action === "skip") { results.push({ rowNumber: decision.rowNumber, outcome: "skipped" }); continue; }
    try {
      const name = typeof decision.values.name === "string" ? decision.values.name.trim() : "";
      const candidates = await duplicatesOf(repository, name, typeof decision.values.barcode === "string" ? decision.values.barcode : null, typeof decision.values.code === "string" ? decision.values.code : null);
      if (decision.action === "create") {
        if (candidates.length) { results.push({ rowNumber: decision.rowNumber, outcome: "failed", message: "Đã có thuốc trùng; chọn ghi đè hoặc bỏ qua." }); continue; }
        if (!name) { results.push({ rowNumber: decision.rowNumber, outcome: "failed", message: "Tên thuốc là bắt buộc với thuốc mới." }); continue; }
        const fresh = MedicineInputSchema.safeParse(toInput(decision.values));
        if (!fresh.success) { results.push({ rowNumber: decision.rowNumber, outcome: "failed", message: zodMessages(fresh.error.issues, LABELS).join(" ") }); continue; }
        const created = await createMedicine(await withNationalLink(prisma, fresh.data), actorId, repository);
        results.push({ rowNumber: decision.rowNumber, outcome: "created", id: created.id });
        continue;
      }
      const target = candidates.find((candidate) => candidate.id === decision.targetId);
      if (!target) { results.push({ rowNumber: decision.rowNumber, outcome: "failed", message: "Thuốc cần ghi đè không còn trùng với dòng này." }); continue; }
      const merged = MedicineInputSchema.safeParse(toInput(decision.values, target));
      if (!merged.success) { results.push({ rowNumber: decision.rowNumber, outcome: "failed", message: zodMessages(merged.error.issues, LABELS).join(" ") }); continue; }
      const updated = await updateMedicine(target.id, await withNationalLink(prisma, merged.data), actorId, repository);
      results.push({ rowNumber: decision.rowNumber, outcome: "updated", id: updated.id });
    } catch (error) {
      if (error instanceof MedicineDomainError) results.push({ rowNumber: decision.rowNumber, outcome: "failed", message: error.message });
      else throw error;
    }
  }
  return results;
}
