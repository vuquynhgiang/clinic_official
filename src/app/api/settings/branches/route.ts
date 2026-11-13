import { guardRoute } from "@/server/authz/guards";
import { BranchCreateSchema, parseOrThrow } from "@/server/warehouse/warehouse-command";
import { getCurrentDoctor, readJson, repo, unauthorized, warehouseError } from "../_warehouse-shared";

export const runtime = "nodejs";

async function getHandler(): Promise<Response> {
  try { return Response.json({ items: await repo().listBranches() }); } catch (error) { return warehouseError(error, "branches_list_unhandled_error"); }
}
async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    const input = parseOrThrow(BranchCreateSchema, await readJson(request), "Dữ liệu chi nhánh không hợp lệ.");
    return Response.json({ item: await repo().createBranch(input, doctor.id) }, { status: 201 });
  } catch (error) { return warehouseError(error, "branch_create_unhandled_error"); }
}

export const GET = guardRoute("org.view", getHandler);
export const POST = guardRoute("org.manage", postHandler);
