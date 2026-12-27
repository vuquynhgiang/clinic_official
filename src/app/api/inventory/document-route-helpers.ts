import { InventoryDomainError } from "@/server/inventory/domain/ledger-command";
import { parseStatusParam } from "@/shared/query-list";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaInventoryDocumentRepository } from "@/server/inventory/adapters/prisma-inventory-document-repository";
import { InventoryDocumentDomainError, parseInventoryDocumentInput, VoidReasonSchema, type DocumentKind } from "@/server/inventory/domain/inventory-document-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

function errorResponse(error: unknown, fallback: string) {
  if (error instanceof InventoryDocumentDomainError || error instanceof InventoryDomainError) return domainErrorResponse(error);
  return internalErrorResponse("inventory_document_unhandled_error", error, fallback);
}

function productionWriteBlocked() { return process.env.NODE_ENV === "production" ? Response.json({ error: { code: "INTERNAL_ERROR", message: "Nghiệp vụ phiếu kho chưa được phép ghi ở production." } }, { status: 500 }) : null; }
function validId(id: string) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id); }
function parsePage(value: string | null, fallback: number, maximum: number) {
  if (value === null || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= maximum ? parsed : null;
}
function parseCodeDate(value: string | null) {
  if (!value) return clinicTodayDate();
  return isDateOnly(value) ? dateOnlyToDate(value) : null;
}

export async function listDocuments(kind: DocumentKind, request: Request) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const page = parsePage(params.get("page"), 1, 1_000_000);
  const pageSize = parsePage(params.get("pageSize"), 20, 100);
  if (page === null || pageSize === null) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Tham số phân trang không hợp lệ." } }, { status: 400 });
  const search = (params.get("search") ?? "").trim();
  if (search.length > 200) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Từ khóa tìm kiếm quá dài." } }, { status: 400 });
  const statuses = parseStatusParam(params.get("status"), ["DRAFT", "CONFIRMED", "CLOSED", "CANCELLED"]);
  if (!statuses) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Trạng thái lọc không hợp lệ." } }, { status: 400 });
  const codeDate = parseCodeDate(params.get("date"));
  if (!codeDate) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Ngày lấy mã phiếu không hợp lệ." } }, { status: 400 });
  try { return Response.json(await new PrismaInventoryDocumentRepository(getPrismaClient()).list(kind, page, pageSize, search, codeDate, statuses)); }
  catch (error) { return errorResponse(error, "Không thể tải danh sách phiếu kho."); }
}

export async function createDocument(kind: DocumentKind, request: Request) {
  const blocked = productionWriteBlocked();
  if (blocked) return blocked;
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    let body: unknown;
    try { body = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
    const input = kind === "COUNT" ? parseInventoryDocumentInput("COUNT", body) : kind === "TRANSFER" ? parseInventoryDocumentInput("TRANSFER", body) : parseInventoryDocumentInput("DISPATCH", body);
    const createIdempotencyKey = request.headers.get("Idempotency-Key")?.trim() || randomUUID();
    if (createIdempotencyKey.length > 100) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Idempotency key tạo phiếu quá dài." } }, { status: 400 });
    const result = await new PrismaInventoryDocumentRepository(getPrismaClient()).create(kind, input, doctor.id, createIdempotencyKey);
    return Response.json({ item: result.item }, { status: result.replayed ? 200 : 201 });
  } catch (error) { return errorResponse(error, "Không thể tạo phiếu kho."); }
}

export async function updateDocument(kind: DocumentKind, id: string, request: Request) {
  const blocked = productionWriteBlocked();
  if (blocked) return blocked;
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  if (!validId(id)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Mã phiếu không hợp lệ." } }, { status: 400 });
  try {
    let body: unknown;
    try { body = await request.json(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
    const input = kind === "COUNT" ? parseInventoryDocumentInput("COUNT", body) : kind === "TRANSFER" ? parseInventoryDocumentInput("TRANSFER", body) : parseInventoryDocumentInput("DISPATCH", body);
    const item = await new PrismaInventoryDocumentRepository(getPrismaClient()).update(kind, id, input, doctor.id);
    return Response.json({ item });
  } catch (error) { return errorResponse(error, "Không thể sửa phiếu kho."); }
}

export async function cancelDocument(kind: DocumentKind, id: string) {
  const blocked = productionWriteBlocked();
  if (blocked) return blocked;
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  if (!validId(id)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Mã phiếu không hợp lệ." } }, { status: 400 });
  try {
    const item = await new PrismaInventoryDocumentRepository(getPrismaClient()).cancel(kind, id, doctor.id);
    return Response.json({ item });
  } catch (error) { return errorResponse(error, "Không thể hủy phiếu kho."); }
}

/** Hủy phiếu chuyển kho/xuất kho đã xác nhận bằng bút toán đảo (D59). Lý do bắt buộc. */
export async function voidDocument(kind: DocumentKind, id: string, request: Request) {
  const blocked = productionWriteBlocked();
  if (blocked) return blocked;
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  if (!validId(id)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Mã phiếu không hợp lệ." } }, { status: 400 });
  const parsed = VoidReasonSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Nhập lý do hủy." } }, { status: 400 });
  try {
    const result = await new PrismaInventoryDocumentRepository(getPrismaClient()).voidConfirmed(kind, id, doctor.id, parsed.data.reason);
    return Response.json({ item: result.document, replayed: result.replayed });
  } catch (error) { return errorResponse(error, "Không thể hủy phiếu kho."); }
}

export async function confirmDocument(kind: DocumentKind, id: string, request: Request) {
  const blocked = productionWriteBlocked();
  if (blocked) return blocked;
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  if (!validId(id)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Mã phiếu không hợp lệ." } }, { status: 400 });
  try {
    const parsedBody = await request.json().catch(() => null);
    const body = parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody) ? parsedBody as { idempotencyKey?: unknown } : {};
    const idempotencyKey = typeof body.idempotencyKey === "string" && body.idempotencyKey.trim() ? body.idempotencyKey.trim() : request.headers.get("Idempotency-Key")?.trim();
    if (!idempotencyKey || idempotencyKey.length > 100) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Thiếu idempotency key của lần xác nhận." } }, { status: 400 });
    const result = await new PrismaInventoryDocumentRepository(getPrismaClient()).confirm(kind, id, doctor.id, idempotencyKey);
    return Response.json(result, { status: result.replayed ? 200 : 201 });
  } catch (error) { return errorResponse(error, "Không thể xác nhận phiếu kho."); }
}
import { randomUUID } from "node:crypto";
import { clinicTodayDate, dateOnlyToDate, isDateOnly } from "@/shared/clinic-date";
