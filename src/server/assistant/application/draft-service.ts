import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { PrismaInventoryDocumentRepository } from "@/server/inventory/adapters/prisma-inventory-document-repository";
import { PrismaInventoryReceiptRepository } from "@/server/inventory/adapters/prisma-inventory-receipt-repository";
import { finalizeInventoryReceipt } from "@/server/inventory/application/close-inventory-receipt";
import { InventoryReceiptInputError, parseInventoryReceiptInput, type InventoryReceiptInput } from "@/server/inventory/application/inventory-receipt-input";
import { withTransactionRetry } from "@/server/inventory/application/post-ledger-entry";
import { InventoryDocumentDomainError, parseInventoryDocumentInput, type InventoryDispatchInput } from "@/server/inventory/domain/inventory-document-command";
import { matchMedicine } from "@/server/inventory/ocr/medicine-matcher";
import type { OcrProposal } from "@/server/inventory/ocr/ocr-receipt-service";
import { clinicToday, isDateOnly } from "@/shared/clinic-date";
import type {
  DispatchDraftLine, DispatchDraftPayload, DraftLocationOption, DraftMedicineOption, DraftStockOption, DraftView, ReceiptDraftLine, ReceiptDraftPayload,
} from "../domain/draft-types";
import type { ToolContext } from "../domain/assistant-types";
import { AssistantDomainError, assertPermission } from "../domain/permissions";

const MAX_DRAFT_LINES = 100;
const MAX_QUANTITY_PER_LINE = 100_000;
const DEFAULT_TTL_HOURS = 24;

const dateOnlyOrNull = (value: unknown): string | null => (typeof value === "string" && isDateOnly(value) ? value : null);
const optionalInt = (value: unknown): number | null => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null);
/** Chuỗi do LLM/ảnh đưa vào chỉ để hiển thị: cắt ngắn, bỏ ký tự điều khiển. */
const cleanText = (value: unknown, max = 200): string => (typeof value === "string" ? value.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "");

function ttlMs(): number { return (Number(process.env.ASSISTANT_DRAFT_TTL_HOURS) || DEFAULT_TTL_HOURS) * 3_600_000; }

async function listLocationOptions(prisma: PrismaClient): Promise<DraftLocationOption[]> {
  const rows = await prisma.location.findMany({ where: { active: true }, orderBy: [{ warehouse: "asc" }, { code: "asc" }], select: { id: true, code: true, warehouse: true, shelfCode: true, level: true } });
  return rows.map((row) => ({ id: row.id, code: row.code, label: `${row.warehouse} · Kệ ${row.shelfCode} · Tầng ${row.level}` }));
}

/**
 * Nhận diện vị trí từ cách gọi của người dùng: mã đầy đủ ("KHO-01-KE-A-T02"), mã một phần, hoặc cách nói tự nhiên như
 * "kệ 2", "tầng 2", "kệ A tầng 3", "A2". Số được hiểu là tầng, chữ cái đơn là mã kệ. Chỉ chọn khi đúng một vị trí khớp, còn lại để người dùng chọn.
 */
async function findLocationByText(prisma: PrismaClient, text: string): Promise<{ id: string } | null> {
  if (!text) return null;
  const exact = await prisma.location.findMany({ where: { active: true, code: { equals: text, mode: "insensitive" } }, select: { id: true }, take: 2 });
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const partial = await prisma.location.findMany({ where: { active: true, code: { contains: text, mode: "insensitive" } }, select: { id: true }, take: 2 });
  if (partial.length === 1) return partial[0];
  const folded = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
  const level = /(\d+)/.exec(folded);
  if (!level) return null;
  // Bỏ các từ chỉ vị trí để còn lại mã kệ (nếu có): "ke a tang 3" -> "a".
  const shelf = folded.replace(/\b(ke|tang|vi tri|kho|tu)\b/g, " ").replace(/\d+/g, " ").trim().split(/\s+/).filter((token) => /^[a-z]$/.test(token))[0];
  const rows = await prisma.location.findMany({ where: { active: true, level: Number(level[1]), ...(shelf ? { shelfCode: { equals: shelf, mode: "insensitive" as const } } : {}) }, select: { id: true }, take: 2 });
  return rows.length === 1 ? rows[0] : null;
}

// ---- Kiểm tra hợp lệ (dùng cho hiển thị và chặn xác nhận) ----

type Validation<T> = { issues: string[]; lineIssues: Record<string, string[]>; input: T | null };

