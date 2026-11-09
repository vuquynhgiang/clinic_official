import { getPrismaClient } from "@/server/db/prisma";
import { deleteWidget } from "@/server/reports/application/dashboard-service";
import { withReportActor } from "../../../../route-helpers";

export const runtime = "nodejs";

export async function DELETE(_request: Request, context: { params: Promise<{ id: string; widgetId: string }> }): Promise<Response> {
  const { id, widgetId } = await context.params;
  return withReportActor(async (actor) => { await deleteWidget(actor, getPrismaClient(), id, widgetId); return new Response(null, { status: 204 }); });
}
