import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { guardRoute } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaSupplierRepository, SupplierInputSchema } from "@/server/inventory/adapters/prisma-supplier-repository";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";
const repo = () => new PrismaSupplierRepository(getPrismaClient());

async function getHandler(request: Request) {
  try { return Response.json({ items: await repo().list((new URL(request.url).searchParams.get("search") ?? "").slice(0, 100)) }); }
  catch (error) { return internalErrorResponse("suppliers_list_unhandled_error", error, "Không thể tải danh sách nhà cung cấp."); }
}

/** Tạo nhà cung cấp (nhanh ở phiếu nhập). Trùng tên thì trả bản đã có kèm `existing: true`. */
async function postHandler(request: Request) {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Phiên đăng nhập đã hết hạn." } }, { status: 401 });
  try {
    const parsed = SupplierInputSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: { code: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Dữ liệu nhà cung cấp không hợp lệ." } }, { status: 400 });
    const result = await repo().createOrGet(parsed.data, doctor.id);
    return Response.json(result, { status: result.existing ? 200 : 201 });
  } catch (error) { return internalErrorResponse("supplier_create_unhandled_error", error, "Không thể tạo nhà cung cấp."); }
}

export const GET = guardRoute("stock.view", getHandler);
export const POST = guardRoute("stock.receive", postHandler);