async function validateReceipt(prisma: PrismaClient, payload: ReceiptDraftPayload): Promise<Validation<InventoryReceiptInput>> {
  const issues: string[] = [];
  const lineIssues: Record<string, string[]> = {};
  const addLine = (key: string, message: string) => { (lineIssues[key] ??= []).push(message); };
  if (!payload.locationId) issues.push("Chọn vị trí nhập kho.");
  else if (!(await prisma.location.findFirst({ where: { id: payload.locationId, active: true }, select: { id: true } }))) issues.push("Vị trí nhập không tồn tại hoặc đã ngưng sử dụng.");
  if (payload.lines.length === 0) issues.push("Phiếu chưa có dòng hàng nào.");
  const medicines = await prisma.medicine.findMany({ where: { id: { in: payload.lines.flatMap((line) => (line.medicineId ? [line.medicineId] : [])) }, active: true }, select: { id: true } });
  const activeMedicines = new Set(medicines.map((medicine) => medicine.id));
  for (const line of payload.lines) {
    if (!line.medicineId) addLine(line.key, "Chưa chọn thuốc: chọn từ danh mục hoặc tạo nhanh thuốc mới.");
    else if (!activeMedicines.has(line.medicineId)) addLine(line.key, "Thuốc không còn hoạt động.");
    if (!line.expiryDate) addLine(line.key, "Thiếu hạn dùng.");
    if (line.purchasePrice === null) addLine(line.key, "Thiếu giá mua.");
    if (!Number.isInteger(line.quantity) || line.quantity < 1) addLine(line.key, "Số lượng phải từ 1 trở lên.");
  }
  if (issues.length > 0 || Object.keys(lineIssues).length > 0) return { issues, lineIssues, input: null };
  try {
    const input = parseInventoryReceiptInput({
      receiptDate: payload.receiptDate, locationId: payload.locationId, notes: payload.notes,
      lines: payload.lines.map((line) => ({ medicineId: line.medicineId as string, lotNumber: line.lotNumber, expiredDate: line.expiryDate, quantity: line.quantity, purchasePrice: line.purchasePrice })),
    });
    return { issues, lineIssues, input };
  } catch (error) {
    if (error instanceof InventoryReceiptInputError) return { issues: [error.message], lineIssues, input: null };
    throw error;
  }
}

async function validateDispatch(prisma: PrismaClient, payload: DispatchDraftPayload): Promise<Validation<InventoryDispatchInput>> {
  const issues: string[] = [];
  const lineIssues: Record<string, string[]> = {};
  const addLine = (key: string, message: string) => { (lineIssues[key] ??= []).push(message); };
  if (!payload.reason.trim()) issues.push("Nhập lý do xuất kho.");
  if (payload.dispatchType === "TRA_NHA_CUNG_CAP" && !payload.supplierName?.trim()) issues.push("Trả nhà cung cấp cần tên nhà cung cấp.");
  if (payload.lines.length === 0) issues.push("Phiếu chưa có dòng hàng nào.");
  for (const line of payload.lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1) addLine(line.key, "Số lượng phải từ 1 trở lên.");
    if (!line.medicineId) { addLine(line.key, "Chưa chọn thuốc từ danh sách còn tồn."); continue; }
    if (!line.lotId || !line.locationId) { addLine(line.key, "Chọn lô và vị trí cần xuất."); continue; }
    const stock = await prisma.stockByLocation.findFirst({
      where: { locationId: line.locationId, medicineId: line.medicineId, lotId: line.lotId, location: { active: true }, lot: { medicine: { active: true } } }, select: { qtyOnHand: true },
    });
    if (!stock) addLine(line.key, "Không còn tồn ở vị trí và lô này, hoặc thuốc/vị trí đã ngưng sử dụng.");
    else if (line.quantity > stock.qtyOnHand) addLine(line.key, `Chỉ còn ${stock.qtyOnHand} trong lô này.`);
  }
  if (issues.length > 0 || Object.keys(lineIssues).length > 0) return { issues, lineIssues, input: null };
  try {
    const input = parseInventoryDocumentInput("DISPATCH", {
      dispatchDate: payload.dispatchDate, dispatchType: payload.dispatchType, supplierName: payload.supplierName ?? undefined, reason: payload.reason,
      lines: payload.lines.map((line) => ({ locationId: line.locationId as string, medicineId: line.medicineId as string, lotId: line.lotId as string, quantity: line.quantity })),
    });
    return { issues, lineIssues, input };
  } catch (error) {
    if (error instanceof InventoryDocumentDomainError) return { issues: [error.message], lineIssues, input: null };
    throw error;
  }
}

// ---- Hiển thị ----

type DraftRow = Awaited<ReturnType<PrismaClient["assistantDraft"]["findUniqueOrThrow"]>>;

