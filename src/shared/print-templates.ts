import { z } from "zod";

/** Các loại phiếu in có mẫu cấu hình được. */
export const PRINT_DOC_TYPES = ["VISIT", "CLS_RESULT", "CLS_ORDER", "PRESCRIPTION", "RECEIPT"] as const;
export type PrintDocType = (typeof PRINT_DOC_TYPES)[number];
export const PRINT_DOC_LABEL: Record<PrintDocType, string> = {
  VISIT: "Phiếu khám", CLS_RESULT: "Kết quả cận lâm sàng", CLS_ORDER: "Phiếu chỉ định cận lâm sàng", PRESCRIPTION: "Đơn thuốc", RECEIPT: "Phiếu thu",
};

/** Trường thông tin bệnh nhân và phiếu có thể bật tắt, đổi thứ tự. `wide`: chiếm cả hàng. */
export const PATIENT_FIELDS = {
  fullName: { label: "Họ tên", wide: false },
  gender: { label: "Giới tính", wide: false },
  birthYear: { label: "Năm sinh", wide: false },
  birthDate: { label: "Ngày sinh", wide: false },
  patientCode: { label: "Mã hồ sơ", wide: false },
  phone: { label: "Số điện thoại", wide: false },
  address: { label: "Địa chỉ", wide: true },
  visitCode: { label: "Mã phiếu khám", wide: false },
  visitDate: { label: "Ngày khám", wide: false },
  diagnosis: { label: "Chẩn đoán", wide: true },
} as const;
export type PatientFieldKey = keyof typeof PATIENT_FIELDS;
export const PATIENT_FIELD_KEYS = Object.keys(PATIENT_FIELDS) as PatientFieldKey[];

/** Người ký cuối phiếu; tên lấy từ dữ liệu thật (người khám, người ghi kết quả, người thu tiền...). */
export const SIGNERS = {
  TREATING_DOCTOR: { label: "Bác sĩ điều trị", hint: "Người tạo phiếu khám" },
  SPECIALIST: { label: "Bác sĩ chuyên khoa", hint: "Người ghi hoặc sửa kết quả gần nhất" },
  CASHIER: { label: "Người thu tiền", hint: "Người nhận khoản thu" },
  PATIENT: { label: "Người bệnh", hint: "Tên bệnh nhân" },
  PRINTER: { label: "Người lập phiếu", hint: "Tài khoản đang in" },
} as const;
export type SignerKey = keyof typeof SIGNERS;

export const PAPER_SIZES = ["A4", "A5"] as const;
export const FONT_SIZES = ["SMALL", "NORMAL", "LARGE"] as const;
export const FONT_SIZE_LABEL = { SMALL: "Nhỏ", NORMAL: "Vừa", LARGE: "Lớn" } as const;

export type PrintSigner = { key: SignerKey; label: string };
export type PrintTemplate = { paper: (typeof PAPER_SIZES)[number]; fontSize: (typeof FONT_SIZES)[number]; showQr: boolean; patientFields: PatientFieldKey[]; signers: PrintSigner[] };

type DocDefinition = { fields: readonly PatientFieldKey[]; signers: readonly SignerKey[]; default: PrintTemplate };
const ALL_FIELDS = PATIENT_FIELD_KEYS;
const WITHOUT_DIAGNOSIS = PATIENT_FIELD_KEYS.filter((key) => key !== "diagnosis");

