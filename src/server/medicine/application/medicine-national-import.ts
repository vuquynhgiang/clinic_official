import type { PrismaClient } from "@/generated/prisma/client";
import { parseCsv } from "@/shared/csv";
import { isValidRegistrationNumber, normalizeRegistrationNumber, temporaryRegistrationFor, type PrescriptionGroup } from "@/shared/medicine-national";
import { MedicineDomainError } from "../domain/medicine-command";

export type MedicineNationalImportResult = { rows: number; updated: number; unchanged: number; notFound: string[]; errors: string[] };

const MAX_ROWS = 5000;
const MAX_SHOWN = 15;
const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]/g, "");

const COLUMN_ALIASES: Record<string, string[]> = {
  barcode: ["mavach", "barcode", "mathuoc"],
  name: ["tenthuoc", "ten"],
  registrationNumber: ["sodangky", "sdk", "sodk", "dangky", "sodangkyluuhanh"],
  activeIngredient: ["hoatchat", "hoatchatchinh", "bietduoc"],
  strength: ["hamluong"],
  dosageForm: ["dangbaoche"],
  prescriptionGroup: ["nhomkedon", "nhomthuoc", "loaidon"],
  prescribingUnit: ["donvikedon", "donvitinh", "donvi"],
  administrationRoute: ["duongdung"],
};

const GROUP_WORDS: Array<[RegExp, PrescriptionGroup]> = [[/^(c|thuong|thuongthuong)$/, "c"], [/^(h|huongthan|huongthanvatienchat|tienchat)$/, "h"], [/^(n|gaynghien)$/, "n"], [/^(y|yhoccotruyen|yhct)$/, "y"]];
const parseGroup = (value: string): PrescriptionGroup | null => {
  const key = fold(value);
  return GROUP_WORDS.find(([pattern]) => pattern.test(key))?.[1] ?? null;
};

/**
 * Nhập hàng loạt dữ liệu đơn thuốc quốc gia cho thuốc đã có, từ CSV UTF-8 có dòng tiêu đề. Tìm thuốc theo cột Mã vạch (ưu tiên) hoặc Tên thuốc (khớp đúng, không phân biệt hoa thường).
 * Các cột dữ liệu: Số đăng ký, Hoạt chất, Hàm lượng, Dạng bào chế, Nhóm kê đơn (c, h, n, y hoặc tên), Đơn vị kê đơn, Đường dùng. Ô trống thì giữ nguyên giá trị hiện có.
 */
