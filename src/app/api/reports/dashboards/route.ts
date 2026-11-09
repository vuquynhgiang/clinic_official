import { getPrismaClient } from "@/server/db/prisma";
import { createDashboard, listDashboards } from "@/server/reports/application/dashboard-service";
import { withReportActor } from "../route-helpers";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  return withReportActor(async (actor) => Response.json({ items: await listDashboards(actor, getPrismaClient()) }));
}

export async function POST(request: Request): Promise<Response> {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  return withReportActor(async (actor) => Response.json(await createDashboard(actor, getPrismaClient(), body ?? {}), { status: 201 }));
}
