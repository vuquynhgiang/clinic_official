import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaInventoryDocumentRepository } from "@/server/inventory/adapters/prisma-inventory-document-repository";
import { InventoryDocumentDomainError, parseInventoryDocumentInput, type DocumentKind } from "@/server/inventory/domain/inventory-document-command";

function statusFor(error: InventoryDocumentDomainError) {
  if (error.code === "NOT_FOUND") return 404;
  if (error.code === "CONFLICT" || error.code === "STALE_STOCK" || error.code === "INSUFFICIENT_STOCK" || error.code === "IDEMPOTENCY_CONFLICT") return 409;
  return 400;
}

function errorResponse(error: unknown, fallback: string) {
  if (error instanceof InventoryDocumentDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: statusFor(error) });
  console.error("inventory_document_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
  return Response.json({ error: { code: "INTERNAL_ERROR", message: fallback } }, { status: 500 });
}

function productionWriteBlocked() { return process.env.NODE_ENV === "production" ? Response.json({ error: { code: "INTERNAL_ERROR", message: "Nghiệp vụ phiếu kho chưa được phép ghi ở production." } }, { status: 500 }) : null; }
function validId(id: string) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id); }
function parsePage(value: string | null, fallback: number, maximum: number) {
  if (value === null || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= maximum ? parsed : null;
}
function parseCodeDate(value: string | null) {
  if (!value) { const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date()); return new Date(`${today}T00:00:00.000Z`); }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return date.toISOString().slice(0, 10) === value ? date : null;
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
  const codeDate = parseCodeDate(params.get("date"));
  if (!codeDate) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Ngày lấy mã phiếu không hợp lệ." } }, { status: 400 });
  try { return Response.json(await new PrismaInventoryDocumentRepository(getPrismaClient()).list(kind, page, pageSize, search, codeDate)); }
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