async function toView(prisma: PrismaClient, row: DraftRow): Promise<DraftView> {
  const base = { id: row.id, status: row.status, expiresAt: row.expiresAt.toISOString(), documentCode: row.documentCode, warnings: row.warnings as string[], locations: await listLocationOptions(prisma) };
  const editable = row.status === "PENDING_CONFIRMATION";
  if (row.type === "RECEIPT") {
    const stored = row.payload as unknown as ReceiptDraftPayload;
    const check = editable ? await validateReceipt(prisma, stored) : { issues: [], lineIssues: {} };
    // Mã vạch lấy lúc hiển thị từ danh mục (không lưu trong nháp để không lệch với nguồn).
    const catalog = await prisma.medicine.findMany({ where: editable ? { active: true } : { id: { in: stored.lines.flatMap((line) => (line.medicineId ? [line.medicineId] : [])) } }, orderBy: { name: "asc" }, select: { id: true, name: true, barcode: true } });
    const barcodeById = new Map(catalog.map((medicine) => [medicine.id, medicine.barcode]));
    const payload: ReceiptDraftPayload = { ...stored, lines: stored.lines.map((line) => ({ ...line, medicineCode: line.medicineId ? barcodeById.get(line.medicineId) ?? null : null })) };
    const medicines: DraftMedicineOption[] = editable ? catalog.map((medicine) => ({ id: medicine.id, name: medicine.name, barcode: medicine.barcode })) : [];
    return { kind: "RECEIPT", ...base, issues: check.issues, lineIssues: check.lineIssues, payload, medicines };
  }
  const stored = row.payload as unknown as DispatchDraftPayload;
  const check = editable ? await validateDispatch(prisma, stored) : { issues: [], lineIssues: {} };
  const stockRows = editable
    ? await prisma.stockByLocation.findMany({
      where: { qtyOnHand: { gt: 0 }, location: { active: true }, lot: { medicine: { active: true } } },
      include: { location: { select: { code: true } }, lot: { select: { lotNumber: true, medicine: { select: { name: true, barcode: true } } } } },
      orderBy: [{ lot: { medicine: { name: "asc" } } }, { lot: { expiredDate: "asc" } }, { location: { code: "asc" } }],
    })
    : [];
  const stock: DraftStockOption[] = stockRows.map((item) => ({ medicineId: item.medicineId, medicineName: item.lot.medicine.name, barcode: item.lot.medicine.barcode, locationId: item.locationId, locationCode: item.location.code, lotId: item.lotId, lotNumber: item.lot.lotNumber, qtyOnHand: item.qtyOnHand }));
  const barcodes = new Map(stock.map((item) => [item.medicineId, item.barcode]));
  const missing = stored.lines.flatMap((line) => (line.medicineId && !barcodes.has(line.medicineId) ? [line.medicineId] : []));
  if (missing.length > 0) for (const medicine of await prisma.medicine.findMany({ where: { id: { in: missing } }, select: { id: true, barcode: true } })) barcodes.set(medicine.id, medicine.barcode);
  const payload: DispatchDraftPayload = { ...stored, lines: stored.lines.map((line) => ({ ...line, medicineCode: line.medicineId ? barcodes.get(line.medicineId) ?? null : null })) };
  return { kind: "DISPATCH", ...base, issues: check.issues, lineIssues: check.lineIssues, payload, stock };
}

async function loadOwnedDraft(ctx: ToolContext, id: string): Promise<DraftRow> {
  if (!z.string().uuid().safeParse(id).success) throw new AssistantDomainError("NOT_FOUND", "Không tìm thấy phiếu nháp.");
  const row = await ctx.prisma.assistantDraft.findUnique({ where: { id } });
  // Người dùng chỉ thấy nháp của chính mình; người khác nhận cùng lỗi như nháp không tồn tại.
  if (!row || row.doctorId !== ctx.actor.doctorId) throw new AssistantDomainError("NOT_FOUND", "Không tìm thấy phiếu nháp.");
  if (row.status === "PENDING_CONFIRMATION" && row.expiresAt <= ctx.now) return ctx.prisma.assistantDraft.update({ where: { id }, data: { status: "EXPIRED" } });
  return row;
}

export async function getDraftView(ctx: ToolContext, id: string): Promise<DraftView> {
  return toView(ctx.prisma, await loadOwnedDraft(ctx, id));
}

// ---- Tạo nháp ----

export type ReceiptDraftInput = {
  uploadId?: string;
  locationCode?: string;
  receiptDate?: string;
  note?: string;
  lines?: { name: string; quantity: number; lotNumber?: string; expiryDate?: string; purchasePrice?: number }[];
};

/** Giá nhập mặc định theo Cái từ danh mục: giá mua / số Cái mỗi đơn vị bán; nếu danh mục chưa có giá mua thì dùng giá bán. */
function catalogPurchasePrice(medicine: { price: number; purchasePrice: number; conversionUnit: number }): number {
  return medicine.purchasePrice > 0 ? Math.round(medicine.purchasePrice / Math.max(medicine.conversionUnit, 1)) : medicine.price;
}

type MatchedLine = { medicineId: string | null; medicineName: string; rawName: string | null; needsReview: boolean; catalogPurchase: number | null };

