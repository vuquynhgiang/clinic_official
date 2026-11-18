/**
 * Ảnh thuốc thu nhỏ (khoảng 100 x 100, vài KB) gửi kèm từng dòng toa để bệnh nhân nhận ra thuốc bằng hình dạng và màu sắc.
 * Mỗi sự kiện chỉ được nặng tối đa 64 KB, nên có hạn mức tổng cho các ảnh trong một toa: hết hạn mức thì các thuốc còn lại để trống ảnh (app hiện biểu tượng mặc định).
 */
export const MAX_THUMBNAIL_BYTES = 8 * 1024; // một ảnh quá lớn thì bỏ qua, không gửi
export const MAX_THUMBNAILS_BUDGET = 36 * 1024; // tổng độ dài chuỗi ảnh (base64) của một toa
export const MAX_IMAGES_PER_MEDICINE = 4;

/** Các tệp ảnh thu nhỏ của một thuốc, ảnh mặc định đứng đầu. */
export type ThumbnailCandidate = { medicineId: string; keys: string[] };
type ReadFile = (key: string) => Promise<Buffer | null>;

async function toDataUri(key: string, read: ReadFile): Promise<string | null> {
  let body: Buffer | null = null;
  try { body = await read(key); } catch { body = null; }
  if (!body || body.length === 0 || body.length > MAX_THUMBNAIL_BYTES) return null;
  return `data:image/jpeg;base64,${body.toString("base64")}`;
}

/**
 * Chọn ảnh theo hạn mức chung của toa: vòng một lấy ảnh đầu (mặc định) của từng thuốc theo thứ tự thuốc xuất hiện, để thuốc nào cũng có ảnh trước;
 * vòng hai mới thêm các ảnh còn lại (tối đa `MAX_IMAGES_PER_MEDICINE` mỗi thuốc) cho tới khi hết hạn mức. Trả về data URI JPEG theo mã thuốc, ảnh đầu là ảnh mặc định.
 * Lỗi đọc tệp chỉ làm ảnh đó bị bỏ qua.
 */
export async function pickThumbnails(candidates: ThumbnailCandidate[], read: ReadFile, budget = MAX_THUMBNAILS_BUDGET): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  const remaining = new Map<string, string[]>();
  for (const { medicineId, keys } of candidates) if (!remaining.has(medicineId)) remaining.set(medicineId, [...keys]);
  let used = 0;
  /** Lấy ảnh đọc được kế tiếp của thuốc; false nếu thuốc hết ảnh hoặc hết hạn mức. */
  const takeNext = async (medicineId: string): Promise<boolean> => {
    const keys = remaining.get(medicineId) ?? [];
    while (keys.length > 0) {
      const uri = await toDataUri(keys.shift() as string, read);
      if (!uri) continue;
      if (used + uri.length > budget) return false;
      used += uri.length;
      result.set(medicineId, [...(result.get(medicineId) ?? []), uri]);
      return true;
    }
    return false;
  };
  for (const medicineId of remaining.keys()) await takeNext(medicineId);
  for (let round = 1; round < MAX_IMAGES_PER_MEDICINE; round += 1) {
    for (const medicineId of remaining.keys()) if (result.has(medicineId)) await takeNext(medicineId);
  }
  return result;
}
