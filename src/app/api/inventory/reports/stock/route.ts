import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listStockReport, stockReportToCsv } from "@/server/inventory/application/inventory-report-service";
import { PrismaInventoryReportRepository } from "@/server/inventory/adapters/prisma-inventory-report-repository";
import { InventoryReportDomainError } from "@/server/inventory/domain/inventory-report-command";

export const runtime = "nodejs";

function errorResponse(error: unknown): Response {
  if (error instanceof InventoryReportDomainError) return Response.json({ error: { code: error.code, message: error.message } }, { status: error.code === "NOT_FOUND" ? 404 : 400 });
  console.error("inventory_stock_report_unhandled_error", { errorName: error instanceof Error ? error.name : "UnknownError" });
  return Response.json({ error: { code: "INTERNAL_ERROR", message: "Không thể tải báo cáo tồn kho." } }, { status: 500 });
}

export async function GET(request: Request): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const url = new URL(request.url);
    const params = Object.fromEntries(url.searchParams.entries());
    if (url.searchParams.get("format") === "csv") {
      const repository = new PrismaInventoryReportRepository(getPrismaClient());
      let result = await listStockReport({ ...params, page: "1", pageSize: "100000" }, repository);
      for (let page = 2; page <= result.totalPages; page += 1) {
        const next = await listStockReport({ ...params, page: String(page), pageSize: "100000" }, repository);
        result = { ...result, items: [...result.items, ...next.items] };
      }
      return new Response(stockReportToCsv(result), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="thclinic-stock-${result.clinicDate}.csv"` } });
    }
    const result = await listStockReport(params, new PrismaInventoryReportRepository(getPrismaClient()));
    return Response.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
