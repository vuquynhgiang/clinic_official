import { z } from "zod";
import { createDomainErrorClass } from "@/server/shared/domain-error";

export const LocationInputSchema = z.object({ warehouse: z.string().trim().min(1).max(100), shelfCode: z.string().trim().min(1).max(20).default("A"), level: z.coerce.number().int().min(1).max(4).default(1) });
export const LotInputSchema = z.object({ medicineId: z.string().uuid(), lotNumber: z.string().trim().min(1).max(100), expiredDate: z.coerce.date(), firstReceivedDate: z.coerce.date().optional() });
export class LocationLotDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT">("LocationLotDomainError") {}
