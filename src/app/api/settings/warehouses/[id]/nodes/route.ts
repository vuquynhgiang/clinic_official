import { guardRoute } from "@/server/authz/guards";
import { NodeCreateSchema, parseOrThrow } from "@/server/warehouse/warehouse-command";
import { getCurrentDoctor, readJson, repo, unauthorized, warehouseError } from "../../../_warehouse-shared";

export const runtime = "nodejs";

/** Tạo khu vực (parentId null), dãy, kệ, tầng hoặc vị trí (cha là tầng). */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    const input = parseOrThrow(NodeCreateSchema, await readJson(request), "Dữ liệu nút kho không hợp lệ.");
    return Response.json({ item: await repo().createNode((await context.params).id, input, doctor.id) }, { status: 201 });
  } catch (error) { return warehouseError(error, "storage_node_create_unhandled_error"); }
}

export const POST = guardRoute("org.manage", postHandler);
