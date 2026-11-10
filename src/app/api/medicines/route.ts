import { getPrismaClient } from "@/server/db/prisma";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { activateMedicine, createMedicine, deactivateMedicine, listMedicines, updateMedicine } from "@/server/medicine/application/medicine-service";
import { PrismaMedicineRepository } from "@/server/medicine/adapters/prisma-medicine-repository";
import { MedicineDomainError } from "@/server/medicine/domain/medicine-command";
import { domainErrorResponse, internalErrorResponse, isPrismaErrorCode } from "@/server/shared/domain-error";
import { canNow, guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function errorResponse(error: unknown): Response {
  if (error instanceof MedicineDomainError) return domainErrorResponse(error);
  if (isPrismaErrorCode(error, "P2025")) return Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy thuốc." } }, { status: 404 });
  if (isPrismaErrorCode(error, "P2002")) return Response.json({ error: { code: "DUPLICATE_BARCODE", message: "Mã thuốc đã tồn tại trong thời gian hiệu lực." } }, { status: 409 });
  return internalErrorResponse("medicine_api_unhandled_error", error, "Không thể xử lý danh mục thuốc.");
}

async function getHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams.entries());
    const result = await listMedicines(params, new PrismaMedicineRepository(getPrismaClient()));
    return Response.json(result);
  } catch (error) { return errorResponse(error); }
}

async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const result = await createMedicine(await request.json(), doctor.id, new PrismaMedicineRepository(getPrismaClient()));
    return Response.json({ item: result }, { status: 201 });
  } catch (error) { return errorResponse(error); }
}

async function patchHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const body = await request.json() as { id?: string; active?: boolean } & Record<string, unknown>;
    const repository = new PrismaMedicineRepository(getPrismaClient());
    // Người sửa thuốc mà không được xem giá vốn thì không thấy giá nhập trên form; giữ nguyên giá nhập đang lưu thay vì để họ ghi đè bằng giá trị thiếu.
    if (body.id && body.active === undefined && !(await canNow(doctor, "stock.cost.view"))) {
      const current = await getPrismaClient().medicine.findUnique({ where: { id: body.id }, select: { purchasePrice: true } });
      if (current) body.purchasePrice = current.purchasePrice;
    }
    const result = body.active === false ? await deactivateMedicine(body.id ?? "", doctor.id, repository)
      : body.active === true ? await activateMedicine(body.id ?? "", doctor.id, repository)
      : await updateMedicine(body.id ?? "", body, doctor.id, repository);
    return Response.json({ item: result });
  } catch (error) { return errorResponse(error); }
}

export const GET = guardRoute("catalog.view", getHandler, { redactCost: true });
export const POST = guardRoute(["catalog.manage", "stock.cost.view"], postHandler, { redactCost: true });
export const PATCH = guardRoute("catalog.manage", patchHandler, { redactCost: true });