export async function createReceiptDraft(ctx: ToolContext, input: ReceiptDraftInput): Promise<DraftView> {
  assertPermission(ctx.actor, "receipt.draft.create");
  const medicines = await ctx.prisma.medicine.findMany({ where: { active: true }, select: { id: true, name: true, price: true, purchasePrice: true, conversionUnit: true } });
  const purchaseById = new Map(medicines.map((medicine) => [medicine.id, catalogPurchasePrice(medicine)]));
  const warnings: string[] = [];
  const lines: ReceiptDraftLine[] = [];
  let sourceUploadId: string | undefined;
  let receiptDate = dateOnlyOrNull(input.receiptDate) ?? clinicToday(ctx.now);

  const push = (matched: MatchedLine, line: { quantity: number; lotNumber?: string; expiryDate?: string | null; purchasePrice?: number | null }) => {
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > MAX_QUANTITY_PER_LINE) { warnings.push(`Bỏ qua dòng "${cleanText(matched.medicineName, 80)}": số lượng không hợp lệ.`); return; }
    if (!matched.medicineId) warnings.push(`"${cleanText(matched.rawName, 80)}" chưa khớp thuốc nào trong danh mục: chọn thuốc có sẵn hoặc tạo nhanh thuốc mới ở dòng này.`);
    else if (matched.needsReview) warnings.push(`Kiểm tra lại: "${cleanText(matched.medicineName, 80)}" chỉ khớp ở mức gần đúng với tên trong chứng từ.`);
    lines.push({
      key: randomUUID(), medicineId: matched.medicineId, medicineName: matched.medicineName, rawName: matched.rawName, lotNumber: cleanText(line.lotNumber, 100), expiryDate: dateOnlyOrNull(line.expiryDate),
      quantity: line.quantity, purchasePrice: optionalInt(line.purchasePrice) ?? matched.catalogPurchase, needsReview: matched.needsReview,
    });
  };

  if (input.uploadId) {
    const upload = await loadOwnedUpload(ctx, input.uploadId);
    const proposal = upload.proposal as unknown as OcrProposal | null;
    if (!proposal) throw new AssistantDomainError("VALIDATION_ERROR", "Chưa đọc chứng từ này. Hãy đọc chứng từ trước khi tạo phiếu.");
    sourceUploadId = upload.id;
    receiptDate = dateOnlyOrNull(input.receiptDate) ?? clinicToday(ctx.now);
    for (const line of proposal.lines) {
      const name = cleanText(line.rawProductName, 80);
      if (!name) continue;
      if (!line.included) { warnings.push(`Bỏ qua dòng "${name}": ${line.skipReason ?? "không giao hàng"}.`); continue; }
      push(line.match
        ? { medicineId: line.match.medicineId, medicineName: line.match.name, rawName: line.match.confidence === "review" ? name : null, needsReview: line.match.confidence === "review", catalogPurchase: purchaseById.get(line.match.medicineId) ?? null }
        : { medicineId: null, medicineName: name, rawName: name, needsReview: false, catalogPurchase: null },
        { quantity: line.quantity, lotNumber: line.lotNumber, expiryDate: line.expiryDate, purchasePrice: line.purchasePrice });
      for (const warning of line.warnings) warnings.push(`"${name}": ${cleanText(typeof warning === "string" ? warning : (warning as { message?: string }).message ?? "", 160)}`);
    }
  } else {
    for (const line of input.lines ?? []) {
      const name = cleanText(line.name, 80);
      if (!name) continue;
      const match = matchMedicine(name, medicines);
      push(match
        ? { medicineId: match.medicineId, medicineName: match.name, rawName: match.confidence === "review" ? name : null, needsReview: match.confidence === "review", catalogPurchase: purchaseById.get(match.medicineId) ?? null }
        : { medicineId: null, medicineName: name, rawName: name, needsReview: false, catalogPurchase: null },
        { quantity: line.quantity, lotNumber: line.lotNumber, expiryDate: line.expiryDate, purchasePrice: line.purchasePrice });
    }
  }
  if (lines.length === 0) throw new AssistantDomainError("VALIDATION_ERROR", `Không có dòng hàng hợp lệ để tạo phiếu nhập.${warnings.length ? ` ${warnings.slice(0, 3).join(" ")}` : ""}`);
  if (lines.length > MAX_DRAFT_LINES) throw new AssistantDomainError("VALIDATION_ERROR", `Một phiếu tối đa ${MAX_DRAFT_LINES} dòng.`);

  const location = input.locationCode ? await findLocationByText(ctx.prisma, cleanText(input.locationCode, 100)) : null;
  if (input.locationCode && !location) warnings.push(`Không xác định được vị trí "${cleanText(input.locationCode, 60)}", hãy chọn vị trí nhập.`);
  const payload: ReceiptDraftPayload = { receiptDate, locationId: location?.id ?? null, notes: cleanText(input.note, 500) || null, lines };
  const row = await ctx.prisma.assistantDraft.create({
    data: { doctorId: ctx.actor.doctorId, type: "RECEIPT", payload: payload as unknown as Prisma.InputJsonValue, warnings, sourceUploadId, expiresAt: new Date(ctx.now.getTime() + ttlMs()) },
  });
  return toView(ctx.prisma, row);
}

export type DispatchDraftInput = {
  dispatchType: "HUY" | "TRA_NHA_CUNG_CAP";
  supplierName?: string;
  reason: string;
  lines: { name: string; quantity: number; lotNumber?: string; locationCode?: string }[];
};

