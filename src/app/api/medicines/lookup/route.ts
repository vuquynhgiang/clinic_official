import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { lookupMedicineBarcode } from "@/server/medicine/application/medicine-service";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { MedicineDomainError } from "@/server/medicine/domain/medicine-command";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const barcode = new URL(request.url).searchParams.get("barcode");
    const result = await lookupMedicineBarcode(barcode, new PrismaMedicineRepository(getPrismaClient()));
    if (!result) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy quy cách đang hiệu lực cho barcode." } }, { status: 404 });
    return Response.json(result);
  } catch (error) {
    if (error instanceof MedicineDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: 400 });
    console.error("medicine_lookup_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể tra cứu barcode." } }, { status: 500 });
  }
}
