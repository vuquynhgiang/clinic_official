import { CLINIC_TIME_ZONE, formatDateOnlyVi } from "@/shared/clinic-date";
import type { ReportFieldInfo, ReportFieldKind } from "./report-templates";

export function formatValue(value: string | number | null, kind: ReportFieldKind, field?: ReportFieldInfo): string {
  if (value === null || value === undefined) return "—";
  if (kind === "date") return formatDateOnlyVi(String(value));
  if (kind === "datetime") return new Intl.DateTimeFormat("vi-VN", { timeZone: CLINIC_TIME_ZONE, dateStyle: "short", timeStyle: "short" }).format(new Date(String(value)));
  if (kind === "number") return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value));
  if (kind === "enum") return field?.options?.find((option) => option.value === value)?.label ?? String(value);
  return String(value);
}

export const PRESETS: Array<{ value: string; label: string }> = [
  { value: "today", label: "Hôm nay" }, { value: "yesterday", label: "Hôm qua" }, { value: "this_week", label: "Tuần này" }, { value: "last_week", label: "Tuần trước" },
  { value: "this_month", label: "Tháng này" }, { value: "last_month", label: "Tháng trước" }, { value: "this_quarter", label: "Quý này" }, { value: "last_quarter", label: "Quý trước" },
  { value: "this_year", label: "Năm nay" }, { value: "last_year", label: "Năm trước" }, { value: "last_7_days", label: "7 ngày qua" }, { value: "last_15_days", label: "15 ngày qua" },
  { value: "last_30_days", label: "30 ngày qua" }, { value: "next_7_days", label: "7 ngày tới" }, { value: "next_15_days", label: "15 ngày tới" }, { value: "next_30_days", label: "30 ngày tới" },
  { value: "custom", label: "Khoảng tùy chọn" },
];

/** Mốc thời gian chung của dashboard ghi đè bộ lọc ngày của báo cáo; báo cáo không có lọc ngày giữ nguyên. */
export function applyDatePreset(definition: Record<string, unknown>, preset: string | null): Record<string, unknown> {
  const filter = definition.dateFilter as { field: string } | undefined;
  if (!preset || !filter) return definition;
  return { ...definition, dateFilter: { field: filter.field, preset } };
}
