import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getFileStorage } from "@/server/storage";
import { generateThumbnail, thumbnailStorageKey } from "@/server/storage/thumbnail";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";
const MAX_SIZE = 10 * 1024 * 1024;
const MAX_COUNT = 10;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

function attachmentUrls(visitId: string, item: { id: string; thumbnailKey: string | null }) {
  const url = `/api/clinical/visits/${visitId}/attachments/${item.id}`;
  return { url, thumbnailUrl: item.thumbnailKey ? `${url}?size=thumb` : url };
}

async function getHandler(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    if (!(await getCurrentDoctor())) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id } = await context.params;
    const items = await getPrismaClient().visitAttachment.findMany({ where: { visitId: id }, orderBy: { createdAt: "asc" }, select: { id: true, fileName: true, contentType: true, size: true, createdAt: true, thumbnailKey: true } });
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
    const visit = await prisma.visit.findUnique({ where: { id }, select: { id: true } });
    if (!visit) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy lượt khám." } }, { status: 404 });
    const count = await prisma.visitAttachment.count({ where: { visitId: id } });
    if (count >= MAX_COUNT) return Response.json({ error: { code: "VALIDATION_ERROR", message: `Mỗi lượt khám chỉ được tối đa ${MAX_COUNT} tệp đính kèm.` } }, { status: 400 });
    const file = (await request.formData()).get("file");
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
    const item = await prisma.visitAttachment.create({ data: { visitId: id, storageKey, thumbnailKey, fileName: file.name.slice(0, 255), contentType: file.type, size: file.size, uploadedBy: doctor.id } });
    return Response.json({ item: { id: item.id, fileName: item.fileName, contentType: item.contentType, size: item.size, createdAt: item.createdAt.toISOString(), ...attachmentUrls(id, item) } }, { status: 201 });
  } catch (error) {
    return internalErrorResponse("visit_attachments_create_unhandled_error", error, "Không thể tải tệp đính kèm lên.");
  }
}

export const GET = guardRoute("visit.view", getHandler);
export const POST = guardRoute("visit.write", postHandler);
