import { z } from "zod";
import { signersSchema, type PrintSigner } from "./print-templates";

/** Bố cục phần mô tả và ảnh trên phiếu kết quả của một dịch vụ cận lâm sàng. */
export const RESULT_LAYOUTS = ["TWO_COLUMN", "IMAGES_BELOW", "TEXT_ONLY"] as const;
export type ResultLayout = (typeof RESULT_LAYOUTS)[number];
export const RESULT_LAYOUT_LABEL: Record<ResultLayout, { label: string; hint: string }> = {
  TWO_COLUMN: { label: "Mô tả và ảnh hai cột", hint: "Mô tả bên trái, ảnh bên phải (siêu âm)." },
  IMAGES_BELOW: { label: "Mô tả rồi ảnh bên dưới", hint: "Mô tả trải cả chiều ngang, ảnh lớn bên dưới (X-quang, nội soi)." },
  TEXT_ONLY: { label: "Chỉ văn bản", hint: "Không in ảnh (điện tim, thăm dò chức năng...)." },
};

export type ServicePrintConfig = { layout: ResultLayout; title: string; maxImages: number | null; signers: PrintSigner[] | null };
export const DEFAULT_SERVICE_PRINT: ServicePrintConfig = { layout: "TWO_COLUMN", title: "", maxImages: null, signers: null };
export const MAX_IMAGES_LIMIT = 12;

/** Cấu hình in riêng của dịch vụ. `title` trống thì dùng "KẾT QUẢ + tên dịch vụ"; `maxImages` rỗng là in hết; `signers` rỗng là dùng người ký của mẫu phiếu kết quả. */
export const servicePrintSchema = z.object({
  layout: z.enum(RESULT_LAYOUTS, { message: "Bố cục không hợp lệ." }),
  title: z.string().trim().max(200, "Tiêu đề tối đa 200 ký tự."),
  maxImages: z.number().int("Số ảnh phải là số nguyên.").min(1, "Số ảnh tối thiểu là 1.").max(MAX_IMAGES_LIMIT, `Số ảnh tối đa là ${MAX_IMAGES_LIMIT}.`).nullable(),
  signers: signersSchema("CLS_RESULT").nullable(),
}).strict();

/** Cấu hình đã lưu hợp lệ thì dùng, thiếu hoặc hỏng thì mặc định (phiếu in không vỡ vì dữ liệu cũ). */
export function resolveServicePrint(stored: unknown): ServicePrintConfig {
  if (stored === null || stored === undefined) return { ...DEFAULT_SERVICE_PRINT };
  const parsed = servicePrintSchema.safeParse(stored);
  return parsed.success ? parsed.data : { ...DEFAULT_SERVICE_PRINT };
}