export async function createDispatchDraft(ctx: ToolContext, input: DispatchDraftInput): Promise<DraftView> {
  assertPermission(ctx.actor, "issue.draft.create");
  const medicines = await ctx.prisma.medicine.findMany({ where: { active: true }, select: { id: true, name: true } });
  const warnings: string[] = [];
  const lines: DispatchDraftLine[] = [];
  for (const line of input.lines) {
    const name = cleanText(line.name, 80);
    if (!name) continue;
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > MAX_QUANTITY_PER_LINE) { warnings.push(`Bỏ qua "${name}": số lượng không hợp lệ.`); continue; }
    const match = matchMedicine(name, medicines);
    // Tên chưa khớp: giữ dòng để người dùng chọn thuốc còn tồn thay vì bỏ im lặng.
    if (!match) {
      warnings.push(`"${name}" chưa khớp thuốc nào trong danh mục: chọn thuốc còn tồn ở dòng này.`);
      lines.push({ key: randomUUID(), locationId: null, locationCode: null, medicineId: null, medicineName: name, rawName: name, lotId: null, lotNumber: null, quantity: line.quantity });
      continue;
    }
    if (match.confidence === "review") warnings.push(`Kiểm tra lại: "${match.name}" chỉ khớp ở mức gần đúng với "${name}".`);
    const lot = cleanText(line.lotNumber, 100);
    const locationCode = cleanText(line.locationCode, 100);
    const candidates = await ctx.prisma.stockByLocation.findMany({
      where: {
        medicineId: match.medicineId, qtyOnHand: { gt: 0 }, location: { active: true, ...(locationCode ? { code: { equals: locationCode, mode: "insensitive" as const } } : {}) },
        ...(lot ? { lot: { lotNumber: { equals: lot, mode: "insensitive" as const } } } : {}),
      },
      include: { lot: { select: { lotNumber: true } }, location: { select: { code: true } } }, take: 6,
    });
    const rawName = match.confidence === "review" ? name : null;
    // Không tự đoán lô/vị trí: chỉ chọn khi đúng một dòng tồn khớp, còn lại giữ dòng và để người dùng chọn lô.
    if (candidates.length !== 1) {
      warnings.push(candidates.length === 0
        ? `"${match.name}": không có tồn phù hợp${lot ? ` ở lô ${lot}` : ""}, chọn lô khác hoặc xóa dòng.`
        : `"${match.name}": có ${candidates.length >= 6 ? "nhiều" : candidates.length} lô/vị trí còn tồn, hãy chọn lô và vị trí cần xuất.`);
      lines.push({ key: randomUUID(), locationId: null, locationCode: null, medicineId: match.medicineId, medicineName: match.name, rawName, lotId: null, lotNumber: null, quantity: line.quantity });
      continue;
    }
    const stock = candidates[0];
    lines.push({ key: randomUUID(), locationId: stock.locationId, locationCode: stock.location.code, medicineId: match.medicineId, medicineName: match.name, rawName, lotId: stock.lotId, lotNumber: stock.lot.lotNumber, quantity: line.quantity });
  }
  if (lines.length === 0) throw new AssistantDomainError("VALIDATION_ERROR", `Không có dòng hàng hợp lệ để tạo phiếu xuất.${warnings.length ? ` ${warnings.slice(0, 3).join(" ")}` : ""}`);
  if (lines.length > MAX_DRAFT_LINES) throw new AssistantDomainError("VALIDATION_ERROR", `Một phiếu tối đa ${MAX_DRAFT_LINES} dòng.`);
  const payload: DispatchDraftPayload = { dispatchDate: clinicToday(ctx.now), dispatchType: input.dispatchType, supplierName: cleanText(input.supplierName) || null, reason: cleanText(input.reason, 500), lines };
  const row = await ctx.prisma.assistantDraft.create({
    data: { doctorId: ctx.actor.doctorId, type: "DISPATCH", payload: payload as unknown as Prisma.InputJsonValue, warnings, expiresAt: new Date(ctx.now.getTime() + ttlMs()) },
  });
  return toView(ctx.prisma, row);
}

// ---- Chỉnh sửa, hủy ----

const nullableInt = z.number().int().min(0).max(2_147_483_647).nullable();
export const DraftPatchSchema = z.object({
  header: z.object({
    locationId: z.string().uuid().nullable().optional(), receiptDate: z.string().refine(isDateOnly).optional(), notes: z.string().max(500).nullable().optional(),
    dispatchType: z.enum(["HUY", "TRA_NHA_CUNG_CAP"]).optional(), supplierName: z.string().max(200).nullable().optional(), reason: z.string().max(500).optional(),
  }).optional(),
  lines: z.array(z.object({
    key: z.string().min(1).max(64), quantity: z.number().int().min(1).max(MAX_QUANTITY_PER_LINE).optional(), lotNumber: z.string().max(100).optional(),
    // Chọn lại thuốc (nhập/xuất) và lô + vị trí (xuất): server kiểm tra lại trong danh mục và bảng tồn, không tin tên do client gửi.
    medicineId: z.string().uuid().optional(), lotId: z.string().uuid().optional(), locationId: z.string().uuid().optional(),
    expiryDate: z.string().refine(isDateOnly).nullable().optional(), purchasePrice: nullableInt.optional(),
  })).max(MAX_DRAFT_LINES).optional(),
  removeKeys: z.array(z.string().max(64)).max(MAX_DRAFT_LINES).optional(),
});
export type DraftPatch = z.infer<typeof DraftPatchSchema>;

type DispatchLineEdit = { quantity?: number; medicineId?: string; lotId?: string; locationId?: string };

