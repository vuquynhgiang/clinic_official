import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getFileStorage } from "@/server/storage";

export const runtime = "nodejs";
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return new Response("Unauthorized", { status: 401 });
  const { id } = await context.params;
  const medicine = await getPrismaClient().medicine.findUnique({ where: { id }, select: { imageKey: true, imageContentType: true } });
  if (!medicine?.imageKey) return new Response("Not found", { status: 404 });
  const body = await getFileStorage().get(medicine.imageKey);
  if (!body) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(body), { headers: { "content-type": medicine.imageContentType ?? "application/octet-stream", "cache-control": "private, max-age=3600" } });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const { id } = await context.params;
    const prisma = getPrismaClient();
    const medicine = await prisma.medicine.findUnique({ where: { id }, select: { id: true, imageKey: true } });
    if (!medicine) return Response.json({ error: { message: "Không tìm thấy thuốc." } }, { status: 404 });
    const form = await request.formData();
    const file = form.get("image");
    if (!(file instanceof File)) return Response.json({ error: { message: "Vui lòng chọn ảnh." } }, { status: 400 });
    if (!allowedTypes.has(file.type)) return Response.json({ error: { message: "Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP." } }, { status: 400 });
    if (file.size > MAX_IMAGE_SIZE) return Response.json({ error: { message: "Ảnh tối đa 5 MB." } }, { status: 400 });
    const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
    const key = `medicines/${id}/image.${extension}`;
    const actualKey = `${key}.${Date.now()}`;
    const storage = getFileStorage();
    await storage.put({ key: actualKey, body: Buffer.from(await file.arrayBuffer()), contentType: file.type });
    await prisma.medicine.update({ where: { id }, data: { imageKey: actualKey, imageContentType: file.type, imageSize: file.size } });
    if (medicine.imageKey) await storage.delete(medicine.imageKey);
    return Response.json({ imageKey: actualKey, imageUrl: storage.getPublicUrl?.(actualKey) ?? null });
  } catch (error) {
    console.error("medicine_image_upload_failed", error);
    return Response.json({ error: { message: "Không thể lưu ảnh thuốc. Kiểm tra migration và thư mục lưu trữ." } }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const { id } = await context.params;
  const prisma = getPrismaClient();
  const medicine = await prisma.medicine.findUnique({ where: { id }, select: { imageKey: true } });
  if (!medicine) return Response.json({ error: { message: "Không tìm thấy thuốc." } }, { status: 404 });
  if (medicine.imageKey) await getFileStorage().delete(medicine.imageKey);
  await prisma.medicine.update({ where: { id }, data: { imageKey: null, imageContentType: null, imageSize: null } });
  return Response.json({ ok: true });
}
