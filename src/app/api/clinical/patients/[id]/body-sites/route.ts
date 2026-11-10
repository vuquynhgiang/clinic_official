import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { getPatientBodySiteHistory } from "@/server/clinical/application/visit-service";
import { VisitDomainError } from "@/server/clinical/domain/visit-command";
import { getPrismaClient } from "@/server/db/prisma";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { bodySiteLabel } from "@/shared/body-regions";
import { clinicToday, dateToDateOnly } from "@/shared/clinic-date";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

const DAY_MS = 24 * 60 * 60 * 1000;
const DIAGNOSIS_SNIPPET = 160;

/** Lịch sử theo từng vị trí cơ thể của một bệnh nhân: số lần, lần gần nhất, cách đây bao nhiêu ngày (theo ngày phòng khám). */
async function getHandler(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!(await getCurrentDoctor())) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const excludeVisitId = new URL(request.url).searchParams.get("excludeVisitId") ?? undefined;
    const history = await getPatientBodySiteHistory((await context.params).id, new PrismaVisitRepository(getPrismaClient()), { excludeVisitId });
    const clinicDate = clinicToday();
    const todayMs = Date.parse(`${clinicDate}T00:00:00.000Z`);
    return Response.json({
      clinicDate,
      items: history.map((item) => ({
        regionCode: item.regionCode,
        side: item.side,
        label: bodySiteLabel(item),
        count: item.count,
        lastVisitDate: dateToDateOnly(item.lastVisitDate),
        daysSinceLast: Math.max(0, Math.round((todayMs - item.lastVisitDate.getTime()) / DAY_MS)),
        visits: item.visits.map((visit) => ({
          visitId: visit.visitId,
          visitCode: visit.visitCode,
          visitDate: dateToDateOnly(visit.visitDate),
          status: visit.status,
          diagnosis: visit.diagnosis.length > DIAGNOSIS_SNIPPET ? `${visit.diagnosis.slice(0, DIAGNOSIS_SNIPPET)}…` : visit.diagnosis,
        })),
      })),
    });
  } catch (error) {
    if (error instanceof VisitDomainError) return domainErrorResponse(error);
    return internalErrorResponse("clinical_patient_body_sites_unhandled_error", error, "Không thể tải lịch sử vị trí cơ thể.");
  }
}

export const GET = guardRoute("visit.clinical.view", getHandler);
