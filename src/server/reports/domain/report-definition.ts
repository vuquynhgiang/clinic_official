import { z } from "zod";
import { DATE_PRESETS, DATE_PRESET_LABELS, resolveDatePreset, type DateRange } from "./date-presets";
import type { DatasetDef, FieldDef, FieldKind } from "./dataset-catalog";
import { ReportDomainError } from "./report-errors";

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày phải theo dạng YYYY-MM-DD").refine((value) => {
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}, "Ngày không tồn tại.");

export const TEXT_OPS = ["is", "is_not", "contains", "not_contains", "starts_with", "ends_with", "in"] as const;
export const NUMBER_OPS = ["eq", "neq", "gt", "gte", "lt", "lte", "between"] as const;
export const ENUM_OPS = ["is", "is_not", "in", "not_in"] as const;
const ALL_OPS = [...new Set([...TEXT_OPS, ...NUMBER_OPS, ...ENUM_OPS])] as [string, ...string[]];
const OPS_BY_KIND: Record<FieldKind, readonly string[]> = { text: TEXT_OPS, number: NUMBER_OPS, enum: ENUM_OPS, date: [], datetime: [] };
export const AGGREGATE_FNS = ["count", "sum", "avg", "min", "max"] as const;
export const MAX_REPORT_ROWS = 30_000;
export const MAX_PAGE_SIZE = 100;

export const ReportDefinitionSchema = z.object({
  dataset: z.string().min(1).max(60),
  columns: z.array(z.string().min(1).max(60)).max(30).default([]),
  dateFilter: z.object({ field: z.string().min(1).max(60), preset: z.enum(DATE_PRESETS).optional(), from: dateOnly.optional(), to: dateOnly.optional() }).optional(),
  filters: z.object({
    match: z.enum(["all", "any"]).default("all"),
    rules: z.array(z.object({ field: z.string().min(1).max(60), op: z.enum(ALL_OPS), value: z.unknown() })).max(20).default([]),
  }).default({ match: "all", rules: [] }),
  groupBy: z.array(z.string().min(1).max(60)).max(3).default([]),
  orderBy: z.array(z.object({ field: z.string().min(1).max(60), dir: z.enum(["asc", "desc"]).default("asc") })).max(3).default([]),
  summaries: z.array(z.object({ field: z.string().min(1).max(60), fn: z.enum(AGGREGATE_FNS) })).max(10).default([]),
  /** Biểu đồ vẽ từ kết quả: `axis` là cột nhãn, `value` là cột số (khóa cột kết quả, xem planReport). */
  chart: z.object({ type: z.enum(["pie", "bar", "line"]), axis: z.string().min(1).max(80), value: z.string().min(1).max(80) }).optional(),
});
export type ReportDefinition = z.infer<typeof ReportDefinitionSchema>;

export type PlannedRule = { field: FieldDef; op: string; value: string | number | string[] | [number, number] };
export type PlannedMetric = { key: string; label: string; fn: (typeof AGGREGATE_FNS)[number]; field: FieldDef | null };
export type ReportPlan = {
  dataset: DatasetDef;
  mode: "table" | "grouped";
  columns: FieldDef[];
  groupBy: FieldDef[];
  metrics: PlannedMetric[];
  rules: PlannedRule[];
  match: "all" | "any";
  dateFilter: { field: FieldDef; range: DateRange; label: string } | null;
  orderBy: Array<{ key: string; dir: "asc" | "desc" }>;
  chart: { type: "pie" | "bar" | "line"; axis: string; value: string } | null;
};

const invalid = (message: string): never => { throw new ReportDomainError("VALIDATION_ERROR", message); };
const FN_LABEL: Record<(typeof AGGREGATE_FNS)[number], string> = { count: "Số dòng", sum: "Tổng", avg: "Trung bình", min: "Nhỏ nhất", max: "Lớn nhất" };

function parseRuleValue(field: FieldDef, op: string, raw: unknown): PlannedRule["value"] {
  if (field.kind === "number") {
    if (op === "between") {
      if (!Array.isArray(raw) || raw.length !== 2 || !raw.every((item) => typeof item === "number" && Number.isFinite(item)) || raw[0] > raw[1]) return invalid(`Khoảng giá trị của "${field.label}" không hợp lệ.`);
      return [raw[0], raw[1]] as [number, number];
    }
    if (typeof raw !== "number" || !Number.isFinite(raw)) return invalid(`Giá trị của "${field.label}" phải là số.`);
    return raw;
  }
  const list = op === "in" || op === "not_in";
  if (list) {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50 || !raw.every((item) => typeof item === "string" && item.length > 0 && item.length <= 200)) return invalid(`Danh sách giá trị của "${field.label}" không hợp lệ.`);
    if (field.kind === "enum" && !raw.every((item) => field.options?.some((option) => option.value === item))) return invalid(`Giá trị của "${field.label}" không nằm trong danh sách cho phép.`);
    return raw as string[];
  }
  if (typeof raw !== "string" || raw.trim() === "" || raw.length > 200) return invalid(`Giá trị của "${field.label}" không hợp lệ.`);
  if (field.kind === "enum" && !field.options?.some((option) => option.value === raw)) return invalid(`Giá trị của "${field.label}" không nằm trong danh sách cho phép.`);
  return raw.trim();
}

