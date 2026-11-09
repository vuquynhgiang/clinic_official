import { csvCell } from "@/shared/csv";
import type { PrismaClient } from "@/generated/prisma/client";
import { PrismaReportEngine } from "../adapters/prisma-report-engine";
import { getDataset, listDatasets, type DatasetDef } from "../domain/dataset-catalog";
import { ReportDomainError } from "../domain/report-errors";
import { hasPermission, requirePermission, type ReportActor } from "./permissions";

function datasetFor(actor: ReportActor, key: string): DatasetDef {
  const dataset = getDataset(key);
  if (!dataset) throw new ReportDomainError("NOT_FOUND", "Dataset không tồn tại.");
  requirePermission(actor, dataset.permission);
  return dataset;
}

/** Catalog dataset mà người dùng được dùng (không gồm hàm `base`). */
export function listAvailableDatasets(actor: ReportActor) {
  requirePermission(actor, "report.view");
  return listDatasets().filter((dataset) => hasPermission(actor, dataset.permission)).map(({ key, label, version, fields, defaultOrder }) => ({ key, label, version, fields, defaultOrder }));
}

export async function runReport(actor: ReportActor, prisma: PrismaClient, body: { definition?: unknown; page?: unknown; pageSize?: unknown }) {
  requirePermission(actor, "report.view");
  const definition = body.definition as { dataset?: unknown } | undefined;
  const dataset = datasetFor(actor, typeof definition?.dataset === "string" ? definition.dataset : "");
  const page = Number.isInteger(body.page) ? Number(body.page) : 1;
  const pageSize = Number.isInteger(body.pageSize) ? Number(body.pageSize) : 20;
  return new PrismaReportEngine(prisma).run(body.definition, dataset, { page, pageSize });
}

export async function reportFieldValues(actor: ReportActor, prisma: PrismaClient, datasetKey: string, field: string, query: string) {
  requirePermission(actor, "report.view");
  return new PrismaReportEngine(prisma).distinctValues(datasetFor(actor, datasetKey), field, query);
}

/** Xuất toàn bộ kết quả thành CSV (tối đa MAX_REPORT_ROWS dòng); ghi điều kiện lọc ở đầu file. Enum xuất theo nhãn tiếng Việt. */
export async function exportReportCsv(actor: ReportActor, prisma: PrismaClient, body: { definition?: unknown }): Promise<{ csv: string; filename: string }> {
  requirePermission(actor, "report.view");
  const definition = body.definition as { dataset?: unknown } | undefined;
  const dataset = datasetFor(actor, typeof definition?.dataset === "string" ? definition.dataset : "");
  const result = await new PrismaReportEngine(prisma).run(body.definition, dataset, { page: 1, pageSize: 1, all: true });
  const labelOf = (columnKey: string, value: string | number | null) => {
    const options = dataset.fields.find((field) => field.key === columnKey)?.options;
    return typeof value === "string" ? options?.find((option) => option.value === value)?.label ?? value : value;
  };
  const lines = [
    `Báo cáo ${dataset.label} - TH Clinic`,
    `# Thời điểm tạo,${csvCell(result.generatedAt)}`,
    `# Ngày phòng khám,${csvCell(result.clinicDate)}`,
    `# Bộ lọc,${csvCell(result.description)}`,
    `# Tổng số dòng,${result.totalRows}`,
    result.columns.map((column) => csvCell(column.label)).join(","),
    ...result.rows.map((row) => result.columns.map((column) => csvCell(labelOf(column.key, row[column.key] ?? null))).join(",")),
  ];
  if (result.totals) lines.push(["# Tổng", ...Object.entries(result.totals).map(([key, value]) => `${key}=${value ?? ""}`)].map(csvCell).join(","));
  return { csv: lines.join("\n"), filename: `thclinic-${dataset.key}-${result.clinicDate}.csv` };
}
