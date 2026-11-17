import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getFileStorage } from "@/server/storage";
import { generateThumbnail, thumbnailStorageKey } from "@/server/storage/thumbnail";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { canNow, forbiddenResponse, guardRoute } from "@/server/authz/guards";
import { visitAccessFor } from "@/server/authz/visit-access";

export const runtime = "nodejs";
const MAX_SIZE = 10 * 1024 * 1024;
const MAX_COUNT = 30;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

function attachmentUrls(visitId: string, item: { id: string; thumbnailKey: string | null }) {
  const url = `/api/clinical/visits/${visitId}/attachments/${item.id}`;
  return { url, thumbnailUrl: item.thumbnailKey ? `${url}?size=thumb` : url };
}

async function getHandler(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id } = await context.params;
    // Tệp chung của phiếu thuộc nhóm Khám & kết luận; tệp kết quả gắn với chỉ định thuộc nhóm Cận lâm sàng.
    const access = await visitAccessFor(doctor, "GET /api/clinical/visits/:id/attachments");
    const items = await getPrismaClient().visitAttachment.findMany({ where: { visitId: id, ...(access.clinical && access.paraclinical ? {} : access.clinical ? { orderId: null } : access.paraclinical ? { orderId: { not: null } } : { id: "00000000-0000-0000-0000-000000000000" }) }, orderBy: { createdAt: "asc" }, select: { id: true, orderId: true, fileName: true, contentType: true, size: true, createdAt: true, thumbnailKey: true, printSelected: true } });
    return Response.json({ items: items.map((item) => ({ ...item, createdAt: item.createdAt.toISOString(), ...attachmentUrls(id, item) })) });
  } catch (error) {
    return internalErrorResponse("visit_attachments_list_unhandled_error", error, "Không thể tải danh sách tệp đính kèm.");
  }
}

async function postHandler(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id } = await context.params;
    const prisma = getPrismaClient();
    const visit = await prisma.visit.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!visit) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy lượt khám." } }, { status: 404 });
    const form = await request.formData();
    // Tệp kết quả cận lâm sàng gắn với một chỉ định: người thực hiện (không có quyền ghi phiếu) chỉ được tải tệp kiểu này, và chỉ khi phiếu còn nháp.
    const rawOrderId = form.get("orderId");
    let orderId: string | null = null;
    if (typeof rawOrderId === "string" && rawOrderId) {
      if (!await canNow(doctor, "paraclinical.perform")) return forbiddenResponse("DENIED_ROLE");
      const order = /^[0-9a-f-]{36}$/i.test(rawOrderId) ? await prisma.paraclinicalOrder.findFirst({ where: { id: rawOrderId, visitId: id }, select: { id: true, status: true } }) : null;
      if (!order) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy chỉ định cận lâm sàng." } }, { status: 404 });
      if (order.status === "CANCELLED" || visit.status !== "DRAFT") return Response.json({ error: { code: "CONFLICT", message: "Chỉ gắn tệp vào chỉ định chưa hủy của lượt khám nháp." } }, { status: 409 });
      orderId = order.id;
    } else if (!await canNow(doctor, "visit.write")) return forbiddenResponse("DENIED_ROLE");
    const count = await prisma.visitAttachment.count({ where: { visitId: id } });
    if (count >= MAX_COUNT) return Response.json({ error: { code: "VALIDATION_ERROR", message: `Mỗi lượt khám chỉ được tối đa ${MAX_COUNT} tệp đính kèm.` } }, { status: 400 });
    const file = form.get("file");
    if (!(file instanceof File) || !ALLOWED_TYPES.has(file.type)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Chỉ hỗ trợ ảnh JPG, PNG, WebP hoặc PDF." } }, { status: 400 });
    if (file.size > MAX_SIZE) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Tệp tối đa 10 MB." } }, { status: 400 });
    const ext = file.type === "image/jpeg" ? "jpg" : file.type === "application/pdf" ? "pdf" : file.type.split("/")[1];
    const storageKey = `visits/${id}/attachment-${Date.now()}-${crypto.randomUUID()}.${ext}`;
    const storage = getFileStorage();
    const body = Buffer.from(await file.arrayBuffer());
    await storage.put({ key: storageKey, body, contentType: file.type });
    const thumbnail = await generateThumbnail(body, file.type);
    const thumbnailKey = thumbnail ? thumbnailStorageKey(storageKey) : null;
    if (thumbnail && thumbnailKey) await storage.put({ key: thumbnailKey, body: thumbnail.body, contentType: thumbnail.contentType });
    const item = await prisma.visitAttachment.create({ data: { visitId: id, orderId, storageKey, thumbnailKey, fileName: file.name.slice(0, 255), contentType: file.type, size: file.size, uploadedBy: doctor.id } });
    return Response.json({ item: { id: item.id, orderId: item.orderId, fileName: item.fileName, contentType: item.contentType, size: item.size, printSelected: item.printSelected, createdAt: item.createdAt.toISOString(), ...attachmentUrls(id, item) } }, { status: 201 });
  } catch (error) {
    return internalErrorResponse("visit_attachments_create_unhandled_error", error, "Không thể tải tệp đính kèm lên.");
  }
}

export const GET = guardRoute("visit.view", getHandler);
export const POST = guardRoute(["visit.write", "paraclinical.perform"], postHandler, { any: true });
