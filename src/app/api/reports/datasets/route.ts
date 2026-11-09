import { listAvailableDatasets } from "@/server/reports/application/report-service";
import { withReportActor } from "../route-helpers";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  return withReportActor(async (actor) => Response.json({ datasets: listAvailableDatasets(actor) }));
}
