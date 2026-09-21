import { z } from "zod";

const uuid = (label: string) => z.string().uuid(`${label} không hợp lệ.`).transform((value) => value.toLowerCase());

const positiveInteger = (label: string) => z.preprocess((value) => {
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return value;
}, z.number().int(`${label} phải là số nguyên.`).positive(`${label} phải là số nguyên dương.`).max(2147483647, `${label} vượt quá giới hạn.`));

export const PrescriptionLineInputSchema = z.object({
  medicineId: uuid("Mã thuốc"),
  quantityBase: positiveInteger("Số lượng đơn vị cơ sở"),
});

export type PrescriptionLineInput = z.infer<typeof PrescriptionLineInputSchema>;

export class PrescriptionDomainError extends Error {
  constructor(readonly code: "VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT", message: string) {
    super(message);
    this.name = "PrescriptionDomainError";
  }
}

export function parsePrescriptionLineInput(input: unknown) {
  const result = PrescriptionLineInputSchema.safeParse(input);
  if (!result.success) throw new PrescriptionDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Dòng toa thuốc không hợp lệ.");
  return result.data;
}

export function parsePrescriptionLineId(input: unknown) {
  const result = uuid("Mã dòng toa").safeParse(input);
  if (!result.success) throw new PrescriptionDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Mã dòng toa không hợp lệ.");
  return result.data;
}

export function parseVisitIdForPrescription(input: unknown) {
  const result = uuid("Mã lượt khám").safeParse(input);
  if (!result.success) throw new PrescriptionDomainError("VALIDATION_ERROR", result.error.issues[0]?.message ?? "Mã lượt khám không hợp lệ.");
  return result.data;
}
