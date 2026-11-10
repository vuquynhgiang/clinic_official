import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { OcrAllEnginesFailedError } from "@/server/inventory/ocr/fallback-ocr-engine";
import { describeOcrError } from "@/server/inventory/ocr/ocr-errors";
import { OCR_ALLOWED_CONTENT_TYPES, OCR_MAX_IMAGE_BYTES } from "@/server/inventory/ocr/ocr-schema";
import { buildOcrProposal, OCR_STRATEGIES, OcrConfigurationError, resolveOcrEngine, type OcrStrategy } from "@/server/inventory/ocr/ocr-receipt-service";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

async function postHandler(request: Request) {
  try {
    if (!(await getCurrentDoctor())) return errorResponse("UNAUTHORIZED", "Phiên đăng nhập đã hết hạn.", 401);
    let form: FormData;
    try { form = await request.formData(); } catch { return errorResponse("VALIDATION_ERROR", "Dữ liệu tải lên không hợp lệ.", 400); }
    const image = form.get("image");
    if (!(image instanceof File)) return errorResponse("VALIDATION_ERROR", "Thiếu ảnh hóa đơn.", 400);
    if (!(OCR_ALLOWED_CONTENT_TYPES as readonly string[]).includes(image.type)) return errorResponse("VALIDATION_ERROR", "Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.", 400);
    if (image.size === 0 || image.size > OCR_MAX_IMAGE_BYTES) return errorResponse("VALIDATION_ERROR", "Ảnh phải nhỏ hơn 8MB.", 400);
    const requested = form.get("strategy") ?? "auto";
    if (typeof requested !== "string" || !(OCR_STRATEGIES as readonly string[]).includes(requested)) return errorResponse("VALIDATION_ERROR", "Chiến lược đọc ảnh không hợp lệ.", 400);
    const strategy = requested as OcrStrategy;

    const proposal = await buildOcrProposal(getPrismaClient(), resolveOcrEngine(strategy), Buffer.from(await image.arrayBuffer()), image.type, strategy);
    return Response.json({ proposal });
  } catch (error) {
    if (error instanceof OcrConfigurationError) return errorResponse("OCR_NOT_CONFIGURED", error.message, 503);
    if (error instanceof OcrAllEnginesFailedError) {
      return errorResponse("OCR_PROVIDER_ERROR", `Không đọc được hóa đơn: ${error.attempts.map((attempt) => `${attempt.engine} — ${attempt.reason}`).join("; ")}.`, 502);
    }
    const described = describeOcrError(error);
    if (described) {
      console.error("inventory_receipt_ocr_provider_error", { message: (error as Error).message?.slice(0, 300) });
      return errorResponse("OCR_PROVIDER_ERROR", `Không đọc được hóa đơn: ${described}.`, 502);
    }
    return internalErrorResponse("inventory_receipt_ocr_unhandled_error", error, "Không thể đọc hóa đơn từ ảnh.");
  }
}

export const POST = guardRoute("stock.receive", postHandler, { redactCost: true });
