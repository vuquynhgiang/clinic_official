import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { BrandingError, getBranding, setBrandColor } from "@/server/settings/application/branding";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";
const unauthorized = () => Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });

/** Nhận diện thương hiệu hiện tại (mọi nhân viên đăng nhập đều cần để hiển thị). */
export async function GET(): Promise<Response> {
  if (!await getCurrentDoctor()) return unauthorized();
  try { return Response.json(await getBranding(getPrismaClient())); }
  catch (error) { return internalErrorResponse("brand_get_unhandled_error", error, "Không thể tải nhận diện thương hiệu."); }
}

/** `{ color: "#rrggbb" | null }`; null = về màu mặc định. */
async function putHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  const body = await request.json().catch(() => null) as { color?: unknown } | null;
  try { return Response.json(await setBrandColor(getPrismaClient(), body?.color, doctor.id)); }
  catch (error) {
    if (error instanceof BrandingError) return domainErrorResponse(error);
    return internalErrorResponse("brand_color_unhandled_error", error, "Không thể lưu màu chủ đạo.");
  }
}

export const PUT = guardRoute("org.manage", putHandler);
