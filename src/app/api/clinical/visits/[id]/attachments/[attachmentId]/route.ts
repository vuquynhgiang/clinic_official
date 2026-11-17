import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getFileStorage } from "@/server/storage";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { canNow, forbiddenResponse, guardRoute } from "@/server/authz/guards";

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
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id, attachmentId } = await context.params;
    const prisma = getPrismaClient();
    const item = await prisma.visitAttachment.findFirst({ where: { id: attachmentId, visitId: id } });
    if (!item) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy tệp đính kèm." } }, { status: 404 });
    // Tệp kết quả cận lâm sàng do người thực hiện xóa, và chỉ khi lượt khám còn nháp; tệp chung của phiếu cần quyền ghi phiếu như trước.
    if (item.orderId) {
      if (!await canNow(doctor, "paraclinical.perform")) return forbiddenResponse("DENIED_ROLE");
      const visit = await prisma.visit.findUnique({ where: { id }, select: { status: true } });
      if (visit?.status !== "DRAFT") return Response.json({ error: { code: "CONFLICT", message: "Lượt khám đã hoàn thành, không xóa được tệp kết quả." } }, { status: 409 });
    } else if (!await canNow(doctor, "visit.write")) return forbiddenResponse("DENIED_ROLE");
    await prisma.visitAttachment.delete({ where: { id: attachmentId } });
    const storage = getFileStorage();
    await storage.delete(item.storageKey);
    if (item.thumbnailKey) await storage.delete(item.thumbnailKey);
    return Response.json({ ok: true });
  } catch (error) {
    return internalErrorResponse("visit_attachment_delete_unhandled_error", error, "Không thể xóa tệp đính kèm.");
  }
}

/** Chọn ảnh kết quả nào đưa lên phiếu in. Chỉ áp cho tệp của chỉ định, khi lượt khám còn nháp, bởi người có quyền thực hiện. */
async function patchHandler(request: Request, context: { params: Promise<{ id: string; attachmentId: string }> }) {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id, attachmentId } = await context.params;
    const body = await request.json().catch(() => null);
    if (typeof body?.printSelected !== "boolean") return Response.json({ error: { code: "VALIDATION_ERROR", message: "Thiếu printSelected." } }, { status: 400 });
    const prisma = getPrismaClient();
    const item = await prisma.visitAttachment.findFirst({ where: { id: attachmentId, visitId: id }, select: { id: true, orderId: true, visit: { select: { status: true } } } });
    if (!item || !item.orderId) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy tệp kết quả." } }, { status: 404 });
    if (!await canNow(doctor, "paraclinical.perform")) return forbiddenResponse("DENIED_ROLE");
    if (item.visit.status !== "DRAFT") return Response.json({ error: { code: "CONFLICT", message: "Lượt khám đã hoàn thành, không đổi lựa chọn ảnh in." } }, { status: 409 });
    await prisma.visitAttachment.update({ where: { id: attachmentId }, data: { printSelected: body.printSelected } });
    return Response.json({ ok: true });
  } catch (error) {
    return internalErrorResponse("visit_attachment_patch_unhandled_error", error, "Không thể cập nhật tệp đính kèm.");
  }
}

export const GET = guardRoute("visit.view", getHandler);
export const DELETE = guardRoute(["visit.write", "paraclinical.perform"], deleteHandler, { any: true });
export const PATCH = guardRoute("paraclinical.perform", patchHandler);
