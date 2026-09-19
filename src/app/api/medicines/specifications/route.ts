import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { createMedicineSpecification, listMedicineSpecifications } from "@/server/medicine/application/medicine-service";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { MedicineDomainError } from "@/server/medicine/domain/medicine-command";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const medicineId = new URL(request.url).searchParams.get("medicineId") ?? "";
    const items = await listMedicineSpecifications(medicineId, new PrismaMedicineRepository(getPrismaClient()));
    return Response.json({ items });
  } catch (error) {
    return Response.json({ error: { code: "VALIDATION_ERROR", message: error instanceof Error ? error.message : "Không thể tải lịch sử quy cách." } }, { status: 400 });
  }
}

export async function POST(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const body = await request.json() as { medicineId?: string } & Record<string, unknown>;
    const item = await createMedicineSpecification(body.medicineId ?? "", body, doctor.id, new PrismaMedicineRepository(getPrismaClient()));
    return Response.json({ item }, { status: 201 });
  } catch (error) {
    if (error instanceof MedicineDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.code === "NOT_FOUND" ? 404 : error.code === "CONFLICT" ? 409 : 400 });
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2002" || error.code === "23P01")) return Response.json({ error: { code: "CONFLICT", message: "Quy cách hoặc barcode bị trùng thời gian hiệu lực." } }, { status: 409 });
    console.error("medicine_specification_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể tạo quy cách." } }, { status: 500 });
  }
}
