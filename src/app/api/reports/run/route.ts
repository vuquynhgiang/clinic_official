import { getPrismaClient } from "@/server/db/prisma";
import { exportReportCsv, runReport } from "@/server/reports/application/report-service";
import { withReportActor } from "../route-helpers";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "JSON request không hợp lệ." } }, { status: 400 }); }
  return withReportActor(async (actor) => {
    if (body?.format === "csv") {
      const { csv, filename } = await exportReportCsv(actor, getPrismaClient(), body);
      return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${filename}"` } });
    }
    return Response.json(await runReport(actor, getPrismaClient(), body ?? {}));
  });
}
