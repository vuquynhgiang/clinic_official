import { assistantActorFor } from "@/server/authz/assistant-actor";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { AssistantDomainError } from "@/server/assistant/domain/permissions";
import { takeRateLimitSlot } from "@/server/assistant/application/rate-limit";
import { saveAssistantUpload } from "@/server/assistant/application/upload-service";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Tải ảnh chứng từ cho trợ lý. Trả `{ id, fileName }` để gửi kèm tin nhắn chat. */
async function postHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  const limit = Number(process.env.ASSISTANT_RATE_LIMIT_PER_MINUTE) || 20;
  if (!takeRateLimitSlot(`upload:${doctor.id}`, limit)) return Response.json({ error: { code: "RATE_LIMITED", message: "Bạn tải lên quá nhanh, thử lại sau ít phút." } }, { status: 429 });
  try {
    let form: FormData;
    try { form = await request.formData(); } catch { return Response.json({ error: { code: "VALIDATION_ERROR", message: "Dữ liệu tải lên không hợp lệ." } }, { status: 400 }); }
    const file = form.get("file");
    if (!(file instanceof File)) return Response.json({ error: { code: "VALIDATION_ERROR", message: "Thiếu tệp đính kèm." } }, { status: 400 });
    const saved = await saveAssistantUpload({ actor: await assistantActorFor(doctor), prisma: getPrismaClient(), now: new Date() }, { name: file.name, type: file.type, bytes: Buffer.from(await file.arrayBuffer()) });
    return Response.json(saved, { status: 201 });
  } catch (error) {
    if (error instanceof AssistantDomainError) return domainErrorResponse(error);
    return internalErrorResponse("assistant_upload_unhandled_error", error, "Không thể tải tệp lên.");
  }
}

export const POST = guardRoute("assistant.use", postHandler);
