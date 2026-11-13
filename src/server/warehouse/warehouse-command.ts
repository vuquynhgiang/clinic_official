import { z } from "zod";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import { ZONE_TYPES } from "@/shared/storage-rules";

export class WarehouseDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT">("WarehouseDomainError") {}

const code = (max: number) => z.string().trim().toUpperCase().min(1).max(max).regex(/^[A-Z0-9][A-Z0-9._-]*$/, "Mã chỉ gồm chữ không dấu, số, dấu chấm, gạch ngang.");
const optionalText = (max: number) => z.string().trim().max(max).transform((value) => value || null).nullable().optional();

export const BranchCreateSchema = z.object({ code: code(20).optional(), name: z.string().trim().min(1, "Nhập tên chi nhánh.").max(200), address: optionalText(500), phone: optionalText(30) });
export const BranchUpdateSchema = z.object({ name: z.string().trim().min(1).max(200).optional(), address: optionalText(500), phone: optionalText(30), active: z.boolean().optional() });

export const WarehouseCreateSchema = z.object({ branchId: z.string().uuid(), code: code(30).optional(), name: z.string().trim().min(1, "Nhập tên kho.").max(200) });
export const WarehouseUpdateSchema = z.object({ name: z.string().trim().min(1).max(200).optional(), active: z.boolean().optional() });

/** `parentId` null = tạo khu vực. Cấp được tạo suy ra từ cấp của nút cha; cha là tầng thì tạo vị trí. */
export const NodeCreateSchema = z.object({ parentId: z.string().uuid().nullable(), code: code(30).optional(), name: optionalText(200), zoneType: z.enum(ZONE_TYPES).optional() });
export const NodeUpdateSchema = z.object({ name: optionalText(200), zoneType: z.enum(ZONE_TYPES).optional(), active: z.boolean().optional() });
export const PositionUpdateSchema = z.object({ active: z.boolean() });

export const ClimateLogSchema = z.object({
  zoneId: z.string().uuid().nullable().optional(),
  measuredAt: z.coerce.date().optional(),
  temperatureC: z.number().min(-40).max(80).nullable().optional(),
  humidityPct: z.number().int().min(0).max(100).nullable().optional(),
  note: optionalText(500),
}).refine((value) => value.temperatureC != null || value.humidityPct != null, { message: "Nhập nhiệt độ hoặc độ ẩm." });

export function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown, fallback: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new WarehouseDomainError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? fallback);
  return parsed.data;
}
