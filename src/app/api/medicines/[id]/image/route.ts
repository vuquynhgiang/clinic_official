import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getFileStorage } from "@/server/storage";
import { generateThumbnail, thumbnailStorageKey } from "@/server/storage/thumbnail";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

async function getHandler(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id } = await context.params;
    const medicine = await getPrismaClient().medicine.findUnique({ where: { id }, select: { imageKey: true, imageThumbnailKey: true, imageContentType: true } });
    if (!medicine?.imageKey) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy ảnh thuốc." } }, { status: 404 });
    const wantsThumbnail = new URL(request.url).searchParams.get("size") === "thumb";
    const key = wantsThumbnail && medicine.imageThumbnailKey ? medicine.imageThumbnailKey : medicine.imageKey;
    const contentType = wantsThumbnail && medicine.imageThumbnailKey ? "image/jpeg" : (medicine.imageContentType ?? "application/octet-stream");
    const body = await getFileStorage().get(key);
    if (!body) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy ảnh thuốc." } }, { status: 404 });
    return new Response(new Uint8Array(body), { headers: { "content-type": contentType, "cache-control": "private, max-age=3600" } });
  } catch (error) {
    return internalErrorResponse("medicine_image_get_unhandled_error", error, "Không thể tải ảnh thuốc.");
  }
}

async function postHandler(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id } = await context.params;
    const prisma = getPrismaClient();
    const medicine = await prisma.medicine.findUnique({ where: { id }, select: { id: true, imageKey: true, imageThumbnailKey: true } });
    if (!medicine) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy thuốc." } }, { status: 404 });
    const form = await request.formData();
    const file = form.get("image");
    if (!(file instanceof File)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Vui lòng chọn ảnh." } }, { status: 400 });
    if (!allowedTypes.has(file.type)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP." } }, { status: 400 });
    if (file.size > MAX_IMAGE_SIZE) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Ảnh tối đa 5 MB." } }, { status: 400 });
    const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
    const actualKey = `medicines/${id}/image-${Date.now()}.${extension}`;
    const storage = getFileStorage();
    const body = Buffer.from(await file.arrayBuffer());
    await storage.put({ key: actualKey, body, contentType: file.type });
    const thumbnail = await generateThumbnail(body, file.type);
    const thumbnailKey = thumbnail ? thumbnailStorageKey(actualKey) : null;
    if (thumbnail && thumbnailKey) await storage.put({ key: thumbnailKey, body: thumbnail.body, contentType: thumbnail.contentType });
    await prisma.medicine.update({ where: { id }, data: { imageKey: actualKey, imageThumbnailKey: thumbnailKey, imageContentType: file.type, imageSize: file.size } });
    if (medicine.imageKey) await storage.delete(medicine.imageKey);
    if (medicine.imageThumbnailKey) await storage.delete(medicine.imageThumbnailKey);
    return Response.json({ imageKey: actualKey, imageUrl: storage.getPublicUrl?.(actualKey) ?? null });
  } catch (error) {
    return internalErrorResponse("medicine_image_upload_unhandled_error", error, "Không thể lưu ảnh thuốc. Kiểm tra migration và thư mục lưu trữ.");
  }
}

async function deleteHandler(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id } = await context.params;
    const prisma = getPrismaClient();
    const medicine = await prisma.medicine.findUnique({ where: { id }, select: { imageKey: true, imageThumbnailKey: true } });
    if (!medicine) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy thuốc." } }, { status: 404 });
    const storage = getFileStorage();
    if (medicine.imageKey) await storage.delete(medicine.imageKey);
    if (medicine.imageThumbnailKey) await storage.delete(medicine.imageThumbnailKey);
    await prisma.medicine.update({ where: { id }, data: { imageKey: null, imageThumbnailKey: null, imageContentType: null, imageSize: null } });
    return Response.json({ ok: true });
  } catch (error) {
    return internalErrorResponse("medicine_image_delete_unhandled_error", error, "Không thể xóa ảnh thuốc.");
  }
}

export const GET = guardRoute("catalog.view", getHandler, { redactCost: true });
export const POST = guardRoute("catalog.manage", postHandler, { redactCost: true });
export const DELETE = guardRoute("catalog.manage", deleteHandler, { redactCost: true });
