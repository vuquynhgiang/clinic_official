import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listStock } from "@/server/inventory/application/inventory-stock-service";
import { PrismaInventoryStockRepository } from "@/server/inventory/adapters/prisma-inventory-stock-repository";
import { InventoryStockDomainError } from "@/server/inventory/domain/inventory-stock-command";
import { domainErrorResponse, internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

function errorResponse(error: unknown): Response {
  if (error instanceof InventoryStockDomainError) return domainErrorResponse(error);
  return internalErrorResponse("inventory_stock_list_unhandled_error", error, "Không thể tải tồn kho.");
}

async function getHandler(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams.entries());
    const result = await listStock(params, new PrismaInventoryStockRepository(getPrismaClient()));
    return Response.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}

export const GET = guardRoute(["stock.view", "visit.write"], getHandler, { redactCost: true, any: true });
