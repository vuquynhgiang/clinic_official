import { assistantActorFor } from "@/server/authz/assistant-actor";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { confirmDraft } from "@/server/assistant/application/draft-service";
import { DomainError, domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Người dùng xác nhận nháp: đường ghi kho duy nhất của trợ lý. Bắt buộc `Idempotency-Key`; gửi lặp cùng khóa trả lại kết quả cũ. */
async function postHandler(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const key = request.headers.get("idempotency-key")?.trim() ?? "";
    const result = await confirmDraft({ actor: await assistantActorFor(doctor), prisma: getPrismaClient(), now: new Date() }, (await params).id, key);
    return Response.json({ draft: result.draft }, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    // Lỗi nghiệp vụ của trợ lý, phiếu nhập và phiếu kho đều kế thừa DomainError, dùng chung mã trạng thái.
    if (error instanceof DomainError) return domainErrorResponse(error);
    return internalErrorResponse("assistant_draft_confirm_unhandled_error", error, "Không thể xác nhận phiếu.");
  }
}

export const POST = guardRoute("assistant.use", postHandler);
