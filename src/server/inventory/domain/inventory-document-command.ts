import { createHash } from "node:crypto";
import { z } from "zod";

const uuid = z.string().uuid().transform((value) => value.toLowerCase());
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Ngày không tồn tại.");
const positiveInt = z.number().int().min(1).max(2_147_483_647);
const nonNegativeInt = z.number().int().min(0).max(2_147_483_647);

const countLine = z.object({ locationId: uuid, medicineId: uuid, lotId: uuid, actualQty: nonNegativeInt, expectedQty: nonNegativeInt.optional() });
const transferLine = z.object({ sourceLocationId: uuid, destinationLocationId: uuid, medicineId: uuid, lotId: uuid, quantity: positiveInt });
const dispatchLine = z.object({ locationId: uuid, medicineId: uuid, lotId: uuid, quantity: positiveInt });

const countInput = z.object({ date: dateOnly.optional(), countDate: dateOnly.optional(), reason: z.string().trim().min(1).max(2000), lines: z.array(countLine).min(1).max(500) });
const transferInput = z.object({ date: dateOnly.optional(), transferDate: dateOnly.optional(), reason: z.string().trim().min(1).max(2000), lines: z.array(transferLine).min(1).max(500) }).superRefine((value, context) => value.lines.forEach((line, index) => { if (line.sourceLocationId === line.destinationLocationId) context.addIssue({ code: "custom", path: ["lines", index, "destinationLocationId"], message: "Vị trí nguồn và đích phải khác nhau." }); }));
const dispatchInput = z.object({ date: dateOnly.optional(), dispatchDate: dateOnly.optional(), dispatchType: z.enum(["HUY", "TRA_NHA_CUNG_CAP"]), supplierName: z.string().trim().max(200).optional(), reason: z.string().trim().min(1).max(2000), lines: z.array(dispatchLine).min(1).max(500) }).superRefine((value, context) => { if (value.dispatchType === "TRA_NHA_CUNG_CAP" && !value.supplierName?.trim()) context.addIssue({ code: "custom", path: ["supplierName"], message: "Trả nhà cung cấp cần tên nhà cung cấp." }); });

export type DocumentKind = "COUNT" | "TRANSFER" | "DISPATCH";
export type InventoryCountInput = z.infer<typeof countInput>;
export type InventoryTransferInput = z.infer<typeof transferInput>;
export type InventoryDispatchInput = z.infer<typeof dispatchInput>;
export type InventoryDocumentInput = InventoryCountInput | InventoryTransferInput | InventoryDispatchInput;

export class InventoryDocumentDomainError extends Error {
  constructor(public readonly code: "VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT" | "STALE_STOCK" | "INSUFFICIENT_STOCK" | "IDEMPOTENCY_CONFLICT", message: string) {
    super(message);
    this.name = "InventoryDocumentDomainError";
  }
}

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new InventoryDocumentDomainError("VALIDATION_ERROR", "Dữ liệu phiếu kho không hợp lệ.");
  return result.data;
}

export function parseInventoryDocumentInput(kind: "COUNT", input: unknown): InventoryCountInput;
export function parseInventoryDocumentInput(kind: "TRANSFER", input: unknown): InventoryTransferInput;
export function parseInventoryDocumentInput(kind: "DISPATCH", input: unknown): InventoryDispatchInput;
export function parseInventoryDocumentInput(kind: DocumentKind, input: unknown): InventoryDocumentInput {
  if (kind === "COUNT") return parse(countInput, input);
  if (kind === "TRANSFER") return parse(transferInput, input);
  return parse(dispatchInput, input);
}

export function dateValue(input: InventoryDocumentInput, kind: DocumentKind) {
  const value = kind === "COUNT"
    ? (input as InventoryCountInput).countDate ?? input.date
    : kind === "TRANSFER"
      ? (input as InventoryTransferInput).transferDate ?? input.date
      : (input as InventoryDispatchInput).dispatchDate ?? input.date;
  const date = value ? new Date(`${value}T00:00:00.000Z`) : new Date();
  if (Number.isNaN(date.getTime())) throw new InventoryDocumentDomainError("VALIDATION_ERROR", "Ngày phiếu không hợp lệ.");
  return date;
}

export function fingerprintInventoryDocument(kind: DocumentKind, input: InventoryDocumentInput, actorId: string, idempotencyKey: string) {
  return createHash("sha256").update(JSON.stringify([kind, idempotencyKey, actorId, input])).digest("hex");
}
