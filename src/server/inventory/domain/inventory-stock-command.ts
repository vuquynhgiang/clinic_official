import { z } from "zod";

const pageSchema = z.coerce.number().int().positive().max(100000);
const pageSizeSchema = z.coerce.number().int().positive().max(100);

export const StockFilterSchema = z.object({
  search: z.string().trim().max(200).default(""),
  page: pageSchema.default(1),
  pageSize: pageSizeSchema.default(10),
});

export const StockCardFilterSchema = z.object({
  medicineId: z.string().uuid().transform((value) => value.toLowerCase()),
  lotId: z.string().uuid().transform((value) => value.toLowerCase()),
  locationId: z.string().uuid().transform((value) => value.toLowerCase()),
  page: pageSchema.default(1),
  pageSize: pageSizeSchema.default(20),
});

export type StockFilter = z.infer<typeof StockFilterSchema>;
export type StockCardFilter = z.infer<typeof StockCardFilterSchema>;

export class InventoryStockDomainError extends Error {
  constructor(readonly code: "VALIDATION_ERROR" | "NOT_FOUND", message: string) {
    super(message);
    this.name = "InventoryStockDomainError";
  }
}

export function parseStockFilter(input: unknown): StockFilter {
  const result = StockFilterSchema.safeParse(input);
  if (!result.success) throw new InventoryStockDomainError("VALIDATION_ERROR", "Bộ lọc tồn kho không hợp lệ.");
  return result.data;
}

export function parseStockCardFilter(input: unknown): StockCardFilter {
  const result = StockCardFilterSchema.safeParse(input);
  if (!result.success) throw new InventoryStockDomainError("VALIDATION_ERROR", "Bộ lọc thẻ kho không hợp lệ.");
  return result.data;
}
