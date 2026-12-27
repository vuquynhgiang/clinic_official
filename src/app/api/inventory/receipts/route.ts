import { loadReceiptTrace, receiptLinesInclude } from "@/server/inventory/adapters/prisma-inventory-receipt-repository";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { createHash, randomUUID } from "node:crypto";
import { InventoryReceiptInputError, parseDateOnly, parseInventoryReceiptInput, type InventoryReceiptInput } from "@/server/inventory/application/inventory-receipt-input";
import { withTransactionRetry } from "@/server/inventory/application/post-ledger-entry";
import { previewDocumentCode } from "@/server/shared/document-code-sequence";
import { PrismaInventoryReceiptRepository } from "@/server/inventory/adapters/prisma-inventory-receipt-repository";
import { InventoryReceiptDomainError } from "@/server/inventory/domain/inventory-receipt-command";
import { clinicTodayDate } from "@/shared/clinic-date";
import { parseStatusParam } from "@/shared/query-list";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

function receiptRequestHash(actorId: string, input: InventoryReceiptInput) {
  return createHash("sha256").update(JSON.stringify([actorId, input])).digest("hex");
}

function parsePage(value: string | null, fallback: number, maximum: number) {
  if (value === null || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= maximum ? parsed : null;
}

async function getHandler(request: Request) {
  try {
    if (!(await getCurrentDoctor())) return errorResponse("UNAUTHORIZED", "Phiên đăng nhập đã hết hạn.", 401);
    const params = new URL(request.url).searchParams;
    const date = parseDateOnly(params.get("date") ?? undefined) ?? clinicTodayDate();
    const page = parsePage(params.get("page"), 1, 1_000_000);
    const pageSize = parsePage(params.get("pageSize"), 10, 100);
    if (page === null || pageSize === null) return errorResponse("VALIDATION_ERROR", "Tham số phân trang không hợp lệ.", 400);
    const search = (params.get("search") ?? "").trim();
    if (search.length > 200) return errorResponse("VALIDATION_ERROR", "Từ khóa tìm kiếm quá dài.", 400);
    const statuses = parseStatusParam(params.get("status"), ["DRAFT", "CONFIRMED", "CLOSED", "CANCELLED"]);
    if (!statuses) return errorResponse("VALIDATION_ERROR", "Trạng thái lọc không hợp lệ.", 400);
    const db = getPrismaClient();
    const textWhere = search ? { OR: [
      { receiptCode: { contains: search, mode: "insensitive" as const } },
      { notes: { contains: search, mode: "insensitive" as const } },
      { supplier: { name: { contains: search, mode: "insensitive" as const } } },
      { lines: { some: { allocations: { some: { location: { code: { contains: search, mode: "insensitive" as const } } } } } } },
      { lines: { some: { medicine: { name: { contains: search, mode: "insensitive" as const } } } } },
    ] } : undefined;
    // Sắp xếp theo cột (danh sách trắng); mặc định mới tạo trước.
    const sortField = ["receiptCode", "receiptDate", "status", "createdAt", "updatedAt"].includes(params.get("sort") ?? "") ? (params.get("sort") as string) : "createdAt";
    const orderBy = [{ [sortField]: params.get("dir") === "asc" ? "asc" : "desc" }] as Array<Record<string, "asc" | "desc">>;
    const where = { ...(textWhere ?? {}), ...(statuses.length > 0 ? { status: { in: statuses } } : {}) };
    const [items, total, nextCode] = await Promise.all([
      db.inventoryReceipt.findMany({ where, include: { supplier: { select: { id: true, name: true } }, lines: receiptLinesInclude, attachments: { select: { id: true, fileName: true }, orderBy: { createdAt: "asc" } } }, orderBy: [...orderBy, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
      db.inventoryReceipt.count({ where }),
      previewDocumentCode(db, "RECEIPT", date),
    ]);
    const traces = await loadReceiptTrace(db, items.map((item) => item.id));
    return Response.json({ items: items.map((item) => ({ ...item, trace: traces.get(item.id) ?? { createdBy: null, createdAt: null, updatedBy: null, updatedAt: null } })), page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)), nextReceiptCode: nextCode });
  } catch (error) {
    return internalErrorResponse("inventory_receipt_list_unhandled_error", error, "Không thể tải danh sách phiếu nhập kho.");
  }
}

async function postHandler(request: Request) {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return errorResponse("UNAUTHORIZED", "Phiên đăng nhập đã hết hạn.", 401);
    let body: unknown;
    try { body = await request.json(); } catch { return errorResponse("VALIDATION_ERROR", "Dữ liệu phiếu nhập không hợp lệ.", 400); }
    let input;
    try { input = parseInventoryReceiptInput(body); } catch (error) { return error instanceof InventoryReceiptInputError ? errorResponse("VALIDATION_ERROR", error.message, 400) : errorResponse("VALIDATION_ERROR", "Dữ liệu phiếu nhập không hợp lệ.", 400); }
    const db = getPrismaClient();
    const locationIds = [...new Set(input.lines.flatMap((line) => line.allocations.map((item) => item.locationId)))];
    const [activeLocations, medicines] = await Promise.all([
      locationIds.length > 0 ? db.location.count({ where: { id: { in: locationIds }, active: true } }) : Promise.resolve(0),
      db.medicine.findMany({ where: { id: { in: input.lines.map((line) => line.medicineId) }, active: true }, select: { id: true } }),
    ]);
    if (activeLocations !== locationIds.length) return errorResponse("INVALID_LOCATION", "Vị trí không tồn tại hoặc đã ngưng sử dụng.", 400);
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
      return internalErrorResponse("inventory_receipt_create_unhandled_error", error, "Không thể tạo phiếu nhập kho.");
    }
  } catch (error) {
    return internalErrorResponse("inventory_receipt_create_unhandled_error", error, "Không thể tạo phiếu nhập kho.");
  }
}

export const GET = guardRoute("stock.view", getHandler, { redactCost: true });
export const POST = guardRoute("stock.receive", postHandler, { redactCost: true });
