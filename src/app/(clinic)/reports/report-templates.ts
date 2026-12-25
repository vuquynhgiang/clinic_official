/** Kiểu và mẫu báo cáo dựng sẵn, dùng chung cho server (trang) và client (trình dựng). Không phụ thuộc React. */

export type ReportFieldKind = "text" | "number" | "enum" | "date" | "datetime";
export type ReportFieldInfo = {
  key: string; label: string; kind: ReportFieldKind; filterable: boolean; sortable: boolean; groupable: boolean; aggregatable: boolean;
  lookup?: boolean; options?: Array<{ value: string; label: string }>;
};
export type ReportDatasetInfo = { key: string; label: string; version: number; fields: ReportFieldInfo[]; defaultOrder: Array<{ field: string; dir: "asc" | "desc" }> };
export type ReportRunResult = {
  dataset: string; mode: "table" | "grouped"; columns: Array<{ key: string; label: string; kind: ReportFieldKind }>;
  rows: Array<Record<string, string | number | null>>; totals: Record<string, number | null> | null;
  chart: { type: "pie" | "bar" | "line"; axis: { key: string; label: string; kind: ReportFieldKind }; value: { key: string; label: string; kind: ReportFieldKind }; points: Array<{ label: string | number | null; value: number | null }> } | null;
  totalRows: number; page: number; pageSize: number; totalPages: number; description: string; clinicDate: string; generatedAt: string;
};

export type SavedReportInfo = { id: string; name: string; datasetKey: string; datasetVersion: number; definition: Record<string, unknown>; shared: boolean; ownerId: string; ownerName: string | null; owned: boolean; createdAt: string; updatedAt: string };

export type ReportTemplate = { key: string; label: string; definition: Record<string, unknown> };

