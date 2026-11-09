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
/** `DONE` không lưu trong DB: suy ra từ lượt khám đã hoàn thành (Visit.status = CONFIRMED). */
export type QueueDisplayStatus = "WAITING" | "IN_PROGRESS" | "DONE" | "CANCELLED";

export class QueueDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT">("QueueDomainError") {}

function parse<T>(schema: z.ZodType<T>, input: unknown, fallback: string): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new QueueDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? fallback);
  return result.data;
}
export const parseWalkInInput = (input: unknown) => parse(WalkInInputSchema, input, "Thông tin bệnh nhân không hợp lệ.");
export const parseQueueFilter = (input: unknown) => parse(QueueFilterSchema, input, "Bộ lọc phòng chờ không hợp lệ.");
export const parseQueueId = (input: unknown) => parse(IdSchema, input, "Mã số thứ tự không hợp lệ.");

export function walkInRequestHash(input: WalkInInput): string {
  return createHash("sha256").update(JSON.stringify({ patientId: input.patientId })).digest("hex");
}

export function displayStatus(ticketStatus: "WAITING" | "IN_PROGRESS" | "CANCELLED", visitStatus: "DRAFT" | "CONFIRMED" | "CANCELLED"): QueueDisplayStatus {
  if (ticketStatus === "CANCELLED" || visitStatus === "CANCELLED") return "CANCELLED";
  if (visitStatus === "CONFIRMED") return "DONE";
  return ticketStatus;
}
