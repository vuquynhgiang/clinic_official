import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { clinicToday, dateToDateOnly } from "@/shared/clinic-date";
import { clinicDayEndUtc, clinicDayStartUtc } from "@/server/inventory/domain/inventory-report-command";
import type { DatasetDef, FieldDef, FieldKind } from "../domain/dataset-catalog";
import { describePlan, MAX_PAGE_SIZE, MAX_REPORT_ROWS, planReport, type PlannedRule, type ReportPlan } from "../domain/report-definition";
import { ReportDomainError } from "../domain/report-errors";

const STATEMENT_TIMEOUT_MS = 15_000;

export type ReportColumn = { key: string; label: string; kind: FieldKind };
export type ReportRunResult = {
  dataset: string;
  mode: "table" | "grouped";
  columns: ReportColumn[];
  rows: Array<Record<string, string | number | null>>;
  totals: Record<string, number | null> | null;
  /** Dữ liệu biểu đồ: tối đa 100 điểm đầu của toàn bộ kết quả (không theo trang), cùng thứ tự sắp xếp. */
  chart: { type: "pie" | "bar" | "line"; axis: ReportColumn; value: ReportColumn; points: Array<{ label: string | number | null; value: number | null }> } | null;
  totalRows: number;
  page: number;
  pageSize: number;
  totalPages: number;
  description: string;
  clinicDate: string;
  generatedAt: string;
};

/** Tên cột chỉ lấy từ catalog/kế hoạch đã kiểm tra (chỉ chữ cái và "_"), không bao giờ từ giá trị người dùng. */
function ident(key: string): Prisma.Sql {
  if (!/^[A-Za-z_]+$/.test(key)) throw new Error(`Tên cột không an toàn: ${key}`);
  return Prisma.raw(`"${key}"`);
}
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

function ruleSql(rule: PlannedRule): Prisma.Sql {
  const column = ident(rule.field.key);
  const value = rule.value;
  switch (rule.op) {
    case "is": return rule.field.kind === "enum" ? Prisma.sql`${column} = ${value as string}` : Prisma.sql`lower(${column}) = lower(${value as string})`;
    case "is_not": return rule.field.kind === "enum" ? Prisma.sql`${column} IS DISTINCT FROM ${value as string}` : Prisma.sql`lower(${column}) IS DISTINCT FROM lower(${value as string})`;
    case "contains": return Prisma.sql`${column} ILIKE ${`%${escapeLike(value as string)}%`} ESCAPE '\\'`;
    case "not_contains": return Prisma.sql`NOT COALESCE(${column} ILIKE ${`%${escapeLike(value as string)}%`} ESCAPE '\\', false)`;
    case "starts_with": return Prisma.sql`${column} ILIKE ${`${escapeLike(value as string)}%`} ESCAPE '\\'`;
    case "ends_with": return Prisma.sql`${column} ILIKE ${`%${escapeLike(value as string)}`} ESCAPE '\\'`;
    case "in": return Prisma.sql`${column} IN (${Prisma.join(value as string[])})`;
    case "not_in": return Prisma.sql`${column} IS NULL OR ${column} NOT IN (${Prisma.join(value as string[])})`;
    case "eq": return Prisma.sql`${column} = ${value as number}`;
    case "neq": return Prisma.sql`${column} IS DISTINCT FROM ${value as number}`;
    case "gt": return Prisma.sql`${column} > ${value as number}`;
    case "gte": return Prisma.sql`${column} >= ${value as number}`;
    case "lt": return Prisma.sql`${column} < ${value as number}`;
    case "lte": return Prisma.sql`${column} <= ${value as number}`;
    case "between": return Prisma.sql`${column} BETWEEN ${(value as [number, number])[0]} AND ${(value as [number, number])[1]}`;
    default: throw new Error(`Toán tử chưa hỗ trợ: ${rule.op}`);
  }
}

