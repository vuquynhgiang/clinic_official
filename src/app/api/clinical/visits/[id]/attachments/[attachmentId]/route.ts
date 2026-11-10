import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getFileStorage } from "@/server/storage";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

async function getHandler(request: Request, context: { params: Promise<{ id: string; attachmentId: string }> }) {
  try {
    if (!(await getCurrentDoctor())) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id, attachmentId } = await context.params;
    const item = await getPrismaClient().visitAttachment.findFirst({ where: { id: attachmentId, visitId: id } });
    if (!item) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy tệp đính kèm." } }, { status: 404 });
    const wantsThumbnail = new URL(request.url).searchParams.get("size") === "thumb";
    const key = wantsThumbnail && item.thumbnailKey ? item.thumbnailKey : item.storageKey;
    const contentType = wantsThumbnail && item.thumbnailKey ? "image/jpeg" : item.contentType;
    const body = await getFileStorage().get(key);
    if (!body) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy tệp đính kèm." } }, { status: 404 });
    return new Response(new Uint8Array(body), { headers: { "content-type": contentType, "content-disposition": `inline; filename="${encodeURIComponent(item.fileName)}"`, "cache-control": "private, max-age=3600" } });
  } catch (error) {
    return internalErrorResponse("visit_attachment_get_unhandled_error", error, "Không thể tải tệp đính kèm.");
  }
}

async function deleteHandler(_request: Request, context: { params: Promise<{ id: string; attachmentId: string }> }) {
  try {
    if (!(await getCurrentDoctor())) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id, attachmentId } = await context.params;
    const prisma = getPrismaClient();
    const item = await prisma.visitAttachment.findFirst({ where: { id: attachmentId, visitId: id } });
    if (!item) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy tệp đính kèm." } }, { status: 404 });
    await prisma.visitAttachment.delete({ where: { id: attachmentId } });
    const storage = getFileStorage();
    await storage.delete(item.storageKey);
    if (item.thumbnailKey) await storage.delete(item.thumbnailKey);
    return Response.json({ ok: true });
  } catch (error) {
    return internalErrorResponse("visit_attachment_delete_unhandled_error", error, "Không thể xóa tệp đính kèm.");
  }
}

export const GET = guardRoute("visit.view", getHandler);
export const DELETE = guardRoute("visit.write", deleteHandler);
