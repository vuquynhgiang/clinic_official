import { getPrismaClient } from "@/server/db/prisma";
import { deleteSavedReport, getSavedReport, updateSavedReport } from "@/server/reports/application/saved-report-service";
import { withReportActor } from "../../route-helpers";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context): Promise<Response> {
  const { id } = await context.params;
  return withReportActor(async (actor) => Response.json({ item: await getSavedReport(actor, getPrismaClient(), id) }));
}

export async function PATCH(request: Request, context: Context): Promise<Response> {
  const { id } = await context.params;
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  return withReportActor(async (actor) => Response.json({ item: await updateSavedReport(actor, getPrismaClient(), id, body ?? {}) }));
}

export async function DELETE(_request: Request, context: Context): Promise<Response> {
  const { id } = await context.params;
  return withReportActor(async (actor) => { await deleteSavedReport(actor, getPrismaClient(), id); return new Response(null, { status: 204 }); });
}
