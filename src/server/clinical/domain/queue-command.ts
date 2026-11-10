import { createHash } from "node:crypto";
import { z } from "zod";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { isDateOnly } from "@/shared/clinic-date";

const IdSchema = z.string().uuid("Mã không hợp lệ.");

export const WalkInInputSchema = z.object({ patientId: IdSchema });
export const QueueFilterSchema = z.object({
  date: z.string().refine(isDateOnly, "Ngày không hợp lệ.").optional(),
});

export type WalkInInput = z.infer<typeof WalkInInputSchema>;
/** Các cột có thể kéo thả sắp xếp; cột Xong luôn theo giờ hoàn thành. */
export const REORDER_STATUSES = ["WAITING", "IN_PROGRESS", "IN_PARACLINICAL", "AWAITING_PAYMENT"] as const;
export type QueueReorderStatus = (typeof REORDER_STATUSES)[number];
const ReorderSchema = z.object({
  status: z.enum(REORDER_STATUSES, { message: "Cột không hợp lệ." }),
  ids: z.array(IdSchema).min(1, "Danh sách trống.").max(200, "Danh sách quá dài.").refine((ids) => new Set(ids).size === ids.length, "Danh sách có mã trùng."),
}).strict();
/** `DONE` và `AWAITING_PAYMENT` không lưu trong DB: suy ra từ lượt khám đã hoàn thành (Visit.status = CONFIRMED) và, khi quy trình có chặng Thu ngân, từ việc đã có khoản thu hay chưa. */
export type QueueDisplayStatus = "WAITING" | "IN_PROGRESS" | "IN_PARACLINICAL" | "AWAITING_PAYMENT" | "DONE" | "CANCELLED";
/** Chặng đang chạy của phòng khám: quyết định có suy ra các cột Chờ thu ngân và Đang cận lâm sàng hay không. */
export type QueueFlags = { cashier?: boolean; paraclinical?: boolean };

export class QueueDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT">("QueueDomainError") {}

function parse<T>(schema: z.ZodType<T>, input: unknown, fallback: string): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new QueueDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? fallback);
  return result.data;
}
export const parseWalkInInput = (input: unknown) => parse(WalkInInputSchema, input, "Thông tin bệnh nhân không hợp lệ.");
export const parseQueueFilter = (input: unknown) => parse(QueueFilterSchema, input, "Bộ lọc phòng chờ không hợp lệ.");
export const parseReorderInput = (input: unknown) => parse(ReorderSchema, input, "Thứ tự không hợp lệ.");
export const parseQueueId = (input: unknown) => parse(IdSchema, input, "Mã số thứ tự không hợp lệ.");

export function walkInRequestHash(input: WalkInInput): string {
  return createHash("sha256").update(JSON.stringify({ patientId: input.patientId })).digest("hex");
}

export function displayStatus(ticketStatus: "WAITING" | "IN_PROGRESS" | "CANCELLED", visitStatus: "DRAFT" | "CONFIRMED" | "CANCELLED", cashier: { enabled: boolean; paid: boolean } = { enabled: false, paid: false }, paraclinical: { enabled: boolean; hasOpenOrders: boolean } = { enabled: false, hasOpenOrders: false }): QueueDisplayStatus {
  if (ticketStatus === "CANCELLED" || visitStatus === "CANCELLED") return "CANCELLED";
  if (visitStatus === "CONFIRMED") return cashier.enabled && !cashier.paid ? "AWAITING_PAYMENT" : "DONE";
  // Đang khám mà còn chỉ định cận lâm sàng chưa có kết quả: bệnh nhân đi làm, không còn ở phòng bác sĩ.
  if (ticketStatus === "IN_PROGRESS" && paraclinical.enabled && paraclinical.hasOpenOrders) return "IN_PARACLINICAL";
  return ticketStatus;
}
