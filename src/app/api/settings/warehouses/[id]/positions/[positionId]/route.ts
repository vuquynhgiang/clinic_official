import { guardRoute } from "@/server/authz/guards";
import { parseOrThrow, PositionUpdateSchema } from "@/server/warehouse/warehouse-command";
import { getCurrentDoctor, readJson, repo, unauthorized, warehouseError } from "../../../../_warehouse-shared";

export const runtime = "nodejs";

async function patchHandler(request: Request, context: { params: Promise<{ id: string; positionId: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    const { id, positionId } = await context.params;
    const input = parseOrThrow(PositionUpdateSchema, await readJson(request), "Dữ liệu vị trí không hợp lệ.");
    return Response.json({ item: await repo().updatePosition(id, positionId, input.active, doctor.id) });
  } catch (error) { return warehouseError(error, "storage_position_update_unhandled_error"); }
}

export const PATCH = guardRoute("org.manage", patchHandler);
