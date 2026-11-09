import { getPrismaClient } from "@/server/db/prisma";
import { reportFieldValues } from "@/server/reports/application/report-service";
import { withReportActor } from "../route-helpers";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  return withReportActor(async (actor) => Response.json({ values: await reportFieldValues(actor, getPrismaClient(), params.get("dataset") ?? "", params.get("field") ?? "", params.get("q") ?? "") }));
}