/** Áp chỉnh sửa lên một dòng nháp xuất: đổi số lượng, đổi thuốc (tự chọn lô nếu chỉ còn đúng một dòng tồn) hoặc chọn lô + vị trí cụ thể. */
async function applyDispatchEdit(prisma: PrismaClient, line: DispatchDraftLine, edit: DispatchLineEdit): Promise<DispatchDraftLine> {
  let next: DispatchDraftLine = { ...line, quantity: edit.quantity ?? line.quantity };
  if (edit.medicineId && edit.medicineId !== line.medicineId) {
    const medicine = await prisma.medicine.findFirst({ where: { id: edit.medicineId, active: true }, select: { id: true, name: true } });
    if (!medicine) throw new AssistantDomainError("VALIDATION_ERROR", "Thuốc đã chọn không có trong danh mục hoặc đã ngưng sử dụng.");
    next = { ...next, medicineId: medicine.id, medicineName: medicine.name, locationId: null, locationCode: null, lotId: null, lotNumber: null };
    const rows = await prisma.stockByLocation.findMany({ where: { medicineId: medicine.id, qtyOnHand: { gt: 0 }, location: { active: true } }, include: { lot: { select: { lotNumber: true } }, location: { select: { code: true } } }, take: 2 });
    if (rows.length === 1) next = { ...next, locationId: rows[0].locationId, locationCode: rows[0].location.code, lotId: rows[0].lotId, lotNumber: rows[0].lot.lotNumber };
  }
  if (edit.lotId && edit.locationId) {
    if (!next.medicineId) throw new AssistantDomainError("VALIDATION_ERROR", "Chọn thuốc trước khi chọn lô.");
    const row = await prisma.stockByLocation.findFirst({
      where: { medicineId: next.medicineId, lotId: edit.lotId, locationId: edit.locationId, qtyOnHand: { gt: 0 }, location: { active: true }, lot: { medicine: { active: true } } },
      include: { lot: { select: { lotNumber: true } }, location: { select: { code: true } } },
    });
    if (!row) throw new AssistantDomainError("VALIDATION_ERROR", "Lô và vị trí đã chọn không còn tồn cho thuốc này.");
    next = { ...next, locationId: row.locationId, locationCode: row.location.code, lotId: row.lotId, lotNumber: row.lot.lotNumber };
  }
  return next;
}

/** Sửa số lượng, lô, hạn, giá và thông tin chung của nháp trước khi xác nhận; mọi giá trị được kiểm lại khi xác nhận. */
export async function updateDraft(ctx: ToolContext, id: string, rawPatch: unknown): Promise<DraftView> {
  const parsed = DraftPatchSchema.safeParse(rawPatch);
  if (!parsed.success) throw new AssistantDomainError("VALIDATION_ERROR", "Dữ liệu chỉnh sửa không hợp lệ.");
  const patch = parsed.data;
  const row = await loadOwnedDraft(ctx, id);
  if (row.status !== "PENDING_CONFIRMATION") throw new AssistantDomainError("VALIDATION_ERROR", "Phiếu nháp này không còn chỉnh sửa được.");
  const removed = new Set(patch.removeKeys ?? []);
  const edits = new Map((patch.lines ?? []).map((line) => [line.key, line]));
  let payload: ReceiptDraftPayload | DispatchDraftPayload;
  if (row.type === "RECEIPT") {
    const current = row.payload as unknown as ReceiptDraftPayload;
    const header = patch.header ?? {};
    // Chọn lại thuốc: phải là thuốc đang hoạt động trong danh mục; tên lấy từ danh mục, không tin client.
    const pickedIds = [...new Set((patch.lines ?? []).flatMap((line) => (line.medicineId ? [line.medicineId] : [])))];
    const picked = new Map((await ctx.prisma.medicine.findMany({ where: { id: { in: pickedIds }, active: true }, select: { id: true, name: true, price: true, purchasePrice: true, conversionUnit: true } })).map((medicine) => [medicine.id, medicine]));
    if (pickedIds.some((medicineId) => !picked.has(medicineId))) throw new AssistantDomainError("VALIDATION_ERROR", "Thuốc đã chọn không có trong danh mục hoặc đã ngưng sử dụng.");
    payload = {
      receiptDate: header.receiptDate ?? current.receiptDate,
      locationId: header.locationId !== undefined ? header.locationId : current.locationId,
      notes: header.notes !== undefined ? (header.notes?.trim() || null) : current.notes,
      lines: current.lines.filter((line) => !removed.has(line.key)).map((line) => {
        const edit = edits.get(line.key);
        if (!edit) return line;
        const chosen = edit.medicineId ? picked.get(edit.medicineId) : undefined;
        return {
          ...line, quantity: edit.quantity ?? line.quantity, lotNumber: edit.lotNumber !== undefined ? edit.lotNumber.trim() : line.lotNumber,
          expiryDate: edit.expiryDate !== undefined ? edit.expiryDate : line.expiryDate, purchasePrice: edit.purchasePrice !== undefined ? edit.purchasePrice : (chosen && line.purchasePrice === null ? catalogPurchasePrice(chosen) : line.purchasePrice),
          // Người dùng đã tự chọn thuốc thì dòng không còn ở trạng thái "cần kiểm tra"; tên người dùng gõ được giữ lại để đối chiếu.
          ...(chosen ? { medicineId: chosen.id, medicineName: chosen.name, needsReview: false } : {}),
        };
      }),
    };
  } else {
    const current = row.payload as unknown as DispatchDraftPayload;
    const header = patch.header ?? {};
    const lines: DispatchDraftLine[] = [];
    for (const line of current.lines) {
      if (removed.has(line.key)) continue;
      const edit = edits.get(line.key);
      lines.push(edit ? await applyDispatchEdit(ctx.prisma, line, edit) : line);
    }
    payload = {
      dispatchDate: current.dispatchDate, dispatchType: header.dispatchType ?? current.dispatchType,
      supplierName: header.supplierName !== undefined ? (header.supplierName?.trim() || null) : current.supplierName, reason: header.reason !== undefined ? header.reason.trim() : current.reason,
      lines,
    };
  }
  // Ghi có điều kiện: nếu lúc này nháp đã được xác nhận/hủy bởi request khác thì không ghi đè nội dung đã chốt.
  const written = await ctx.prisma.assistantDraft.updateMany({ where: { id, status: "PENDING_CONFIRMATION" }, data: { payload: payload as unknown as Prisma.InputJsonValue } });
  if (written.count === 0) throw new AssistantDomainError("VALIDATION_ERROR", "Phiếu nháp này không còn chỉnh sửa được.");
  return toView(ctx.prisma, await loadOwnedDraft(ctx, id));
}

