import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { resolveAssistantActor } from "@/server/assistant/domain/permissions";
import { confirmDraft } from "@/server/assistant/application/draft-service";
import { DomainError, domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

/** Người dùng xác nhận nháp: đường ghi kho duy nhất của trợ lý. Bắt buộc `Idempotency-Key`; gửi lặp cùng khóa trả lại kết quả cũ. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const key = request.headers.get("idempotency-key")?.trim() ?? "";
    const result = await confirmDraft({ actor: resolveAssistantActor(doctor), prisma: getPrismaClient(), now: new Date() }, (await params).id, key);
    return Response.json({ draft: result.draft }, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    // Lỗi nghiệp vụ của trợ lý, phiếu nhập và phiếu kho đều kế thừa DomainError, dùng chung mã trạng thái.
    if (error instanceof DomainError) return domainErrorResponse(error);
    return internalErrorResponse("assistant_draft_confirm_unhandled_error", error, "Không thể xác nhận phiếu.");
  }
}
