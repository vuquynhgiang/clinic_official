import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { AssistantDomainError, resolveAssistantActor } from "@/server/assistant/domain/permissions";
import { cancelDraft } from "@/server/assistant/application/draft-service";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    return Response.json({ draft: await cancelDraft({ actor: resolveAssistantActor(doctor), prisma: getPrismaClient(), now: new Date() }, (await params).id) });
  } catch (error) {
    if (error instanceof AssistantDomainError) return domainErrorResponse(error);
    return internalErrorResponse("assistant_draft_cancel_unhandled_error", error, "Không thể hủy phiếu nháp.");
  }
}
