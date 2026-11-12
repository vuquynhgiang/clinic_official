import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { parseOrThrow, PreviewSchema } from "@/server/pharmacy/pharmacy-command";
import { PrismaPharmacyRepository } from "@/server/pharmacy/prisma-pharmacy-repository";
import { pharmacyErrorResponse, readJson, requireDoctor, unauthorized } from "../_shared";

export const runtime = "nodejs";

/** Xem trước phân bổ lô FEFO, thành tiền và tồn kho cho các dòng định bán (chưa ghi gì). */
async function postHandler(request: Request): Promise<Response> {
  if (!await requireDoctor()) return unauthorized();
  try {
    const input = parseOrThrow(PreviewSchema, await readJson(request), "Dữ liệu xem trước không hợp lệ.");
    return Response.json({ preview: await new PrismaPharmacyRepository(getPrismaClient()).preview(input.visitId, input.items, input.allocations) });
  } catch (error) { return pharmacyErrorResponse(error, "pharmacy_preview_unhandled_error"); }
}

export const POST = guardRoute("pharmacy.dispense", postHandler);
