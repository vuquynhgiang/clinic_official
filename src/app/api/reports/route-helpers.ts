import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { ReportDomainError } from "@/server/reports/domain/report-errors";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export async function withReportActor(handler: (actor: { id: string }) => Promise<Response>): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try { return await handler({ id: doctor.id }); }
  catch (error) {
    if (error instanceof ReportDomainError) return domainErrorResponse(error);
    return internalErrorResponse("report_unhandled_error", error, "Không thể xử lý báo cáo.");
  }
}
