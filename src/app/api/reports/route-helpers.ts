import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { reportActorFor } from "@/server/authz/report-actor";
import type { ReportActor } from "@/server/reports/application/permissions";
import { ReportDomainError } from "@/server/reports/domain/report-errors";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export async function withReportActor(handler: (actor: ReportActor) => Promise<Response>): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try { return await handler(await reportActorFor(doctor)); }
  catch (error) {
    if (error instanceof ReportDomainError) return domainErrorResponse(error);
    return internalErrorResponse("report_unhandled_error", error, "Không thể xử lý báo cáo.");
  }
}
