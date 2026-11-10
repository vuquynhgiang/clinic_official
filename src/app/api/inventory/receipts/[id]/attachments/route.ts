import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { OCR_ALLOWED_CONTENT_TYPES, OCR_MAX_IMAGE_BYTES } from "@/server/inventory/ocr/ocr-schema";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { getFileStorage } from "@/server/storage";
import { generateThumbnail, thumbnailStorageKey } from "@/server/storage/thumbnail";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";
const MAX_COUNT = 5;

function errorResponse(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

/** Lưu ảnh hóa đơn gốc làm chứng từ của phiếu nhập (mọi trạng thái phiếu). */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }) {
  const stored: string[] = [];
  try {
    const doctor = await getCurrentDoctor();
    if (!doctor) return errorResponse("UNAUTHORIZED", "Phiên đăng nhập đã hết hạn.", 401);
    const { id } = await context.params;
    const prisma = getPrismaClient();
    if (!(await prisma.inventoryReceipt.findUnique({ where: { id }, select: { id: true } }))) return errorResponse("NOT_FOUND", "Không tìm thấy phiếu nhập kho.", 404);
    if ((await prisma.inventoryReceiptAttachment.count({ where: { receiptId: id } })) >= MAX_COUNT) return errorResponse("VALIDATION_ERROR", `Mỗi phiếu nhập chỉ được tối đa ${MAX_COUNT} chứng từ.`, 400);
    let file: FormDataEntryValue | null;
    try { file = (await request.formData()).get("file"); } catch { return errorResponse("VALIDATION_ERROR", "Dữ liệu tải lên không hợp lệ.", 400); }
    if (!(file instanceof File) || !(OCR_ALLOWED_CONTENT_TYPES as readonly string[]).includes(file.type)) return errorResponse("VALIDATION_ERROR", "Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.", 400);
    if (file.size === 0 || file.size > OCR_MAX_IMAGE_BYTES) return errorResponse("VALIDATION_ERROR", "Ảnh phải nhỏ hơn 8MB.", 400);

    const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
    const storageKey = `receipts/${id}/attachment-${Date.now()}-${crypto.randomUUID()}.${extension}`;
    const storage = getFileStorage();
    const body = Buffer.from(await file.arrayBuffer());
    await storage.put({ key: storageKey, body, contentType: file.type });
    stored.push(storageKey);
    const thumbnail = await generateThumbnail(body, file.type);
    const thumbnailKey = thumbnail ? thumbnailStorageKey(storageKey) : null;
    if (thumbnail && thumbnailKey) { await storage.put({ key: thumbnailKey, body: thumbnail.body, contentType: thumbnail.contentType }); stored.push(thumbnailKey); }
    const item = await prisma.inventoryReceiptAttachment.create({ data: { receiptId: id, storageKey, thumbnailKey, fileName: file.name.slice(0, 255), contentType: file.type, size: file.size, uploadedBy: doctor.id } });
    return Response.json({ item: { id: item.id, fileName: item.fileName, contentType: item.contentType, size: item.size, url: `/api/inventory/receipts/${id}/attachments/${item.id}` } }, { status: 201 });
  } catch (error) {
    // Không để lại file mồ côi trong storage khi ghi DB thất bại.
    await Promise.all(stored.map((key) => getFileStorage().delete(key).catch(() => undefined)));
    return internalErrorResponse("inventory_receipt_attachment_create_unhandled_error", error, "Không thể lưu chứng từ phiếu nhập.");
  }
}

export const POST = guardRoute("stock.receive", postHandler, { redactCost: true });
