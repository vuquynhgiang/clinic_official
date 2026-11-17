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

/** Khung ảnh: giữ nguyên tỉ lệ gốc (có viền trắng) hoặc cắt đều khung 4:3 cho các ảnh thẳng hàng. */
export const IMAGE_FITS = ["CONTAIN", "COVER"] as const;
export type ImageFit = (typeof IMAGE_FITS)[number];
export const IMAGE_FIT_LABEL: Record<ImageFit, string> = { CONTAIN: "Giữ nguyên tỉ lệ ảnh", COVER: "Cắt đều khung 4:3 cho thẳng hàng" };
export const MAX_IMAGES_PER_ROW = 4;

export type ServicePrintConfig = { layout: ResultLayout; title: string; maxImages: number | null; signers: PrintSigner[] | null; imagesPerRow: number | null; imageFit: ImageFit };
export const DEFAULT_SERVICE_PRINT: ServicePrintConfig = { layout: "TWO_COLUMN", title: "", maxImages: null, signers: null, imagesPerRow: null, imageFit: "CONTAIN" };

/** Số ảnh mỗi hàng khi chưa cấu hình: 1 ảnh thì 1 cột, từ 2 ảnh trở lên thì 2 cột (như trước đây). */
export const effectiveImagesPerRow = (config: Pick<ServicePrintConfig, "imagesPerRow">, imageCount: number) => config.imagesPerRow ?? (imageCount > 1 ? 2 : 1);
export const MAX_IMAGES_LIMIT = 12;

/** Cấu hình in riêng của dịch vụ. `title` trống thì dùng "KẾT QUẢ + tên dịch vụ"; `maxImages` rỗng là in hết; `signers` rỗng là dùng người ký của mẫu phiếu kết quả. */
export const servicePrintSchema = z.object({
  layout: z.enum(RESULT_LAYOUTS, { message: "Bố cục không hợp lệ." }),
  title: z.string().trim().max(200, "Tiêu đề tối đa 200 ký tự."),
  maxImages: z.number().int("Số ảnh phải là số nguyên.").min(1, "Số ảnh tối thiểu là 1.").max(MAX_IMAGES_LIMIT, `Số ảnh tối đa là ${MAX_IMAGES_LIMIT}.`).nullable(),
  signers: signersSchema("CLS_RESULT").nullable(),
  imagesPerRow: z.number().int().min(1, "Số ảnh mỗi hàng tối thiểu là 1.").max(MAX_IMAGES_PER_ROW, `Số ảnh mỗi hàng tối đa là ${MAX_IMAGES_PER_ROW}.`).nullable().default(null),
  imageFit: z.enum(IMAGE_FITS, { message: "Khung ảnh không hợp lệ." }).default("CONTAIN"),
}).strict();

/** Cấu hình đã lưu hợp lệ thì dùng, thiếu hoặc hỏng thì mặc định (phiếu in không vỡ vì dữ liệu cũ). */
export function resolveServicePrint(stored: unknown): ServicePrintConfig {
  if (stored === null || stored === undefined) return { ...DEFAULT_SERVICE_PRINT };
  const parsed = servicePrintSchema.safeParse(stored);
  return parsed.success ? parsed.data : { ...DEFAULT_SERVICE_PRINT };
}
