import type { MedicineBaseUnitLabel } from "@/shared/medicine-units";
import { csvCell } from "@/shared/csv";
import { parseStockReportFilter, type StockReportFilter } from "../domain/inventory-report-command";

export type StockReportItem = {
  id: string;
  medicineId: string;
  medicineName: string;
  unitBase: MedicineBaseUnitLabel;
  medicineActive: boolean;
  lotId: string;
  lotNumber: string;
  expiryDate: string | null;
  daysUntilExpiry: number | null;
  locationId: string;
  locationCode: string;
  locationActive: boolean;
  qtyOnHand: number;
  status: "ACTIVE" | "INACTIVE" | "LOW_STOCK" | "EXPIRING" | "EXPIRED" | "ZERO_STOCK";
  updatedAt: Date;
};

export type StockReportResult = {
  clinicDate: string;
  generatedAt: Date;
  filters: { medicineId?: string; lotId?: string; location?: string; locationId?: string; status: StockReportFilter["status"]; statuses?: string[]; search?: string; from?: string; to?: string };
  items: StockReportItem[];
  totalRows: number;
  totalQty: number;
  page: number;
  pageSize: number;
  totalPages: number;
  selectors: { medicines: Array<{ id: string; name: string; unitBase: StockReportItem["unitBase"] }>; lots: Array<{ id: string; lotNumber: string; medicineId: string }>; locations: Array<{ id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean }> };
};

export type InventoryReportRepository = { listStockReport(filter: StockReportFilter, now: Date): Promise<StockReportResult> };

export async function listStockReport(input: unknown, repository: InventoryReportRepository, now = new Date()) {
  return repository.listStockReport(parseStockReportFilter(input), now);
}

export function stockReportToCsv(result: StockReportResult): string {
  const filterText = [
    `medicineId=${result.filters.medicineId ?? "all"}`,
    `lotId=${result.filters.lotId ?? "all"}`,
    `location=${result.filters.location ?? "all"}`,
    `status=${result.filters.statuses && result.filters.statuses.length > 0 ? result.filters.statuses.join("|") : result.filters.status}`,
    `search=${result.filters.search || "none"}`,
    `from=${result.filters.from ?? "all"}`,
    `to=${result.filters.to ?? "all"}`,
  ].join("; ");
  const lines = [
    "Báo cáo tồn kho TH Clinic",
    `# Thời điểm tạo,${csvCell(result.generatedAt.toISOString())}`,
    `# Ngày phòng khám,${csvCell(result.clinicDate)}`,
    `# Bộ lọc,${csvCell(filterText)}`,
    `# Tổng số dòng,${result.totalRows}`,
    `# Tổng tồn,${result.totalQty}`,
    "Thuốc,Số lô,Hạn dùng,Ngày đến hạn,Vị trí,Số lượng,Đơn vị,Trạng thái,Cập nhật",
    ...result.items.map((item) => [item.medicineName, item.lotNumber, item.expiryDate, item.daysUntilExpiry, item.locationCode, item.qtyOnHand, item.unitBase, item.status, item.updatedAt.toISOString()].map(csvCell).join(",")),
    `TỔNG,,,,,${result.totalQty},,,`,
  ];
  return `\uFEFF${lines.join("\n")}\n`;
}