/** Kiểm tra định nghĩa với catalog của dataset và trả về kế hoạch đã chuẩn hóa. Mọi tên trường đều phải nằm trong catalog. */
export function planReport(input: unknown, dataset: DatasetDef, today: string): ReportPlan {
  const parsed = ReportDefinitionSchema.safeParse(input);
  if (!parsed.success) return invalid("Định nghĩa báo cáo không hợp lệ.");
  const def = parsed.data;
  const field = (key: string): FieldDef => dataset.fields.find((item) => item.key === key) ?? invalid(`Trường không tồn tại trong dataset: ${key}.`);

  const groupBy = def.groupBy.map((key) => { const item = field(key); if (!item.groupable) invalid(`Không thể nhóm theo "${item.label}".`); return item; });
  if (new Set(groupBy.map((item) => item.key)).size !== groupBy.length) invalid("Trường nhóm bị trùng.");
  const mode = groupBy.length > 0 ? "grouped" : "table";

  const columns = mode === "table" ? def.columns.map(field) : [];
  if (mode === "table" && columns.length === 0) invalid("Chọn ít nhất một cột hiển thị.");
  if (new Set(columns.map((item) => item.key)).size !== columns.length) invalid("Cột hiển thị bị trùng.");

  const metrics: PlannedMetric[] = [];
  if (mode === "grouped") metrics.push({ key: "count", label: FN_LABEL.count, fn: "count", field: null });
  for (const summary of def.summaries) {
    const item = field(summary.field);
    if (summary.fn !== "count" && !item.aggregatable) invalid(`Không thể tính "${FN_LABEL[summary.fn]}" cho "${item.label}".`);
    const key = `${item.key}_${summary.fn}`;
    if (metrics.some((metric) => metric.key === key)) invalid("Tổng hợp bị trùng.");
    metrics.push({ key, label: `${FN_LABEL[summary.fn]} ${item.label}`, fn: summary.fn, field: item });
  }

  const rules = def.filters.rules.map((rule): PlannedRule => {
    const item = field(rule.field);
    if (!item.filterable) invalid(`Không thể lọc theo "${item.label}".`);
    if (!OPS_BY_KIND[item.kind].includes(rule.op)) invalid(`Toán tử "${rule.op}" không dùng được cho "${item.label}".`);
    return { field: item, op: rule.op, value: parseRuleValue(item, rule.op, rule.value) };
  });

  let dateFilter: ReportPlan["dateFilter"] = null;
  if (def.dateFilter) {
    const item = field(def.dateFilter.field);
    if (item.kind !== "date" && item.kind !== "datetime") invalid(`"${item.label}" không phải trường ngày.`);
    const { preset, from, to } = def.dateFilter;
    if (preset && (from || to)) invalid("Chọn mốc có sẵn hoặc khoảng ngày, không chọn cả hai.");
    if (!preset && !from && !to) invalid("Bộ lọc ngày chưa có mốc.");
    const range = preset ? resolveDatePreset(preset, today) : { from: from ?? "0001-01-01", to: to ?? "9999-12-31" };
    if (range.from > range.to) invalid("Khoảng ngày không hợp lệ.");
    dateFilter = { field: item, range, label: preset ? DATE_PRESET_LABELS[preset] : `${from ?? "…"} → ${to ?? "…"}` };
  }

  const outputKeys = new Set<string>([...(mode === "grouped" ? groupBy.map((item) => item.key) : columns.map((item) => item.key)), ...metrics.map((metric) => metric.key)]);
  const orderBy = def.orderBy.map((order) => {
    if (!outputKeys.has(order.field)) {
      if (mode === "table" && dataset.fields.some((item) => item.key === order.field && item.sortable)) return { key: order.field, dir: order.dir };
      invalid(`Không thể sắp xếp theo "${order.field}".`);
    }
    return { key: order.field, dir: order.dir };
  });
  if (mode === "table") for (const order of orderBy) if (!field(order.key).sortable) invalid(`Không thể sắp xếp theo "${order.key}".`);

  let chart: ReportPlan["chart"] = null;
  if (def.chart) {
    if (!outputKeys.has(def.chart.axis) || !outputKeys.has(def.chart.value)) invalid("Biểu đồ phải dùng các cột có trong kết quả báo cáo.");
    const valueIsNumeric = metrics.some((metric) => metric.key === def.chart!.value) || (mode === "table" && field(def.chart.value).kind === "number");
    if (!valueIsNumeric) invalid("Cột giá trị của biểu đồ phải là số.");
    if (def.chart.axis === def.chart.value) invalid("Cột nhãn và cột giá trị của biểu đồ phải khác nhau.");
    chart = def.chart;
  }

  return { dataset, mode, columns, groupBy, metrics, rules, match: def.filters.match, dateFilter, orderBy, chart };
}

const OP_LABEL: Record<string, string> = { is: "là", is_not: "không phải", contains: "chứa", not_contains: "không chứa", starts_with: "bắt đầu bằng", ends_with: "kết thúc bằng", in: "thuộc", not_in: "không thuộc", eq: "=", neq: "≠", gt: ">", gte: "≥", lt: "<", lte: "≤", between: "trong khoảng" };

/** Mô tả dễ đọc của báo cáo (thay "Show Query"): không lộ SQL. */
export function describePlan(plan: ReportPlan): string {
  const parts: string[] = [];
  if (plan.dateFilter) parts.push(`${plan.dateFilter.field.label}: ${plan.dateFilter.label}`);
  const rules = plan.rules.map((rule) => `${rule.field.label} ${OP_LABEL[rule.op]} ${Array.isArray(rule.value) ? rule.value.join(", ") : rule.value}`);
  if (rules.length > 0) parts.push(`Lọc (${plan.match === "all" ? "khớp tất cả" : "khớp bất kỳ"}): ${rules.join("; ")}`);
  if (plan.groupBy.length > 0) parts.push(`Nhóm theo ${plan.groupBy.map((item) => item.label).join(", ")}`);
  const summaries = plan.metrics.filter((metric) => metric.field).map((metric) => metric.label);
  if (summaries.length > 0) parts.push(`Tổng hợp: ${summaries.join(", ")}`);
  return parts.length > 0 ? parts.join(" · ") : "Không lọc";
}