function whereSql(plan: ReportPlan): Prisma.Sql {
  const conditions: Prisma.Sql[] = [];
  if (plan.rules.length > 0) conditions.push(Prisma.sql`(${Prisma.join(plan.rules.map((rule) => Prisma.sql`(${ruleSql(rule)})`), plan.match === "all" ? " AND " : " OR ")})`);
  if (plan.dateFilter) {
    const column = ident(plan.dateFilter.field.key);
    const { from, to } = plan.dateFilter.range;
    conditions.push(plan.dateFilter.field.kind === "date"
      ? Prisma.sql`${column} BETWEEN ${from}::date AND ${to}::date`
      : Prisma.sql`${column} >= ${clinicDayStartUtc(from)} AND ${column} < ${clinicDayEndUtc(to)}`);
  }
  return conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}` : Prisma.empty;
}

function aggregateSql(metric: ReportPlan["metrics"][number]): Prisma.Sql {
  if (metric.fn === "count") return metric.field ? Prisma.sql`COUNT(${ident(metric.field.key)})::float8` : Prisma.sql`COUNT(*)::float8`;
  const column = ident(metric.field!.key);
  switch (metric.fn) {
    case "sum": return Prisma.sql`SUM(${column})::float8`;
    case "avg": return Prisma.sql`AVG(${column})::float8`;
    case "min": return Prisma.sql`MIN(${column})::float8`;
    default: return Prisma.sql`MAX(${column})::float8`;
  }
}

function normalizeValue(value: unknown, kind: FieldKind | "metric"): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Date) return kind === "date" ? dateToDateOnly(value) : value.toISOString();
  if (typeof value === "number" || typeof value === "string") return value;
  return String(value);
}

export class PrismaReportEngine {
  constructor(private readonly prisma: PrismaClient) {}

  async run(input: unknown, dataset: DatasetDef, options: { page: number; pageSize: number; all?: boolean }, now = new Date()): Promise<ReportRunResult> {
    const today = clinicToday(now);
    const plan = planReport(input, dataset, today);
    // `all`: lấy toàn bộ (xuất file), vẫn bị giới hạn MAX_REPORT_ROWS bên dưới.
    let pageSize = options.all ? MAX_REPORT_ROWS : Math.min(Math.max(1, Math.trunc(options.pageSize)), MAX_PAGE_SIZE);
    const requestedPage = options.all ? 1 : Math.max(1, Math.trunc(options.page));
    const base = dataset.base({ today });
    const where = whereSql(plan);

    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`);
      const grouped = plan.mode === "grouped";
      const groupCols = plan.groupBy.map((field) => ident(field.key));
      const total = grouped
        ? await tx.$queryRaw<Array<{ n: bigint }>>(Prisma.sql`SELECT COUNT(*) AS n FROM (SELECT 1 FROM (${base}) t ${where} GROUP BY ${Prisma.join(groupCols)}) g`)
        : await tx.$queryRaw<Array<{ n: bigint }>>(Prisma.sql`SELECT COUNT(*) AS n FROM (${base}) t ${where}`);
      const totalRows = Number(total[0]?.n ?? 0);
      if (totalRows > MAX_REPORT_ROWS) throw new ReportDomainError("VALIDATION_ERROR", `Báo cáo có ${totalRows} dòng, vượt giới hạn ${MAX_REPORT_ROWS}. Hãy thu hẹp bộ lọc.`);
      if (options.all) pageSize = Math.max(1, totalRows);
      const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
      const page = Math.min(requestedPage, totalPages);

      const orderParts = (plan.orderBy.length > 0 ? plan.orderBy : grouped ? [] : dataset.defaultOrder.map((order) => ({ key: order.field, dir: order.dir })))
        .map((order) => Prisma.sql`${ident(order.key)} ${Prisma.raw(order.dir === "desc" ? "DESC" : "ASC")} NULLS LAST`);
      if (!grouped) orderParts.push(Prisma.sql`"id" ASC`);
      const orderSql = orderParts.length > 0 ? Prisma.sql`ORDER BY ${Prisma.join(orderParts)}` : Prisma.empty;

      const columns: ReportColumn[] = grouped
        ? [...plan.groupBy.map((field) => ({ key: field.key, label: field.label, kind: field.kind })), ...plan.metrics.map((metric) => ({ key: metric.key, label: metric.label, kind: "number" as FieldKind }))]
        : [...plan.columns.map((field) => ({ key: field.key, label: field.label, kind: field.kind }))];
      const selectSql = grouped
        ? Prisma.join([...groupCols, ...plan.metrics.map((metric) => Prisma.sql`${aggregateSql(metric)} AS ${ident(metric.key)}`)])
        : Prisma.join(plan.columns.map((field) => ident(field.key)));
      const selectRows = (limit: number, offset: number) => tx.$queryRaw<Array<Record<string, unknown>>>(
        Prisma.sql`SELECT ${selectSql} FROM (${base}) t ${where} ${grouped ? Prisma.sql`GROUP BY ${Prisma.join(groupCols)}` : Prisma.empty} ${orderSql} LIMIT ${limit} OFFSET ${offset}`,
      );
      const rowsRaw = await selectRows(pageSize, (page - 1) * pageSize);
      const rows = rowsRaw.map((row) => Object.fromEntries(columns.map((column) => [column.key, normalizeValue(row[column.key], column.kind)])));

      let totals: ReportRunResult["totals"] = null;
      if (!grouped && plan.metrics.length > 0) {
        const raw = await tx.$queryRaw<Array<Record<string, unknown>>>(
          Prisma.sql`SELECT ${Prisma.join(plan.metrics.map((metric) => Prisma.sql`${aggregateSql(metric)} AS ${ident(metric.key)}`))} FROM (${base}) t ${where}`,
        );
        totals = Object.fromEntries(plan.metrics.map((metric) => [metric.key, normalizeValue(raw[0]?.[metric.key], "metric") as number | null]));
      }
      let chart: ReportRunResult["chart"] = null;
      if (plan.chart) {
        const axis = columns.find((column) => column.key === plan.chart!.axis)!;
        const value = columns.find((column) => column.key === plan.chart!.value)!;
        const chartRows = options.all || (page === 1 && pageSize >= 100 && totalRows <= pageSize) ? rowsRaw : await selectRows(100, 0);
        chart = { type: plan.chart.type, axis, value, points: chartRows.slice(0, 100).map((row) => ({ label: normalizeValue(row[axis.key], axis.kind), value: normalizeValue(row[value.key], value.kind) as number | null })) };
      }
      return { dataset: dataset.key, mode: plan.mode, columns, rows, totals, chart, totalRows, page, pageSize, totalPages, description: describePlan(plan), clinicDate: today, generatedAt: now.toISOString() };
    }, { timeout: STATEMENT_TIMEOUT_MS + 5_000 });
  }

  /** Giá trị thật của một trường để chọn trong bộ lọc (tối đa 100, có tìm chữ). */
  async distinctValues(dataset: DatasetDef, fieldKey: string, query: string, now = new Date()): Promise<string[]> {
    const field: FieldDef | undefined = dataset.fields.find((item) => item.key === fieldKey);
    if (!field || !field.lookup) throw new ReportDomainError("VALIDATION_ERROR", "Trường này không có danh sách giá trị.");
    const base = dataset.base({ today: clinicToday(now) });
    const column = ident(field.key);
    const term = query.trim().slice(0, 100);
    const rows = await this.prisma.$queryRaw<Array<{ v: string }>>(
      Prisma.sql`SELECT DISTINCT ${column} AS v FROM (${base}) t WHERE ${column} IS NOT NULL ${term ? Prisma.sql`AND ${column} ILIKE ${`%${escapeLike(term)}%`} ESCAPE '\\'` : Prisma.empty} ORDER BY 1 LIMIT 100`,
    );
    return rows.map((row) => row.v);
  }
}
