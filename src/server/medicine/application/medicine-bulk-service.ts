import { createHash } from "node:crypto";
import { z } from "zod";
import { MedicineDomainError, MedicineInputSchema, type MedicineInput } from "../domain/medicine-command";
import type { MedicineRecord } from "./medicine-service";

/**
 * Thêm hàng loạt thuốc từ danh mục thuốc dùng chung (popup "Thêm từ danh mục quốc gia"): mỗi dòng là một thuốc đã liên kết
 * `nationalDrugId`, người dùng đã hoàn thiện đơn vị, quy đổi, giá. Quy tắc (chốt 29/11/2026):
 * - Giá mua, giá bán không bắt buộc (để trống = 0, cập nhật sau); có nhập thì giá bán không thấp hơn giá mua (như thêm từng thuốc).
 * - Lưu tất cả hoặc không gì cả: một dòng lỗi thì không ghi dòng nào, trả lỗi theo từng dòng để sửa trong ma trận.
 * - Không thêm trùng: cùng thuốc chuẩn hoặc cùng số đăng ký với thuốc đang có (kể cả đã ngừng) hay với dòng khác trong lô.
 * - Mã thuốc T000xx do database cấp lần lượt; idempotent theo khóa + nội dung.
 */
export const MAX_BULK_MEDICINES = 100;

export type BulkRowError = { index: number; message: string };
export interface MedicineBulkRepository {
  createMany(inputs: MedicineInput[], actorId: string, idempotencyKey: string, requestHash: string): Promise<{ items: MedicineRecord[]; replayed: boolean }>;
  /** Kết quả của lần gửi trước cùng khóa (null nếu chưa có); khác nội dung thì báo xung đột. */
  replayBulk(idempotencyKey: string, requestHash: string): Promise<MedicineRecord[] | null>;
  findByNationalOrRegistration(nationalDrugIds: string[], registrationNumbers: string[]): Promise<Array<{ code: string; name: string; nationalDrugId: string | null; registrationNumber: string | null }>>;
}

const BodySchema = z.object({ items: z.array(z.unknown()).min(1, "Chưa chọn thuốc nào.").max(MAX_BULK_MEDICINES, `Mỗi lần thêm tối đa ${MAX_BULK_MEDICINES} thuốc.`) });
const IdempotencyKeySchema = z.string().trim().min(8).max(100);

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`).join(",")}}`;
  return JSON.stringify(value ?? null);
}

const hashOf = (inputs: MedicineInput[]) => createHash("sha256").update(stable(inputs)).digest("hex");

export async function createMedicinesBulk(body: unknown, actorId: string, idempotencyKey: unknown, repository: MedicineBulkRepository): Promise<{ items: MedicineRecord[]; replayed: boolean }> {
  const key = IdempotencyKeySchema.safeParse(idempotencyKey);
  if (!key.success) throw new MedicineDomainError("VALIDATION_ERROR", "Thiếu header Idempotency-Key hợp lệ.");
  const parsedBody = BodySchema.safeParse(body);
  if (!parsedBody.success) throw new MedicineDomainError("VALIDATION_ERROR", parsedBody.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.");

  const errors: BulkRowError[] = [];
  const inputs: MedicineInput[] = [];
  parsedBody.data.items.forEach((raw, index) => {
    // Giá để trống = 0 (không bắt buộc khi thêm hàng loạt; chỉnh sau trong danh mục hoặc khi nhập kho).
    const item = raw && typeof raw === "object" ? { ...(raw as Record<string, unknown>) } : raw;
    if (item && typeof item === "object") for (const field of ["purchasePrice", "price"]) if ((item as Record<string, unknown>)[field] == null) (item as Record<string, unknown>)[field] = 0;
    const parsed = MedicineInputSchema.safeParse(item);
    if (!parsed.success) { errors.push({ index, message: parsed.error.issues[0]?.message ?? "Dữ liệu thuốc không hợp lệ." }); return; }
    if (!parsed.data.nationalDrugId) { errors.push({ index, message: "Thiếu liên kết danh mục thuốc quốc gia." }); return; }
    inputs[index] = { ...parsed.data, code: undefined }; // mã do hệ thống cấp
  });

  // Gửi lại cùng khóa + cùng nội dung: trả kết quả cũ trước khi kiểm tra trùng (các thuốc đó giờ đã "có trong danh mục").
  if (errors.length === 0) {
    const replay = await repository.replayBulk(key.data, hashOf(inputs));
    if (replay) return { items: replay, replayed: true };
  }

  // Trùng trong lô (cùng thuốc chuẩn, số đăng ký hoặc barcode).
  const seen = new Map<string, number>();
  inputs.forEach((input, index) => {
    if (!input) return;
    for (const token of [`n:${input.nationalDrugId}`, input.registrationNumber ? `r:${input.registrationNumber}` : null, input.barcode ? `b:${input.barcode}` : null]) {
      if (!token) continue;
      const earlier = seen.get(token);
      if (earlier !== undefined) { errors.push({ index, message: `Trùng với dòng ${earlier + 1} trong danh sách.` }); return; }
      seen.set(token, index);
    }
  });

  // Trùng với danh mục đang có (người khác có thể vừa thêm sau khi mở popup).
  const valid = inputs.filter(Boolean);
  const existing = await repository.findByNationalOrRegistration(
    valid.map((input) => input.nationalDrugId!),
    valid.flatMap((input) => (input.registrationNumber ? [input.registrationNumber] : [])),
  );
  inputs.forEach((input, index) => {
    if (!input) return;
    const hit = existing.find((item) => item.nationalDrugId === input.nationalDrugId || (input.registrationNumber && item.registrationNumber === input.registrationNumber));
    if (hit) errors.push({ index, message: `Đã có trong danh mục: ${hit.code} · ${hit.name}.` });
  });

  if (errors.length > 0) {
    const rows = [...new Map(errors.sort((a, b) => a.index - b.index).map((error) => [error.index, error])).values()];
    throw new MedicineDomainError("VALIDATION_ERROR", `${rows.length} dòng chưa hợp lệ, chưa lưu thuốc nào.`, { rows });
  }
  return repository.createMany(inputs, actorId, key.data, hashOf(inputs));
}
