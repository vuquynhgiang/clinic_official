import type { Metadata } from "next";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { listStockReport } from "@/server/inventory/application/inventory-report-service";
import { PrismaInventoryReportRepository } from "@/server/inventory/adapters/prisma-inventory-report-repository";
import { StockReportManagement } from "./stock-report-management";

export const metadata: Metadata = { title: "Báo cáo" };

export default async function ReportsPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;
  let initial: Awaited<ReturnType<typeof listStockReport>> | null = null;
  let initialError = "";
  try { initial = await listStockReport({}, new PrismaInventoryReportRepository(getPrismaClient())); } catch { initialError = "Không thể tải báo cáo tồn kho. Bạn có thể thử lại."; }
  return <StockReportManagement initial={initial ? { ...initial, generatedAt: initial.generatedAt.toISOString(), items: initial.items.map((item) => ({ ...item, updatedAt: item.updatedAt.toISOString() })) } : null} initialError={initialError} />;
}
