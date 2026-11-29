import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { BrandingError, removeBrandLogo, setBrandLogo } from "@/server/settings/application/branding";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { getFileStorage } from "@/server/storage";

export const runtime = "nodejs";
const unauthorized = () => Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });

/** Ảnh logo của phòng khám (thanh bên, avatar Trợ lý). URL có `?v=` theo lần đổi nên cache được lâu. */
export async function GET(): Promise<Response> {
  try {
    if (!await getCurrentDoctor()) return unauthorized();
    const row = await getPrismaClient().tenantBranding.findUnique({ where: { id: 1 }, select: { logoKey: true, logoContentType: true } });
    const body = row?.logoKey ? await getFileStorage().get(row.logoKey) : null;
    if (!row?.logoKey || !body) return Response.json({ error: { code: "NOT_FOUND", message: "Chưa có logo." } }, { status: 404 });
    // SVG tải lên có thể chứa script: chặn thực thi khi mở trực tiếp.
    return new Response(new Uint8Array(body), { headers: { "content-type": row.logoContentType ?? "application/octet-stream", "cache-control": "private, max-age=86400", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", "x-content-type-options": "nosniff" } });
  } catch (error) { return internalErrorResponse("brand_logo_get_unhandled_error", error, "Không thể tải logo."); }
}

async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    const file = (await request.formData()).get("logo");
    if (!(file instanceof File)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Vui lòng chọn ảnh logo." } }, { status: 400 });
    return Response.json(await setBrandLogo(getPrismaClient(), getFileStorage(), file, doctor.id));
  } catch (error) {
    if (error instanceof BrandingError) return domainErrorResponse(error);
    return internalErrorResponse("brand_logo_post_unhandled_error", error, "Không thể lưu logo.");
  }
}

async function deleteHandler(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try { return Response.json(await removeBrandLogo(getPrismaClient(), doctor.id)); }
  catch (error) { return internalErrorResponse("brand_logo_delete_unhandled_error", error, "Không thể xóa logo."); }
}

export const POST = guardRoute("org.manage", postHandler);
export const DELETE = guardRoute("org.manage", deleteHandler);
