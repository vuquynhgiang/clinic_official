import { z } from "zod";

const pageSchema = z.coerce.number().int().positive().max(100000);
const pageSizeSchema = z.coerce.number().int().positive().max(100);

export const StockFilterSchema = z.object({
  view: z.enum(["product", "location"]).default("location"),
  medicineId: z.string().uuid().transform((value) => value.toLowerCase()).optional(),
  lotId: z.string().uuid().transform((value) => value.toLowerCase()).optional(),
  locationId: z.string().uuid().transform((value) => value.toLowerCase()).optional(),
  search: z.string().trim().max(200).default(""),
  page: pageSchema.default(1),
  pageSize: pageSizeSchema.default(10),
}).superRefine((value, context) => {
  if (value.view === "product" && (value.locationId || value.lotId)) context.addIssue({ code: "custom", path: ["locationId"], message: "Không thể lọc lô hoặc vị trí trong phạm vi theo sản phẩm." });
});

export const StockCardFilterSchema = z.object({
  medicineId: z.string().uuid().transform((value) => value.toLowerCase()),
  lotId: z.string().uuid().transform((value) => value.toLowerCase()).optional(),
  locationId: z.string().uuid().transform((value) => value.toLowerCase()).optional(),
  page: pageSchema.default(1),
  pageSize: pageSizeSchema.default(20),
}).superRefine((value, context) => {
  if (Boolean(value.lotId) !== Boolean(value.locationId)) context.addIssue({ code: "custom", path: ["lotId"], message: "Phải truyền đồng thời lotId và locationId." });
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
