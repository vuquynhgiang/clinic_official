import { guardRoute } from "@/server/authz/guards";
import { ClimateLogSchema, parseOrThrow } from "@/server/warehouse/warehouse-command";
import { getCurrentDoctor, readJson, repo, unauthorized, warehouseError } from "../../../_warehouse-shared";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

async function getHandler(_request: Request, context: Context): Promise<Response> {
  try { return Response.json({ items: await repo().listClimate((await context.params).id) }); } catch (error) { return warehouseError(error, "climate_list_unhandled_error"); }
}
async function postHandler(request: Request, context: Context): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return unauthorized();
  try {
    const input = parseOrThrow(ClimateLogSchema, await readJson(request), "Dữ liệu đo không hợp lệ.");
    const log = await repo().createClimate((await context.params).id, input, doctor.id);
    return Response.json({ item: { id: log.id } }, { status: 201 });
  } catch (error) { return warehouseError(error, "climate_create_unhandled_error"); }
}

/** Dược sĩ/thủ kho (quyền kho) ghi và xem nhật ký hằng ngày; chủ phòng khám có đủ quyền này. */
export const GET = guardRoute(["org.view", "stock.view"], getHandler, { any: true });
export const POST = guardRoute(["org.manage", "stock.adjust"], postHandler, { any: true });