export const REPORT_TEMPLATES: ReportTemplate[] = [
  {
    key: "stock-current", label: "Tồn hiện tại và thẻ kho",
    definition: { dataset: "stock_by_location", columns: ["medicineName", "lotNumber", "expiryDate", "locationCode", "qtyOnHand", "status", "updatedAt"], summaries: [{ field: "qtyOnHand", fn: "sum" }] },
  },
  {
    key: "stock-by-location", label: "Tồn theo vị trí (tổng hợp)",
    definition: { dataset: "stock_by_location", groupBy: ["locationCode"], summaries: [{ field: "qtyOnHand", fn: "sum" }], orderBy: [{ field: "locationCode", dir: "asc" }], chart: { type: "bar", axis: "locationCode", value: "qtyOnHand_sum" } },
  },
  {
    key: "stock-expiring", label: "Hạn dùng (lô còn tồn trong 90 ngày tới hoặc quá hạn)",
    definition: {
      dataset: "stock_by_location",
      columns: ["medicineName", "lotNumber", "expiryDate", "daysUntilExpiry", "locationCode", "qtyOnHand", "status"],
      filters: { match: "all", rules: [{ field: "daysUntilExpiry", op: "lte", value: 90 }, { field: "qtyOnHand", op: "gt", value: 0 }, { field: "status", op: "is_not", value: "INACTIVE" }] },
      orderBy: [{ field: "expiryDate", dir: "asc" }],
    },
  },
  {
    key: "stock-low", label: "Tồn thấp (thuốc dưới ngưỡng tối thiểu)",
    definition: {
      dataset: "medicine_stock",
      columns: ["medicineName", "unitBase", "totalQty", "reorderThreshold", "shortage"],
      filters: { match: "all", rules: [{ field: "lowStock", op: "is", value: "Có" }, { field: "active", op: "is", value: "Có" }] },
      orderBy: [{ field: "shortage", dir: "desc" }],
    },
  },
  {
    key: "visits-by-day", label: "Lượt khám và doanh số theo ngày (30 ngày qua)",
    definition: {
      dataset: "visits", dateFilter: { field: "visitDate", preset: "last_30_days" },
      filters: { match: "all", rules: [{ field: "status", op: "is", value: "CONFIRMED" }] },
      groupBy: ["visitDate"], summaries: [{ field: "totalAmount", fn: "sum" }], orderBy: [{ field: "visitDate", dir: "asc" }],
      chart: { type: "line", axis: "visitDate", value: "totalAmount_sum" },
    },
  },
  {
    key: "revenue-by-doctor", label: "Doanh số theo người lập phiếu (tháng này)",
    definition: {
      dataset: "visits", dateFilter: { field: "visitDate", preset: "this_month" },
      filters: { match: "all", rules: [{ field: "status", op: "is", value: "CONFIRMED" }] },
      groupBy: ["doctorName"], summaries: [{ field: "serviceFee", fn: "sum" }, { field: "prescriptionAmount", fn: "sum" }, { field: "paraclinicalAmount", fn: "sum" }, { field: "totalAmount", fn: "sum" }],
      orderBy: [{ field: "doctorName", dir: "asc" }], chart: { type: "bar", axis: "doctorName", value: "totalAmount_sum" },
    },
  },
  {
    key: "revisits-upcoming", label: "Lịch tái khám 30 ngày tới",
    definition: {
      dataset: "visits", columns: ["revisitDate", "patientName", "patientCode", "visitDate", "diagnosis"],
      dateFilter: { field: "revisitDate", preset: "next_30_days" },
      filters: { match: "all", rules: [{ field: "status", op: "is", value: "CONFIRMED" }] },
      orderBy: [{ field: "revisitDate", dir: "asc" }],
    },
  },
  {
    key: "patients-by-province", label: "Bệnh nhân theo tỉnh/thành",
    definition: { dataset: "patients", groupBy: ["provinceName"], orderBy: [{ field: "count", dir: "desc" }], chart: { type: "bar", axis: "provinceName", value: "count" } },
  },
  {
    key: "patients-new-30d", label: "Bệnh nhân mới (30 ngày qua)",
    definition: { dataset: "patients", columns: ["createdAt", "patientCode", "fullName", "gender", "age", "provinceName", "phone"], dateFilter: { field: "createdAt", preset: "last_30_days" }, orderBy: [{ field: "createdAt", dir: "desc" }] },
  },
  {
    key: "cashier-today", label: "Đối soát thu ngân hôm nay (theo hình thức)",
    definition: {
      dataset: "payments", dateFilter: { field: "paidDate", preset: "today" },
      filters: { match: "all", rules: [{ field: "status", op: "is", value: "PAID" }, { field: "amount", op: "gt", value: 0 }] },
      groupBy: ["method"], summaries: [{ field: "amount", fn: "sum" }], orderBy: [{ field: "method", dir: "asc" }], chart: { type: "pie", axis: "method", value: "amount_sum" },
    },
  },
  {
    key: "cash-reconcile-today", label: "Đối soát quỹ hôm nay (thu ngân và quầy dược, theo hình thức)",
    definition: {
      dataset: "cash_receipts", dateFilter: { field: "paidDate", preset: "today" },
      groupBy: ["method", "source"], summaries: [{ field: "amount", fn: "sum" }], orderBy: [{ field: "method", dir: "asc" }],
    },
  },
  {
    key: "pharmacy-sales-today", label: "Bán thuốc hôm nay (chi tiết)",
    definition: {
      dataset: "pharmacy_sales", columns: ["saleCode", "soldAt", "patientName", "method", "status", "total", "soldByName"],
      dateFilter: { field: "soldDate", preset: "today" }, filters: { match: "all", rules: [{ field: "status", op: "is", value: "ACTIVE" }] }, orderBy: [{ field: "soldAt", dir: "desc" }], summaries: [{ field: "total", fn: "sum" }],
    },
  },
  {
    key: "cashier-by-user-today", label: "Thu ngân hôm nay theo người thu",
    definition: {
      dataset: "payments", dateFilter: { field: "paidDate", preset: "today" },
      filters: { match: "all", rules: [{ field: "status", op: "is", value: "PAID" }] },
      groupBy: ["receivedByName"], summaries: [{ field: "amount", fn: "sum" }], orderBy: [{ field: "receivedByName", dir: "asc" }], chart: { type: "bar", axis: "receivedByName", value: "amount_sum" },
    },
  },
  {
    key: "cashier-revenue-30d", label: "Thực thu theo ngày (30 ngày qua)",
    definition: {
      dataset: "payments", dateFilter: { field: "paidDate", preset: "last_30_days" },
      filters: { match: "all", rules: [{ field: "status", op: "is", value: "PAID" }] },
      groupBy: ["paidDate"], summaries: [{ field: "amount", fn: "sum" }], orderBy: [{ field: "paidDate", dir: "asc" }], chart: { type: "line", axis: "paidDate", value: "amount_sum" },
    },
  },
  {
    key: "receivables-open", label: "Công nợ còn lại",
    definition: {
      dataset: "receivables", columns: ["visitCode", "visitDate", "patientName", "dueAmount", "paidAmount", "outstanding", "lastPaidAt"],
      filters: { match: "all", rules: [{ field: "outstanding", op: "gt", value: 0 }] }, orderBy: [{ field: "visitDate", dir: "asc" }], summaries: [{ field: "outstanding", fn: "sum" }],
    },
  },
  {
    key: "cashier-receipts-today", label: "Phiếu thu hôm nay (chi tiết)",
    definition: {
      dataset: "payments", columns: ["receiptCode", "paidAt", "patientName", "method", "status", "amount", "receivedByName"],
      dateFilter: { field: "paidDate", preset: "today" }, filters: { match: "all", rules: [{ field: "status", op: "is", value: "PAID" }] }, orderBy: [{ field: "paidAt", dir: "desc" }], summaries: [{ field: "amount", fn: "sum" }],
    },
  },
  {
    key: "paraclinical-by-service", label: "Chỉ định cận lâm sàng theo dịch vụ (30 ngày qua)",
    definition: {
      dataset: "paraclinical_orders", dateFilter: { field: "orderedDate", preset: "last_30_days" },
      filters: { match: "all", rules: [{ field: "status", op: "is_not", value: "CANCELLED" }] },
      groupBy: ["serviceName"], summaries: [{ field: "price", fn: "sum" }], orderBy: [{ field: "count", dir: "desc" }], chart: { type: "bar", axis: "serviceName", value: "count" },
    },
  },
  {
    key: "paraclinical-turnaround", label: "Thời gian từ chỉ định đến có kết quả (30 ngày qua)",
    definition: {
      dataset: "paraclinical_orders", dateFilter: { field: "orderedDate", preset: "last_30_days" },
      filters: { match: "all", rules: [{ field: "status", op: "is", value: "RESULTED" }] },
      groupBy: ["serviceName"], summaries: [{ field: "turnaroundMinutes", fn: "avg" }], orderBy: [{ field: "serviceName", dir: "asc" }],
    },
  },
  {
    key: "ledger-30d", label: "Bút toán kho 30 ngày qua",
    definition: { dataset: "inventory_ledger", groupBy: ["type"], dateFilter: { field: "performedAt", preset: "last_30_days" }, summaries: [{ field: "qtyDelta", fn: "sum" }], orderBy: [{ field: "type", dir: "asc" }], chart: { type: "pie", axis: "type", value: "count" } },
  },
  {
    key: "documents-by-kind", label: "Phiếu kho theo loại",
    definition: { dataset: "inventory_documents", groupBy: ["kind", "status"], summaries: [{ field: "totalQty", fn: "sum" }], orderBy: [{ field: "kind", dir: "asc" }] },
  },
];