/** Mặc định giữ đúng nội dung phiếu trước khi có cấu hình. */
export const PRINT_DOCS: Record<PrintDocType, DocDefinition> = {
  VISIT: {
    fields: ALL_FIELDS, signers: ["TREATING_DOCTOR", "PRINTER", "PATIENT"],
    default: { paper: "A4", fontSize: "NORMAL", showQr: false, patientFields: ["fullName", "gender", "birthYear", "address", "phone", "diagnosis"], signers: [{ key: "PRINTER", label: "BÁC SĨ SIÊU ÂM" }] },
  },
  // Người ký kết quả có thể không có quyền xem chẩn đoán nên phiếu kết quả không cho in chẩn đoán.
  CLS_RESULT: {
    fields: WITHOUT_DIAGNOSIS, signers: ["SPECIALIST", "TREATING_DOCTOR", "PATIENT"],
    default: { paper: "A4", fontSize: "NORMAL", showQr: false, patientFields: ["fullName", "gender", "birthYear", "patientCode", "phone"], signers: [{ key: "SPECIALIST", label: "BÁC SĨ CHUYÊN KHOA" }] },
  },
  CLS_ORDER: {
    fields: ALL_FIELDS, signers: ["TREATING_DOCTOR", "PRINTER", "PATIENT"],
    default: { paper: "A4", fontSize: "NORMAL", showQr: false, patientFields: ["fullName", "patientCode", "visitCode", "diagnosis"], signers: [{ key: "TREATING_DOCTOR", label: "Bác sĩ chỉ định" }] },
  },
  PRESCRIPTION: {
    fields: ALL_FIELDS, signers: ["TREATING_DOCTOR", "PRINTER", "PATIENT"],
    default: { paper: "A4", fontSize: "NORMAL", showQr: false, patientFields: ["patientCode", "visitDate", "fullName", "gender", "birthDate", "phone", "address", "diagnosis"], signers: [{ key: "TREATING_DOCTOR", label: "Bác sĩ khám" }] },
  },
  RECEIPT: {
    fields: WITHOUT_DIAGNOSIS, signers: ["CASHIER", "PATIENT", "PRINTER"],
    default: { paper: "A4", fontSize: "NORMAL", showQr: false, patientFields: ["fullName", "patientCode", "visitCode"], signers: [{ key: "CASHIER", label: "Người thu tiền" }] },
  },
};

export const isPrintDocType = (value: string): value is PrintDocType => (PRINT_DOC_TYPES as readonly string[]).includes(value);
export const defaultPrintTemplate = (docType: PrintDocType): PrintTemplate => structuredClone(PRINT_DOCS[docType].default);

const MAX_SIGNERS = 4;

/** Kiểm tra cấu hình của một loại phiếu: chỉ nhận trường và người ký mà loại phiếu đó hỗ trợ, không trùng lặp. */
/** Danh sách người ký hợp lệ của một loại phiếu (dùng cho mẫu in và cho cấu hình riêng từng dịch vụ cận lâm sàng). */
export function signersSchema(docType: PrintDocType) {
  const definition = PRINT_DOCS[docType];
  return z.array(z.object({
    key: z.enum(Object.keys(SIGNERS) as [SignerKey, ...SignerKey[]], { message: "Người ký không hợp lệ." }),
    label: z.string().trim().min(1, "Nhập chức danh người ký.").max(60, "Chức danh tối đa 60 ký tự."),
  }).strict()).max(MAX_SIGNERS, `Tối đa ${MAX_SIGNERS} người ký.`).superRefine((signers, context) => {
    if (new Set(signers.map((signer) => signer.key)).size !== signers.length) context.addIssue({ code: "custom", message: "Người ký bị trùng." });
    for (const signer of signers) if (!definition.signers.includes(signer.key)) context.addIssue({ code: "custom", message: `${PRINT_DOC_LABEL[docType]} không có người ký “${SIGNERS[signer.key].label}”.` });
  });
}

export function printTemplateSchema(docType: PrintDocType) {
  const definition = PRINT_DOCS[docType];
  return z.object({
    paper: z.enum(PAPER_SIZES, { message: "Khổ giấy không hợp lệ." }),
    fontSize: z.enum(FONT_SIZES, { message: "Cỡ chữ không hợp lệ." }),
    // In mã QR theo mã phiếu ở góc phải đầu phiếu; cấu hình lưu trước khi có tùy chọn này coi như tắt.
    showQr: z.boolean().default(false),
    patientFields: z.array(z.enum(PATIENT_FIELD_KEYS as [PatientFieldKey, ...PatientFieldKey[]], { message: "Trường thông tin không hợp lệ." })).max(PATIENT_FIELD_KEYS.length, "Quá nhiều trường."),
    signers: signersSchema(docType),
  }).strict().superRefine((value, context) => {
    if (new Set(value.patientFields).size !== value.patientFields.length) context.addIssue({ code: "custom", message: "Trường thông tin bị trùng." });
    for (const field of value.patientFields) if (!definition.fields.includes(field)) context.addIssue({ code: "custom", message: `${PRINT_DOC_LABEL[docType]} không in được trường “${PATIENT_FIELDS[field].label}”.` });
  });
}

/** Cấu hình đã lưu hợp lệ thì dùng, thiếu hoặc hỏng thì rơi về mặc định (phiếu in không bao giờ vỡ vì cấu hình). */
export function resolvePrintTemplate(docType: PrintDocType, stored: unknown): PrintTemplate {
  if (stored === null || stored === undefined) return defaultPrintTemplate(docType);
  const parsed = printTemplateSchema(docType).safeParse(stored);
  return parsed.success ? parsed.data : defaultPrintTemplate(docType);
}
