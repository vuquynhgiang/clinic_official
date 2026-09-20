import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getStockCard } from "@/server/inventory/application/inventory-stock-service";
import { PrismaInventoryStockRepository } from "@/server/inventory/adapters/prisma-inventory-stock-repository";
import { InventoryStockDomainError } from "@/server/inventory/domain/inventory-stock-command";

export const runtime = "nodejs";

function errorResponse(error: unknown): Response {
  if (error instanceof InventoryStockDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.code === "NOT_FOUND" ? 404 : 400 });
  console.error("inventory_stock_card_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
  return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể tải thẻ kho." } }, { status: 500 });
}

export async function GET(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams.entries());
    const result = await getStockCard(params, new PrismaInventoryStockRepository(getPrismaClient()));
    return Response.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
