import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getFileStorage } from "@/server/storage";
import { generateThumbnail, thumbnailStorageKey } from "@/server/storage/thumbnail";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";
const MAX = 5 * 1024 * 1024;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

async function getHandler(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    if (!(await getCurrentDoctor())) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id } = await context.params;
    const items = await getPrismaClient().medicineImage.findMany({ where: { medicineId: id }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: { id: true, contentType: true, size: true, isDefault: true, createdAt: true, thumbnailKey: true } });
    return Response.json({ items: items.map((item) => ({ ...item, createdAt: item.createdAt.toISOString(), url: `/api/medicines/${id}/images/${item.id}`, thumbnailUrl: item.thumbnailKey ? `/api/medicines/${id}/images/${item.id}?size=thumb` : `/api/medicines/${id}/images/${item.id}` })) });
  } catch (error) {
    return internalErrorResponse("medicine_images_list_unhandled_error", error, "Không thể tải danh sách ảnh thuốc.");
  }
}

async function postHandler(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id } = await context.params;
    const prisma = getPrismaClient();
    const medicine = await prisma.medicine.findUnique({ where: { id }, select: { id: true } });
    if (!medicine) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy thuốc." } }, { status: 404 });
    const count = await prisma.medicineImage.count({ where: { medicineId: id } });
    if (count >= 4) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Mỗi thuốc chỉ được tối đa 4 ảnh." } }, { status: 400 });
    const file = (await request.formData()).get("image");
    if (!(file instanceof File) || !TYPES.has(file.type)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP." } }, { status: 400 });
    if (file.size > MAX) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Ảnh tối đa 5 MB." } }, { status: 400 });
    const ext = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
    const storageKey = `medicines/${id}/gallery-${Date.now()}-${crypto.randomUUID()}.${ext}`;
    const storage = getFileStorage();
    const body = Buffer.from(await file.arrayBuffer());
    await storage.put({ key: storageKey, body, contentType: file.type });
    const thumbnail = await generateThumbnail(body, file.type);
    const thumbnailKey = thumbnail ? thumbnailStorageKey(storageKey) : null;
    if (thumbnail && thumbnailKey) await storage.put({ key: thumbnailKey, body: thumbnail.body, contentType: thumbnail.contentType });
    const item = await prisma.medicineImage.create({ data: { medicineId: id, storageKey, thumbnailKey, contentType: file.type, size: file.size, isDefault: count === 0 } });
    if (count === 0) await prisma.medicine.update({ where: { id }, data: { imageKey: storageKey, imageThumbnailKey: thumbnailKey, imageContentType: file.type, imageSize: file.size } });
    return Response.json({ item: { id: item.id, isDefault: item.isDefault, url: `/api/medicines/${id}/images/${item.id}`, thumbnailUrl: thumbnailKey ? `/api/medicines/${id}/images/${item.id}?size=thumb` : `/api/medicines/${id}/images/${item.id}` } }, { status: 201 });
  } catch (error) {
    return internalErrorResponse("medicine_images_create_unhandled_error", error, "Không thể tải ảnh thuốc lên.");
  }
}

export const GET = guardRoute("catalog.view", getHandler, { redactCost: true });
export const POST = guardRoute("catalog.manage", postHandler, { redactCost: true });
