import { getPrismaClient } from "@/server/db/prisma";
import { addWidget, saveWidgets } from "@/server/reports/application/dashboard-service";
import { withReportActor } from "../../../route-helpers";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context): Promise<Response> {
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  return withReportActor(async (actor) => Response.json(await addWidget(actor, getPrismaClient(), id, body ?? {}), { status: 201 }));
}

export async function PATCH(request: Request, context: Context): Promise<Response> {
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as { items?: unknown } | null;
  return withReportActor(async (actor) => { await saveWidgets(actor, getPrismaClient(), id, body?.items); return new Response(null, { status: 204 }); });
}
