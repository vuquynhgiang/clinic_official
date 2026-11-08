import { randomUUID } from "node:crypto";
import { OCR_ALLOWED_CONTENT_TYPES, OCR_MAX_IMAGE_BYTES } from "@/server/inventory/ocr/ocr-schema";
import { getFileStorage } from "@/server/storage";
import type { ToolContext } from "../domain/assistant-types";
import { AssistantDomainError, assertPermission } from "../domain/permissions";

const DEFAULT_UPLOAD_TTL_HOURS = 24;
const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Kiểm tra MIME thật bằng chữ ký đầu file, không tin `file.type` do trình duyệt gửi. */
function sniffImageType(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

/** Lưu ảnh chứng từ người dùng gửi cho trợ lý (ngoài thư mục public, đổi tên, có hạn xóa). */
export async function saveAssistantUpload(ctx: Pick<ToolContext, "actor" | "prisma" | "now">, file: { name: string; type: string; bytes: Buffer }) {
  assertPermission(ctx.actor, "receipt.draft.create");
  if (!(OCR_ALLOWED_CONTENT_TYPES as readonly string[]).includes(file.type)) throw new AssistantDomainError("VALIDATION_ERROR", "Hiện chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.");
  const maxBytes = (Number(process.env.ASSISTANT_UPLOAD_MAX_MB) || 0) * 1024 * 1024 || OCR_MAX_IMAGE_BYTES;
  if (file.bytes.length === 0 || file.bytes.length > Math.min(maxBytes, OCR_MAX_IMAGE_BYTES)) throw new AssistantDomainError("VALIDATION_ERROR", "Ảnh phải nhỏ hơn 8MB.");
  const sniffed = sniffImageType(file.bytes);
  if (!sniffed || sniffed !== file.type) throw new AssistantDomainError("VALIDATION_ERROR", "Nội dung tệp không phải ảnh JPEG, PNG hoặc WebP hợp lệ.");
  const id = randomUUID();
  const storageKey = `assistant/${ctx.actor.doctorId}/${id}.${EXTENSIONS[sniffed]}`;
  await getFileStorage().put({ key: storageKey, body: file.bytes, contentType: sniffed });
  const ttlHours = Number(process.env.ASSISTANT_DRAFT_TTL_HOURS) || DEFAULT_UPLOAD_TTL_HOURS;
  const row = await ctx.prisma.assistantUpload.create({
    data: { id, doctorId: ctx.actor.doctorId, fileName: file.name.replace(/[\u0000-\u001f/\\]/g, "_").slice(0, 200) || "chung-tu", mimeType: sniffed, size: file.bytes.length, storageKey, expiresAt: new Date(ctx.now.getTime() + ttlHours * 3_600_000) },
  });
  return { id: row.id, fileName: row.fileName };
}
