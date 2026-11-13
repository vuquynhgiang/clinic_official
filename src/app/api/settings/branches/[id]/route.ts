import { guardRoute } from "@/server/authz/guards";
import { BranchUpdateSchema, parseOrThrow } from "@/server/warehouse/warehouse-command";
import { getCurrentDoctor, readJson, repo, unauthorized, warehouseError } from "../../_warehouse-shared";

export const runtime = "nodejs";

async function patchHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    const { id } = await context.params;
    const input = parseOrThrow(BranchUpdateSchema, await readJson(request), "Dữ liệu chi nhánh không hợp lệ.");
    return Response.json({ item: await repo().updateBranch(id, input, doctor.id) });
  } catch (error) { return warehouseError(error, "branch_update_unhandled_error"); }
}

export const PATCH = guardRoute("org.manage", patchHandler);
