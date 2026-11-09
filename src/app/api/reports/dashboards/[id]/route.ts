import { getPrismaClient } from "@/server/db/prisma";
import { deleteDashboard, updateDashboard } from "@/server/reports/application/dashboard-service";
import { withReportActor } from "../../route-helpers";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context): Promise<Response> {
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  return withReportActor(async (actor) => { await updateDashboard(actor, getPrismaClient(), id, body ?? {}); return new Response(null, { status: 204 }); });
}

export async function DELETE(_request: Request, context: Context): Promise<Response> {
  const { id } = await context.params;
  return withReportActor(async (actor) => { await deleteDashboard(actor, getPrismaClient(), id); return new Response(null, { status: 204 }); });
}
