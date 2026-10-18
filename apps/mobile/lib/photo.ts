import type { ImagePickerAsset } from "expo-image-picker";

const MIME_BY_EXT: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const ALLOWED = new Set(Object.values(MIME_BY_EXT));

/**
 * Server chỉ nhận JPG/PNG/WebP (kiểm tra theo Content-Type của file). Ảnh chọn từ thư viện iOS thường là
 * HEIC hoặc không có mimeType chuẩn nên bị từ chối — suy ra kiểu từ đuôi file thật, nếu vẫn không hợp lệ
 * thì gửi là JPEG (kết hợp với chế độ "Compatible" của picker để iOS đổi HEIC sang JPEG thật).
 */
export function toUploadPhoto(asset: ImagePickerAsset): { uri: string; name: string; type: string } {
  const ext = asset.uri.split("?")[0].split(".").pop()?.toLowerCase() ?? "";
  const type = MIME_BY_EXT[ext] ?? (asset.mimeType && ALLOWED.has(asset.mimeType) ? asset.mimeType : "image/jpeg");
  const extension = type === "image/jpeg" ? "jpg" : type.split("/")[1];
  const baseName = (asset.fileName ?? `photo-${Date.now()}`).replace(/\.[^.]+$/, "");
  return { uri: asset.uri, name: `${baseName}.${extension}`, type };
}
