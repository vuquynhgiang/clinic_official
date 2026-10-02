import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getFileStorage } from "@/server/storage";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string; imageId: string }> }) {
  if (!(await getCurrentDoctor())) return new Response("Unauthorized", { status: 401 });
  const { id, imageId } = await context.params;
  const item = await getPrismaClient().medicineImage.findFirst({ where: { id: imageId, medicineId: id } });
  if (!item) return new Response("Not found", { status: 404 });
  const wantsThumbnail = new URL(request.url).searchParams.get("size") === "thumb";
  const key = wantsThumbnail && item.thumbnailKey ? item.thumbnailKey : item.storageKey;
  const contentType = wantsThumbnail && item.thumbnailKey ? "image/jpeg" : item.contentType;
  const body = await getFileStorage().get(key);
  if (!body) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(body), { headers: { "content-type": contentType, "cache-control": "private, max-age=3600" } });
}

export async function PATCH(_request: Request, context: { params: Promise<{ id: string; imageId: string }> }) {
  if (!(await getCurrentDoctor())) return Response.json({ error: { message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const { id, imageId } = await context.params;
  const prisma = getPrismaClient();
  const item = await prisma.medicineImage.findFirst({ where: { id: imageId, medicineId: id } });
  if (!item) return Response.json({ error: { message: "Không tìm thấy ảnh." } }, { status: 404 });
  await prisma.$transaction([prisma.medicineImage.updateMany({ where: { medicineId: id }, data: { isDefault: false } }), prisma.medicineImage.update({ where: { id: imageId }, data: { isDefault: true } }), prisma.medicine.update({ where: { id }, data: { imageKey: item.storageKey, imageThumbnailKey: item.thumbnailKey, imageContentType: item.contentType, imageSize: item.size } })]);
  return Response.json({ ok: true });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string; imageId: string }> }) {
  if (!(await getCurrentDoctor())) return Response.json({ error: { message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const { id, imageId } = await context.params;
  const prisma = getPrismaClient();
  const item = await prisma.medicineImage.findFirst({ where: { id: imageId, medicineId: id } });
  if (!item) return Response.json({ error: { message: "Không tìm thấy ảnh." } }, { status: 404 });
  await prisma.medicineImage.delete({ where: { id: imageId } });
  const storage = getFileStorage();
  await storage.delete(item.storageKey);
  if (item.thumbnailKey) await storage.delete(item.thumbnailKey);
  if (item.isDefault) { const next = await prisma.medicineImage.findFirst({ where: { medicineId: id }, orderBy: { createdAt: "asc" } }); if (next) { await prisma.medicineImage.update({ where: { id: next.id }, data: { isDefault: true } }); await prisma.medicine.update({ where: { id }, data: { imageKey: next.storageKey, imageThumbnailKey: next.thumbnailKey, imageContentType: next.contentType, imageSize: next.size } }); } else await prisma.medicine.update({ where: { id }, data: { imageKey: null, imageThumbnailKey: null, imageContentType: null, imageSize: null } }); }
  return Response.json({ ok: true });
}
