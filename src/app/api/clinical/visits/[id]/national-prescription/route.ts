import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { guardRoute } from "@/server/authz/guards";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { previewNationalPrescriptions } from "@/server/integrations/national-rx/payload";

export const runtime = "nodejs";

/** Xem trước payload và trạng thái sẵn sàng gửi của các đơn thuốc quốc gia. Chứa dữ liệu bệnh nhân nên cần quyền xem Toa thuốc. */
async function getHandler(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const id = (await context.params).id;
  if (!/^[0-9a-fA-F-]{36}$/.test(id)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Mã lượt khám không hợp lệ." } }, { status: 400 });
  try {
    const item = await previewNationalPrescriptions(getPrismaClient(), id.toLowerCase());
    if (!item) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy lượt khám." } }, { status: 404 });
    return Response.json({ item });
  } catch (error) { return internalErrorResponse("national_prescription_preview_unhandled_error", error, "Không thể dựng đơn thuốc quốc gia."); }
}

export const GET = guardRoute("prescription.view", getHandler);
