import { z } from "zod";
import { createDomainErrorClass } from "@/server/shared/domain-error";

export const PAYMENT_METHODS = ["CASH", "TRANSFER", "CARD"] as const;
export type PaymentMethodValue = (typeof PAYMENT_METHODS)[number];

export class PaymentDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT">("PaymentDomainError") {}

const IdSchema = z.string().uuid("Mã lượt khám không hợp lệ.");
const MAX_AMOUNT = 2_147_483_647;
/** `amount` bỏ trống = thu đủ phần còn phải thu. Thu thấp hơn lần đầu cần `leaveDebt` (xác nhận ghi nợ phần còn lại); 0 đồng là ghi nợ toàn bộ, bắt buộc `note` và không có `method`. */
const CollectSchema = z.object({
  method: z.enum(PAYMENT_METHODS, { message: "Chọn hình thức thanh toán." }).optional(),
  amount: z.number().int("Số tiền phải là số nguyên.").min(0, "Số tiền không hợp lệ.").max(MAX_AMOUNT, "Số tiền quá lớn.").optional(),
  leaveDebt: z.boolean().optional(),
  note: z.string().trim().max(500, "Ghi chú tối đa 500 ký tự.").optional(),
}).strict();
const VoidSchema = z.object({
  reason: z.string().trim().min(1, "Nhập lý do hủy khoản thu.").max(500, "Lý do tối đa 500 ký tự."),
  paymentId: z.string().uuid("Mã khoản thu không hợp lệ.").optional(),
}).strict();

function parse<T>(schema: z.ZodType<T>, input: unknown, fallback: string): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new PaymentDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? fallback);
  return result.data;
}
export const parsePaymentVisitId = (input: unknown) => parse(IdSchema, input, "Mã lượt khám không hợp lệ.");
export const parseCollectInput = (input: unknown) => parse(CollectSchema, input ?? {}, "Thông tin thanh toán không hợp lệ.");
export const parseVoidInput = (input: unknown) => parse(VoidSchema, input ?? {}, "Thông tin hủy khoản thu không hợp lệ.");

export function parsePaymentKey(key: string | null | undefined): string {
  const value = key?.trim();
  if (!value) throw new PaymentDomainError("VALIDATION_ERROR", "Thiếu khóa idempotency cho thao tác thanh toán.");
  if (value.length > 100) throw new PaymentDomainError("VALIDATION_ERROR", "Khóa idempotency tối đa 100 ký tự.");
  return value;
}
