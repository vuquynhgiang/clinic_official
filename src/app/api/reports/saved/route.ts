import { getPrismaClient } from "@/server/db/prisma";
import { createSavedReport, listSavedReports } from "@/server/reports/application/saved-report-service";
import { withReportActor } from "../route-helpers";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  return withReportActor(async (actor) => Response.json({ items: await listSavedReports(actor, getPrismaClient()) }));
}

export async function POST(request: Request): Promise<Response> {
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  return withReportActor(async (actor) => {
    const result = await createSavedReport(actor, getPrismaClient(), body ?? {}, request.headers.get("Idempotency-Key") ?? undefined);
    return Response.json({ item: result.item }, { status: result.replayed ? 200 : 201 });
  });
}
