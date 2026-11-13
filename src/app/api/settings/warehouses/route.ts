import { guardRoute } from "@/server/authz/guards";
import { parseOrThrow, WarehouseCreateSchema } from "@/server/warehouse/warehouse-command";
import { getCurrentDoctor, readJson, repo, unauthorized, warehouseError } from "../_warehouse-shared";

export const runtime = "nodejs";

async function getHandler(request: Request): Promise<Response> {
  try {
    const branchId = new URL(request.url).searchParams.get("branchId") ?? undefined;
    return Response.json({ items: await repo().listWarehouses(branchId && /^[0-9a-f-]{36}$/i.test(branchId) ? branchId : undefined) });
  } catch (error) { return warehouseError(error, "warehouses_list_unhandled_error"); }
}
async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    const input = parseOrThrow(WarehouseCreateSchema, await readJson(request), "Dữ liệu kho không hợp lệ.");
    return Response.json({ item: await repo().createWarehouse(input, doctor.id) }, { status: 201 });
  } catch (error) { return warehouseError(error, "warehouse_create_unhandled_error"); }
}

export const GET = guardRoute("org.view", getHandler);
export const POST = guardRoute("org.manage", postHandler);
