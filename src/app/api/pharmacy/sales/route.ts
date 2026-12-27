import { schedulePatientAppSync } from "@/server/patient-app/auto-sync";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { CreateSaleSchema, IdempotencyKeySchema, parseOrThrow } from "@/server/pharmacy/pharmacy-command";
import { PrismaPharmacyRepository } from "@/server/pharmacy/prisma-pharmacy-repository";
import { pharmacyErrorResponse, readJson, requireDoctor, unauthorized } from "../_shared";

export const runtime = "nodejs";

/** Lịch sử phiếu bán thuốc, lọc theo ngày bán (YYYY-MM-DD theo giờ phòng khám) và từ khóa. */
async function getHandler(request: Request): Promise<Response> {
  if (!await requireDoctor()) return unauthorized();
  try {
    const params = new URL(request.url).searchParams;
    const date = params.get("date");
    return Response.json({ items: await new PrismaPharmacyRepository(getPrismaClient()).listSales({ search: (params.get("search") ?? "").slice(0, 100), date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null }) });
  } catch (error) { return pharmacyErrorResponse(error, "pharmacy_sales_list_unhandled_error"); }
}

/** Bán thuốc theo toa: xuất kho FEFO và ghi thanh toán trong một giao dịch. Bắt buộc header Idempotency-Key. */
async function postHandler(request: Request): Promise<Response> {
  const doctor = await requireDoctor();
  if (!doctor) return unauthorized();
  try {
    const key = parseOrThrow(IdempotencyKeySchema, request.headers.get("idempotency-key"), "Thiếu khóa idempotency.");
    const input = parseOrThrow(CreateSaleSchema, await readJson(request), "Dữ liệu phiếu bán thuốc không hợp lệ.");
    const item = await new PrismaPharmacyRepository(getPrismaClient()).createSale(input, doctor.id, key);
    schedulePatientAppSync({ force: true });
    return Response.json({ item }, { status: 201 });
  } catch (error) { return pharmacyErrorResponse(error, "pharmacy_sale_create_unhandled_error"); }
}

// Danh sách phiếu đã bán: người chỉ có quyền hủy (gói đã bỏ tính năng kho, D58) vẫn xem được để hủy phiếu cũ.
export const GET = guardRoute(["pharmacy.dispense", "pharmacy.void"], getHandler, { any: true });
export const POST = guardRoute("pharmacy.dispense", postHandler);