export async function cancelDraft(ctx: ToolContext, id: string): Promise<DraftView> {
  const row = await loadOwnedDraft(ctx, id);
  if (row.status === "CONFIRMED") throw new AssistantDomainError("VALIDATION_ERROR", "Phiếu đã xác nhận, không hủy được ở đây.");
  let saved = row;
  if (row.status === "PENDING_CONFIRMATION") {
    const cancelled = await ctx.prisma.assistantDraft.updateMany({ where: { id, status: "PENDING_CONFIRMATION" }, data: { status: "CANCELLED" } });
    saved = await loadOwnedDraft(ctx, id);
    if (cancelled.count === 0 && saved.status === "CONFIRMED") throw new AssistantDomainError("VALIDATION_ERROR", "Phiếu đã xác nhận, không hủy được ở đây.");
  }
  await writeDraftAudit(ctx, "cancel", saved);
  return toView(ctx.prisma, saved);
}

// ---- Xác nhận: đường ghi duy nhất, chỉ do người dùng bấm nút ----

const sha256 = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export async function confirmDraft(ctx: ToolContext, id: string, idempotencyKey: string): Promise<{ draft: DraftView; replayed: boolean }> {
  assertPermission(ctx.actor, "draft.confirm");
  if (!idempotencyKey || idempotencyKey.length > 100) throw new AssistantDomainError("VALIDATION_ERROR", "Thiếu khóa chống trùng của lần xác nhận.");
  const row = await loadOwnedDraft(ctx, id);
  // Xác nhận cần đúng quyền của loại phiếu (nhập kho khác xuất kho), không chỉ cổng chung draft.confirm.
  assertPermission(ctx.actor, row.type === "RECEIPT" ? "receipt.draft.create" : "issue.draft.create");
  // Khóa của client được gắn với id nháp (và rút gọn bằng hash) để hai nháp khác nhau dùng chung một header không va chạm unique.
  const scopedKey = `${row.id}:${createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 40)}`;
  if (row.status === "CONFIRMED") {
    if (row.confirmIdempotencyKey === scopedKey) return { draft: await toView(ctx.prisma, row), replayed: true };
    throw new AssistantDomainError("VALIDATION_ERROR", `Phiếu này đã được xác nhận${row.documentCode ? ` (${row.documentCode})` : ""}.`);
  }
  if (row.status !== "PENDING_CONFIRMATION") throw new AssistantDomainError("VALIDATION_ERROR", row.status === "EXPIRED" ? "Phiếu nháp đã hết hạn, hãy nhờ trợ lý tạo lại." : "Phiếu nháp đã bị hủy.");

  // Kiểm lại toàn bộ dữ liệu và tồn kho ngay lúc xác nhận, không tin trạng thái đã hiển thị lúc tạo nháp.
  let documentId: string; let documentCode: string;
  if (row.type === "RECEIPT") {
    const check = await validateReceipt(ctx.prisma, row.payload as unknown as ReceiptDraftPayload);
    if (!check.input) throw new AssistantDomainError("VALIDATION_ERROR", `Phiếu còn lỗi cần sửa: ${[...check.issues, ...Object.values(check.lineIssues).flat()].slice(0, 3).join(" ")}`);
    // Khóa tạo phiếu gắn với id nháp. Nếu lần xác nhận trước đã tạo phiếu nháp rồi lỗi giữa chừng (vd thiếu tồn) và người dùng đã sửa nội dung,
    // dùng lại đúng phiếu nháp đó và cập nhật theo nội dung mới thay vì tạo lại (tạo lại với hash khác sẽ bị CONFLICT mãi).
    const repository = new PrismaInventoryReceiptRepository(ctx.prisma);
    const createKey = `assistant-draft:${row.id}`;
    const input = check.input as InventoryReceiptInput;
    const orphan = await ctx.prisma.inventoryReceipt.findUnique({ where: { createIdempotencyKey: createKey }, select: { id: true, receiptCode: true, status: true } });
    let receipt = orphan;
    if (!receipt) {
      const created = await withTransactionRetry(() => repository.createDraftReceipt(ctx.actor.doctorId, input, createKey, sha256([ctx.actor.doctorId, input])));
      receipt = { id: created.item.id, receiptCode: created.item.receiptCode, status: created.item.status };
    } else if (receipt.status === "DRAFT") {
      await repository.updateDraftReceipt(receipt.id, ctx.actor.doctorId, input);
    } else if (receipt.status !== "CONFIRMED") {
      throw new AssistantDomainError("VALIDATION_ERROR", `Phiếu nhập ${receipt.receiptCode} tạo từ nháp này không còn ở trạng thái nháp.`);
    }
    if (receipt.status !== "CONFIRMED") await finalizeInventoryReceipt(receipt.id, ctx.actor.doctorId, "CONFIRM", repository);
    documentId = receipt.id; documentCode = receipt.receiptCode;
  } else {
    // Cùng chính sách với các endpoint phiếu kho: chưa ghi kho ở production khi AppSheet còn là nguồn dữ liệu chính.
    if (process.env.NODE_ENV === "production") throw new AssistantDomainError("INTERNAL_ERROR", "Nghiệp vụ phiếu kho chưa được phép ghi ở production.");
    const check = await validateDispatch(ctx.prisma, row.payload as unknown as DispatchDraftPayload);
    if (!check.input) throw new AssistantDomainError("VALIDATION_ERROR", `Phiếu còn lỗi cần sửa: ${[...check.issues, ...Object.values(check.lineIssues).flat()].slice(0, 3).join(" ")}`);
    const documents = new PrismaInventoryDocumentRepository(ctx.prisma);
    const createKey = `assistant-draft:${row.id}`;
    const orphan = await ctx.prisma.inventoryDispatchDocument.findUnique({ where: { createIdempotencyKey: createKey }, select: { id: true, dispatchCode: true, status: true } });
    let dispatch = orphan;
    if (!dispatch) {
      const created = await documents.create("DISPATCH", check.input, ctx.actor.doctorId, createKey);
      const item = created.item as { id: string; dispatchCode: string };
      dispatch = { id: item.id, dispatchCode: item.dispatchCode, status: "DRAFT" };
    } else if (dispatch.status === "DRAFT") {
      await documents.update("DISPATCH", dispatch.id, check.input, ctx.actor.doctorId);
    } else if (dispatch.status !== "CONFIRMED") {
      throw new AssistantDomainError("VALIDATION_ERROR", `Phiếu xuất ${dispatch.dispatchCode} tạo từ nháp này không còn ở trạng thái nháp.`);
    }
    await documents.confirm("DISPATCH", dispatch.id, ctx.actor.doctorId, `assistant-confirm:${row.id}`);
    documentId = dispatch.id; documentCode = dispatch.dispatchCode;
  }
  // Phiếu kho đã ghi xong nên trạng thái nháp luôn phải phản ánh điều đó, kể cả khi một request hủy/sửa chen vào giữa: chỉ bỏ qua nếu đã CONFIRMED.
  // Nội dung đã đăng được ghi lại vào payload để nháp khớp với phiếu thật (một PATCH chen vào sẽ không làm lệch).
  const finalized = await ctx.prisma.assistantDraft.updateMany({
    where: { id: row.id, status: { not: "CONFIRMED" } },
    data: { status: "CONFIRMED", confirmedAt: ctx.now, documentId, documentCode, confirmIdempotencyKey: scopedKey, payload: row.payload as Prisma.InputJsonValue },
  });
  const saved = await loadOwnedDraft(ctx, row.id);
  if (finalized.count === 0) {
    if (saved.confirmIdempotencyKey === scopedKey) return { draft: await toView(ctx.prisma, saved), replayed: true };
    throw new AssistantDomainError("VALIDATION_ERROR", `Phiếu này đã được xác nhận${saved.documentCode ? ` (${saved.documentCode})` : ""}.`);
  }
  await writeDraftAudit(ctx, "confirm", saved);
  return { draft: await toView(ctx.prisma, saved), replayed: false };
}

async function writeDraftAudit(ctx: ToolContext, action: "confirm" | "cancel", row: DraftRow) {
  try {
    await ctx.prisma.auditEvent.create({ data: { actorId: ctx.actor.doctorId, action: `assistant.draft.${action}`, objectType: "assistant_draft", objectId: row.id, metadata: { type: row.type, status: row.status, documentCode: row.documentCode } } });
  } catch (error) {
    console.error("assistant_audit_write_failed", { action, errorName: error instanceof Error ? error.name : "UnknownError" });
  }
}

// ---- Upload ----

export async function loadOwnedUpload(ctx: ToolContext, id: string) {
  const upload = z.string().uuid().safeParse(id).success ? await ctx.prisma.assistantUpload.findUnique({ where: { id } }) : null;
  if (!upload || upload.doctorId !== ctx.actor.doctorId || upload.expiresAt <= ctx.now) throw new AssistantDomainError("NOT_FOUND", "Không tìm thấy tệp đã tải lên, hoặc tệp đã hết hạn.");
  return upload;
}
