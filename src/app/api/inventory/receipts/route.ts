import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { createHash, randomUUID } from "node:crypto";
import { InventoryReceiptInputError, parseDateOnly, parseInventoryReceiptInput, type InventoryReceiptInput } from "@/server/inventory/application/inventory-receipt-input";
import { withTransactionRetry } from "@/server/inventory/application/post-ledger-entry";
import { previewDocumentCode } from "@/server/inventory/adapters/document-code-sequence";
import { PrismaInventoryReceiptRepository } from "@/server/inventory/adapters/prisma-inventory-receipt-repository";
import { InventoryReceiptDomainError } from "@/server/inventory/domain/inventory-receipt-command";
import { clinicTodayDate } from "@/shared/clinic-date";

export const runtime = "nodejs";

function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

function receiptRequestHash(actorId: string, input: InventoryReceiptInput) {
  return createHash("sha256").update(JSON.stringify([actorId, input])).digest("hex");
}

export async function GET(request: Request) {
  if (!(await getCurrentDoctor())) return errorResponse("UNAUTHORIZED", "Phiên đăng nhập đã hết hạn.", 401);
  const date = parseDateOnly(new URL(request.url).searchParams.get("date") ?? undefined) ?? clinicTodayDate();
  const db = getPrismaClient();
  const [items, nextCode] = await Promise.all([
    db.inventoryReceipt.findMany({ include: { location: true, lines: { include: { medicine: { select: { name: true, unitBase: true } } } } }, orderBy: { createdAt: "desc" } }),
    previewDocumentCode(db, "RECEIPT", date),
  ]);
  return Response.json({ items, nextReceiptCode: nextCode });
}

export async function POST(request: Request) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return errorResponse("UNAUTHORIZED", "Phiên đăng nhập đã hết hạn.", 401);
  let body: unknown;
  try { body = await request.json(); } catch { return errorResponse("VALIDATION_ERROR", "Dữ liệu phiếu nhập không hợp lệ.", 400); }
  let input;
  try { input = parseInventoryReceiptInput(body); } catch (error) { return error instanceof InventoryReceiptInputError ? errorResponse("VALIDATION_ERROR", error.message, 400) : errorResponse("VALIDATION_ERROR", "Dữ liệu phiếu nhập không hợp lệ.", 400); }
  const db = getPrismaClient();
  const [location, medicines] = await Promise.all([
    db.location.findFirst({ where: { id: input.locationId, active: true }, select: { id: true } }),
    db.medicine.findMany({ where: { id: { in: input.lines.map((line) => line.medicineId) }, active: true }, select: { id: true } }),
  ]);
  if (!location) return errorResponse("INVALID_LOCATION", "Vị trí không tồn tại hoặc đã ngưng sử dụng.", 400);
  if (new Set(medicines.map((medicine) => medicine.id)).size !== new Set(input.lines.map((line) => line.medicineId)).size) return errorResponse("INVALID_MEDICINE", "Detail chỉ được chọn thuốc đang sử dụng.", 400);
  const createIdempotencyKey = request.headers.get("Idempotency-Key")?.trim() || randomUUID();
  if (createIdempotencyKey.length > 100) return errorResponse("VALIDATION_ERROR", "Idempotency key tạo phiếu quá dài.", 400);
  const createRequestHash = receiptRequestHash(doctor.id, input);
  try {
    const repository = new PrismaInventoryReceiptRepository(db);
    const result = await withTransactionRetry(() => repository.createDraftReceipt(doctor.id, input, createIdempotencyKey, createRequestHash));
    return Response.json({ item: result.item }, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof InventoryReceiptDomainError) return errorResponse("IDEMPOTENCY_CONFLICT", error.message, 409);
    console.error("inventory_receipt_create_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return errorResponse("INTERNAL_ERROR", "Không thể tạo phiếu nhập kho.", 500);
  }
}
