import { guardRoute } from "@/server/authz/guards";
import { NodeUpdateSchema, parseOrThrow } from "@/server/warehouse/warehouse-command";
import { getCurrentDoctor, readJson, repo, unauthorized, warehouseError } from "../../../../_warehouse-shared";

export const runtime = "nodejs";

async function patchHandler(request: Request, context: { params: Promise<{ id: string; nodeId: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    const { id, nodeId } = await context.params;
    const input = parseOrThrow(NodeUpdateSchema, await readJson(request), "Dữ liệu nút kho không hợp lệ.");
    return Response.json({ item: await repo().updateNode(id, nodeId, input, doctor.id) });
  } catch (error) { return warehouseError(error, "storage_node_update_unhandled_error"); }
}

export const PATCH = guardRoute("org.manage", patchHandler);
