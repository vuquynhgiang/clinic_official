import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { PrismaWarehouseRepository } from "@/server/warehouse/prisma-warehouse-repository";
import { WarehouseDomainError } from "@/server/warehouse/warehouse-command";

export const repo = () => new PrismaWarehouseRepository(getPrismaClient());
export const unauthorized = () => Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
export async function readJson(request: Request): Promise<unknown> {
  try { return await request.json(); } catch { throw new WarehouseDomainError("VALIDATION_ERROR", "JSON request không hợp lệ."); }
}
export function warehouseError(error: unknown, event: string): Response {
  if (error instanceof WarehouseDomainError) return domainErrorResponse(error);
  return internalErrorResponse(event, error, "Không thể xử lý yêu cầu cấu hình kho.");
}
export { getCurrentDoctor };