export async function importMedicineNationalDataCsv(prisma: PrismaClient, text: string, actorId: string): Promise<MedicineNationalImportResult> {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new MedicineDomainError("VALIDATION_ERROR", "File cần có dòng tiêu đề và ít nhất một dòng dữ liệu.");
  const header = rows[0].map(fold);
  const columnOf = (field: string) => header.findIndex((cell) => COLUMN_ALIASES[field].includes(cell));
  const index = Object.fromEntries(Object.keys(COLUMN_ALIASES).map((field) => [field, columnOf(field)])) as Record<string, number>;
  if (index.barcode < 0 && index.name < 0) throw new MedicineDomainError("VALIDATION_ERROR", "Cần cột Mã vạch hoặc Tên thuốc để tìm thuốc.");
  if (!["registrationNumber", "activeIngredient", "strength", "dosageForm", "prescriptionGroup", "prescribingUnit", "administrationRoute"].some((field) => index[field] >= 0)) throw new MedicineDomainError("VALIDATION_ERROR", "Không có cột dữ liệu nào (Số đăng ký, Hoạt chất, Hàm lượng, Dạng bào chế, Nhóm kê đơn, Đơn vị kê đơn, Đường dùng).");
  const data = rows.slice(1);
  if (data.length > MAX_ROWS) throw new MedicineDomainError("VALIDATION_ERROR", `File quá lớn (tối đa ${MAX_ROWS.toLocaleString("vi-VN")} dòng).`);

  const medicines = await prisma.medicine.findMany({ select: { id: true, barcode: true, name: true, registrationNumber: true, activeIngredient: true, strength: true, dosageForm: true, prescriptionGroup: true, prescribingUnit: true, administrationRoute: true } });
  const byBarcode = new Map(medicines.filter((item) => item.barcode).map((item) => [item.barcode as string, item]));
  const byName = new Map(medicines.map((item) => [item.name.trim().toLocaleLowerCase("vi-VN"), item]));
  const result: MedicineNationalImportResult = { rows: data.length, updated: 0, unchanged: 0, notFound: [], errors: [] };
  const updates: Array<{ id: string; data: Record<string, string> }> = [];
  const cell = (row: string[], field: string) => (index[field] >= 0 ? (row[index[field]] ?? "").trim() : "");
  const note = (list: string[], message: string) => { if (list.length < MAX_SHOWN) list.push(message); };

  data.forEach((row, position) => {
    const line = position + 2;
    const barcode = cell(row, "barcode");
    const name = cell(row, "name");
    const medicine = (barcode ? byBarcode.get(barcode) : undefined) ?? (name ? byName.get(name.toLocaleLowerCase("vi-VN")) : undefined);
    if (!medicine) { note(result.notFound, `Dòng ${line}: ${barcode || name || "(trống)"}`); return; }
    const next: Record<string, string> = {};
    const registration = cell(row, "registrationNumber");
    if (registration) {
      const normalized = normalizeRegistrationNumber(registration);
      if (!isValidRegistrationNumber(normalized)) { note(result.errors, `Dòng ${line}: số đăng ký “${registration}” không hợp lệ.`); return; }
      next.registrationNumber = normalized;
    }
    const group = cell(row, "prescriptionGroup");
    if (group) {
      const parsed = parseGroup(group);
      if (!parsed) { note(result.errors, `Dòng ${line}: nhóm kê đơn “${group}” không hợp lệ (dùng c, h, n, y hoặc Thường, Hướng thần, Gây nghiện, Y học cổ truyền).`); return; }
      next.prescriptionGroup = parsed;
    }
    const limits: Array<[string, number, string]> = [["activeIngredient", 500, "Hoạt chất"], ["strength", 100, "Hàm lượng"], ["dosageForm", 100, "Dạng bào chế"], ["prescribingUnit", 50, "Đơn vị kê đơn"], ["administrationRoute", 100, "Đường dùng"]];
    for (const [field, max, label] of limits) {
      const value = cell(row, field);
      if (!value) continue;
      if (value.length > max) { note(result.errors, `Dòng ${line}: ${label} quá ${max} ký tự.`); return; }
      next[field] = value;
    }
    const changed = Object.fromEntries(Object.entries(next).filter(([field, value]) => (medicine as unknown as Record<string, string | null>)[field] !== value));
    if (Object.keys(changed).length === 0) { result.unchanged += 1; return; }
    updates.push({ id: medicine.id, data: changed });
  });

  if (updates.length > 0) {
    await prisma.$transaction(async (transaction) => {
      for (const update of updates) await transaction.medicine.update({ where: { id: update.id }, data: update.data });
      await transaction.auditEvent.create({ data: { actorId, action: "MEDICINE_NATIONAL_DATA_IMPORTED", objectType: "Medicine", objectId: null, metadata: { updated: updates.length, rows: data.length } } });
    });
  }
  result.updated = updates.length;
  return result;
}

/** Gán mã tạm `TAM-xxxxxxxx` cho thuốc (không phải dụng cụ y tế) chưa có số đăng ký, để chạy thử luồng đơn thuốc. Không đụng thuốc đã có số đăng ký; chạy lại không đổi gì. */
export async function assignTemporaryRegistrationNumbers(prisma: PrismaClient, actorId: string): Promise<{ assigned: number }> {
  const rows = await prisma.medicine.findMany({ where: { registrationNumber: null, medicineType: { not: "MEDICAL_DEVICE" } }, select: { id: true } });
  if (rows.length === 0) return { assigned: 0 };
  await prisma.$transaction(async (transaction) => {
    for (const row of rows) await transaction.medicine.update({ where: { id: row.id }, data: { registrationNumber: temporaryRegistrationFor(row.id) } });
    await transaction.auditEvent.create({ data: { actorId, action: "MEDICINE_TEMP_REGISTRATION_ASSIGNED", objectType: "Medicine", objectId: "bulk", metadata: { count: rows.length } } });
  });
  return { assigned: rows.length };
}
