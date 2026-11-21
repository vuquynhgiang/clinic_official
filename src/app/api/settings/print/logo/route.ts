import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { upsertBy } from "@/server/shared/upsert";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { recordIdentityVersion } from "@/server/settings/application/print-identity";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { getFileStorage } from "@/server/storage";

export const runtime = "nodejs";

const MAX_LOGO_SIZE = 2 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const EXTENSION: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const unauthorized = () => Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });

/** Mọi nhân viên đăng nhập đều tải được logo vì trang in nào cũng cần hiển thị nó. */
export async function GET(request: Request): Promise<Response> {
  try {
    if (!await getCurrentDoctor()) return unauthorized();
    // ?ver=<id phiên bản>: logo của phiếu đã phát hành (phiên bản nhận diện lúc đó); không có thì logo hiện hành.
    const ver = new URL(request.url).searchParams.get("ver");
    const prisma = getPrismaClient();
    const row = ver && /^[0-9a-f-]{36}$/i.test(ver)
      ? await prisma.printIdentityVersion.findUnique({ where: { id: ver }, select: { logoKey: true, logoContentType: true } })
      : await prisma.printIdentity.findUnique({ where: { id: 1 }, select: { logoKey: true, logoContentType: true } });
    const body = row?.logoKey ? await getFileStorage().get(row.logoKey) : null;
    if (!row?.logoKey || !body) return Response.json({ error: { code: "NOT_FOUND", message: "Chưa có logo." } }, { status: 404 });
    return new Response(new Uint8Array(body), { headers: { "content-type": row.logoContentType ?? "application/octet-stream", "cache-control": "private, max-age=3600" } });
  } catch (error) { return internalErrorResponse("print_logo_get_unhandled_error", error, "Không thể tải logo."); }
}

async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    const file = (await request.formData()).get("logo");
    if (!(file instanceof File)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Vui lòng chọn ảnh logo." } }, { status: 400 });
    if (!ALLOWED_TYPES.has(file.type)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Logo chỉ hỗ trợ ảnh JPG, PNG hoặc WebP." } }, { status: 400 });
    if (file.size > MAX_LOGO_SIZE) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Logo tối đa 2 MB." } }, { status: 400 });
    const prisma = getPrismaClient();
    const storage = getFileStorage();
    const key = `print/logo-${Date.now()}.${EXTENSION[file.type]}`;
    await storage.put({ key, body: Buffer.from(await file.arrayBuffer()), contentType: file.type });
    // Tệp logo cũ được giữ lại vì các phiên bản nhận diện trước đó (phiếu đã phát hành) còn tham chiếu tới nó.
    await prisma.$transaction(async (transaction) => {
      await upsertBy(transaction.printIdentity, { id: 1 }, { id: 1, logoKey: key, logoContentType: file.type, updatedBy: doctor.id }, { logoKey: key, logoContentType: file.type, updatedBy: doctor.id });
      await recordIdentityVersion(transaction, doctor.id);
    });
    await prisma.auditEvent.create({ data: { actorId: doctor.id, action: "PRINT_LOGO_UPDATED", objectType: "PrintIdentity", objectId: "1", metadata: { contentType: file.type, size: file.size } } });
    return Response.json({ ok: true });
  } catch (error) { return internalErrorResponse("print_logo_post_unhandled_error", error, "Không thể lưu logo."); }
}

async function deleteHandler(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    const prisma = getPrismaClient();
    await prisma.$transaction(async (transaction) => {
      await transaction.printIdentity.updateMany({ where: { id: 1 }, data: { logoKey: null, logoContentType: null, updatedBy: doctor.id } });
      await recordIdentityVersion(transaction, doctor.id);
    });
    await prisma.auditEvent.create({ data: { actorId: doctor.id, action: "PRINT_LOGO_REMOVED", objectType: "PrintIdentity", objectId: "1", metadata: {} } });
    return Response.json({ ok: true });
  } catch (error) { return internalErrorResponse("print_logo_delete_unhandled_error", error, "Không thể xóa logo."); }
}

export const POST = guardRoute("print.manage", postHandler);
export const DELETE = guardRoute("print.manage", deleteHandler);
