import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { createMedicine, deactivateMedicine, listMedicines, updateMedicine } from "@/server/medicine/application/medicine-service";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { MedicineDomainError } from "@/server/medicine/domain/medicine-command";

export const runtime = "nodejs";

function errorResponse(error: unknown): Response {
  if (error instanceof MedicineDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.code === "NOT_FOUND" ? 404 : error.code === "CONFLICT" ? 409 : 400 });
  if (typeof error === "object" && error !== null && "code" in error && error.code === "P2025") return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy thuốc." } }, { status: 404 });
  if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return Response.json({ error: { code: "DUPLICATE_BARCODE", message: "Mã thuốc đã tồn tại trong thời gian hiệu lực." } }, { status: 409 });
  console.error("medicine_api_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
  return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể xử lý danh mục thuốc." } }, { status: 500 });
}

export async function GET(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams.entries());
    const result = await listMedicines(params, new PrismaMedicineRepository(getPrismaClient()));
    return Response.json(result);
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const result = await createMedicine(await request.json(), doctor.id, new PrismaMedicineRepository(getPrismaClient()));
    return Response.json({ item: result }, { status: 201 });
  } catch (error) { return errorResponse(error); }
}

export async function PATCH(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const body = await request.json() as { id?: string; active?: boolean } & Record<string, unknown>;
    const repository = new PrismaMedicineRepository(getPrismaClient());
    const result = body.active === false ? await deactivateMedicine(body.id ?? "", doctor.id, repository) : await updateMedicine(body.id ?? "", body, doctor.id, repository);
    return Response.json({ item: result });
  } catch (error) { return errorResponse(error); }
}
