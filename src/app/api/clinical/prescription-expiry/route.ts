import { guardRoute } from "@/server/authz/guards";
import { medicineExpiryStatuses } from "@/server/clinical/application/prescription-expiry";
import { getPrismaClient } from "@/server/db/prisma";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Thuốc có lô còn tồn quá hạn (EXPIRED) hoặc sắp hết hạn (EXPIRING): popup chọn thuốc tô màu, toa mặc định tích "Mua ngoài".
 * `?medicineIds=a,b` (tùy chọn) giới hạn các thuốc cần xét; không có thì trả mọi thuốc bị đánh dấu.
 */
async function getHandler(request: Request): Promise<Response> {
  try {
    const raw = new URL(request.url).searchParams.get("medicineIds");
    const ids = raw ? raw.split(",").map((id) => id.trim()).filter((id) => UUID.test(id)).slice(0, 500) : undefined;
    const flags = await medicineExpiryStatuses(getPrismaClient(), ids);
    return Response.json({ items: [...flags.entries()].map(([medicineId, flag]) => ({ medicineId, ...flag })) });
  } catch (error) { return internalErrorResponse("prescription_expiry_unhandled_error", error, "Không thể đọc hạn dùng của thuốc."); }
}

export const GET = guardRoute("visit.view", getHandler);
