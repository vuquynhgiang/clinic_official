import { guardRoute } from "@/server/authz/guards";
import { getNationalDrug } from "@/server/medicine/application/national-drug-service";
import { getPrismaClient } from "@/server/db/prisma";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { clinicToday } from "@/shared/clinic-date";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Thông tin tham khảo của một thuốc trong danh mục dùng chung (công ty, quy cách, hạn số đăng ký...). */
async function getHandler(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await context.params;
    const drug = UUID.test(id) ? await getNationalDrug(getPrismaClient(), id, clinicToday()) : null;
    return drug ? Response.json({ drug }) : Response.json({ message: "Không tìm thấy thuốc trong danh mục quốc gia." }, { status: 404 });
  } catch (error) { return internalErrorResponse("national_drug_get_unhandled_error", error, "Không thể đọc danh mục thuốc quốc gia."); }
}

export const GET = guardRoute("catalog.view", getHandler);
