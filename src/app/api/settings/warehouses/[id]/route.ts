import { guardRoute } from "@/server/authz/guards";
import { parseOrThrow, WarehouseUpdateSchema } from "@/server/warehouse/warehouse-command";
import { getCurrentDoctor, readJson, repo, unauthorized, warehouseError } from "../../_warehouse-shared";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

/** Cây kho: khu vực → dãy → kệ → tầng và các vị trí kèm tồn. */
async function getHandler(_request: Request, context: Context): Promise<Response> {
  try { return Response.json(await repo().getTree((await context.params).id)); } catch (error) { return warehouseError(error, "warehouse_tree_unhandled_error"); }
}
async function patchHandler(request: Request, context: Context): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    const input = parseOrThrow(WarehouseUpdateSchema, await readJson(request), "Dữ liệu kho không hợp lệ.");
    return Response.json({ item: await repo().updateWarehouse((await context.params).id, input, doctor.id) });
  } catch (error) { return warehouseError(error, "warehouse_update_unhandled_error"); }
}

export const GET = guardRoute("org.view", getHandler);
export const PATCH = guardRoute("org.manage", patchHandler);
