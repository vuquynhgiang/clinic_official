import { z } from "zod";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { servicePrintSchema } from "@/shared/paraclinical-print";

export class ParaclinicalDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT">("ParaclinicalDomainError") {}

const MAX_PRICE = 2_147_483_647;
const IdSchema = z.string().uuid("Mã không hợp lệ.");
const price = z.number({ message: "Giá không hợp lệ." }).int("Giá phải là số nguyên.").min(0, "Giá không được âm.").max(MAX_PRICE, "Giá quá lớn.");

const ServiceCreateSchema = z.object({
  code: z.string().trim().min(1, "Nhập mã dịch vụ.").max(30, "Mã tối đa 30 ký tự.").regex(/^[A-Za-z0-9._-]+$/, "Mã chỉ gồm chữ không dấu, số, dấu chấm, gạch ngang và gạch dưới.").transform((value) => value.toUpperCase()),
  name: z.string().trim().min(1, "Nhập tên dịch vụ.").max(200, "Tên tối đa 200 ký tự."),
  price,
  description: z.string().trim().max(5000, "Mô tả tối đa 5000 ký tự.").optional(),
  defaultConclusion: z.string().trim().max(1000, "Kết luận mặc định tối đa 1000 ký tự.").optional(),
  printConfig: servicePrintSchema.nullable().optional(),
}).strict();
/** Mã dịch vụ không đổi sau khi tạo (chỉ định cũ đã chụp lại mã và tên). */
const ServiceUpdateSchema = z.object({
  name: z.string().trim().min(1, "Nhập tên dịch vụ.").max(200, "Tên tối đa 200 ký tự.").optional(),
  price: price.optional(),
  description: z.string().trim().max(5000, "Mô tả tối đa 5000 ký tự.").optional(),
  defaultConclusion: z.string().trim().max(1000, "Kết luận mặc định tối đa 1000 ký tự.").optional(),
  printConfig: servicePrintSchema.nullable().optional(),
  active: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Không có gì để cập nhật.");
const OrderSchema = z.object({
  serviceId: IdSchema,
  clinicalNote: z.preprocess((value) => (value === null || value === undefined ? "" : value), z.string().trim().max(500, "Ghi chú tối đa 500 ký tự.")).default(""),
}).strict();
/** Kết quả: kết luận bắt buộc (`resultText`); mô tả tổn thương tùy chọn. */
const ResultSchema = z.object({
  resultText: z.string().trim().min(1, "Nhập kết luận.").max(5000, "Kết luận tối đa 5000 ký tự."),
  resultDescription: z.preprocess((value) => (value === null || value === undefined ? "" : value), z.string().trim().max(10000, "Mô tả tối đa 10000 ký tự.")).default(""),
}).strict();
const CancelSchema = z.object({ reason: z.string().trim().min(1, "Nhập lý do hủy chỉ định.").max(500, "Lý do tối đa 500 ký tự.") }).strict();

function parse<T>(schema: z.ZodType<T>, input: unknown, fallback: string): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new ParaclinicalDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? fallback);
  return result.data;
}
export const parseParaclinicalId = (input: unknown) => parse(IdSchema, input, "Mã không hợp lệ.");
export const parseServiceCreate = (input: unknown) => parse(ServiceCreateSchema, input ?? {}, "Thông tin dịch vụ không hợp lệ.");
export const parseServiceUpdate = (input: unknown) => parse(ServiceUpdateSchema, input ?? {}, "Thông tin dịch vụ không hợp lệ.");
export const parseOrderInput = (input: unknown) => parse(OrderSchema, input ?? {}, "Chọn dịch vụ cần chỉ định.");
export const parseResultInput = (input: unknown) => parse(ResultSchema, input ?? {}, "Kết quả không hợp lệ.");
export const parseCancelInput = (input: unknown) => parse(CancelSchema, input ?? {}, "Lý do hủy không hợp lệ.");

export function parseParaclinicalKey(key: string | null | undefined): string {
  const value = key?.trim();
  if (!value) throw new ParaclinicalDomainError("VALIDATION_ERROR", "Thiếu khóa idempotency.");
  if (value.length > 100) throw new ParaclinicalDomainError("VALIDATION_ERROR", "Khóa idempotency tối đa 100 ký tự.");
  return value;
}
