import { schedulePatientAppSync } from "@/server/patient-app/auto-sync";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { parseOrThrow, PharmacyDomainError, VoidSaleSchema } from "@/server/pharmacy/pharmacy-command";
import { PrismaPharmacyRepository } from "@/server/pharmacy/prisma-pharmacy-repository";
import { pharmacyErrorResponse, readJson, requireDoctor, unauthorized } from "../../../_shared";

export const runtime = "nodejs";

/** Hủy phiếu bán thuốc (bắt buộc lý do): hoàn kho bằng bút toán nhập mới đúng lô/vị trí đã xuất. */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await requireDoctor();
  if (!doctor) return unauthorized();
  try {
    const id = (await context.params).id;
    if (!/^[0-9a-fA-F-]{36}$/.test(id)) throw new PharmacyDomainError("VALIDATION_ERROR", "Mã phiếu bán thuốc không hợp lệ.");
    const { reason } = parseOrThrow(VoidSaleSchema, await readJson(request), "Lý do hủy không hợp lệ.");
    // Idempotency-Key (khuyến nghị): gửi lại cùng khóa + cùng lý do thì trả kết quả hủy cũ.
    const key = request.headers.get("idempotency-key")?.trim() || undefined;
    if (key && key.length > 100) throw new PharmacyDomainError("VALIDATION_ERROR", "Idempotency-Key tối đa 100 ký tự.");
    const item = await new PrismaPharmacyRepository(getPrismaClient()).voidSale(id.toLowerCase(), reason, doctor.id, key);
    schedulePatientAppSync({ force: true });
    return Response.json({ item });
  } catch (error) { return pharmacyErrorResponse(error, "pharmacy_sale_void_unhandled_error"); }
}

/** Hủy phiếu bán tương đương hoàn tiền: tách quyền khỏi bán thuốc (D51), mặc định chỉ Quản lý và chủ phòng khám. */
export const POST = guardRoute("pharmacy.void", postHandler);
