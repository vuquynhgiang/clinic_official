import { z } from "zod";
import type { ReportRunResult } from "@/app/(clinic)/reports/report-templates";
import type { ReportActor } from "@/server/reports/application/permissions";
import { listAvailableDatasets, runReport } from "@/server/reports/application/report-service";
import { CLINIC_TIME_ZONE, formatDateOnlyVi } from "@/shared/clinic-date";
import type { AssistantCard, AssistantTool, ToolOutput } from "../domain/assistant-types";

const CARD_ROWS = 10;

const DEFINITION_HELP = [
  "Chuỗi JSON mô tả báo cáo, chỉ dùng khóa trường lấy từ liet_ke_nguon_bao_cao. Các khóa (tất cả tùy chọn trừ dataset):",
  "dataset (khóa nguồn dữ liệu); columns (mảng khóa trường hiển thị khi không nhóm); ",
  "Cách chọn preset theo lời người dùng: \"tuần qua\", \"7 ngày qua\", \"một tuần gần đây\" → last_7_days; \"tuần trước\" → last_week (tuần lịch trước); \"tuần này\" → this_week; \"tháng qua\" → last_30_days; \"tháng trước\" → last_month.",
  "dateFilter {field (trường ngày), preset} với preset một trong today, yesterday, this_week, last_week, this_month, last_month, this_quarter, last_quarter, this_year, last_year, last_7_days, last_15_days, last_30_days, next_7_days, next_15_days, next_30_days — hoặc thay preset bằng from và to dạng YYYY-MM-DD;",
  "filters {match: \"all\"|\"any\", rules: [{field, op, value}]} — op văn bản: contains, not_contains, is, is_not, starts_with, ends_with, in; op số: eq, neq, gt, gte, lt, lte, between (value là mảng [từ, đến]); op enum: is, is_not, in, not_in (value là giá trị trong options, hoặc mảng cho in/not_in);",
  "groupBy (tối đa 3 khóa trường có groupable); orderBy [{field, dir: asc|desc}]; ",
  "summaries [{field (trường số aggregatable), fn: sum|avg|min|max|count}] — cột kết quả đặt tên <field>_<fn>; khi có groupBy luôn có thêm cột count (số dòng);",
  "chart {type: bar|line|pie, axis (khóa trường nhóm hoặc cột), value (cột số, ví dụ qtyOnHand_sum hoặc count)}.",
  "Ví dụ: {\"dataset\":\"stock_by_location\",\"groupBy\":[\"locationCode\"],\"summaries\":[{\"field\":\"qtyOnHand\",\"fn\":\"sum\"}],\"chart\":{\"type\":\"bar\",\"axis\":\"locationCode\",\"value\":\"qtyOnHand_sum\"}}",
].join("\n");

const runSchema = z.object({ definition_json: z.string().min(2).max(6_000) });

/** Báo cáo chạy với quyền thật của người chat khi RBAC bật enforce; chưa bật thì không có danh sách và cho qua như trước. */
function actorOf(actor: { doctorId: string; effective?: ReadonlySet<string> }): ReportActor { return { id: actor.doctorId, ...(actor.effective ? { permissions: actor.effective } : {}) }; }

const formatDateTime = (iso: string) => new Intl.DateTimeFormat("vi-VN", { timeZone: CLINIC_TIME_ZONE, dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

function displayCell(value: string | number | null, kind: string, options?: Array<{ value: string; label: string }>): string | number | null {
  if (value === null || value === undefined) return null;
  if (kind === "date") return formatDateOnlyVi(String(value));
  if (kind === "datetime") return formatDateTime(String(value));
  if (kind === "enum") return options?.find((option) => option.value === value)?.label ?? String(value);
  return value;
}

const liet_ke: AssistantTool = {
  name: "liet_ke_nguon_bao_cao",
  label: "Xem nguồn dữ liệu báo cáo",
  description: "Liệt kê các nguồn dữ liệu báo cáo động mà người dùng được dùng, cùng các trường (khóa, nhãn, kiểu, có lọc/nhóm/tổng hợp được không, giá trị enum). Gọi trước chay_bao_cao_dong để biết khóa trường hợp lệ. Chỉ đọc.",
  parameters: { type: "object", properties: {} },
  permission: "report.read",
  async run(_args, { actor }): Promise<ToolOutput> {
    const datasets = listAvailableDatasets(actorOf(actor)).map((dataset) => ({
      key: dataset.key, label: dataset.label,
      fields: dataset.fields.map((field) => ({
        key: field.key, label: field.label, kind: field.kind,
        ...(field.filterable ? { filterable: true } : {}), ...(field.sortable ? { sortable: true } : {}),
        ...(field.groupable ? { groupable: true } : {}), ...(field.aggregatable ? { aggregatable: true } : {}),
        ...(field.options ? { options: field.options.map((option) => `${option.value} = ${option.label}`) } : {}),
      })),
    }));
    return { data: { datasets }, card: null };
  },
};

const chay: AssistantTool = {
  name: "chay_bao_cao_dong",
  label: "Chạy báo cáo",
  description: "Chạy một báo cáo động theo định nghĩa và hiển thị kết quả (con số, biểu đồ, bảng) cho người dùng kèm nút lưu hoặc thêm vào dashboard. Chỉ đọc, không ghi dữ liệu. Bạn KHÔNG nhìn thấy các dòng kết quả, chỉ biết mô tả và số dòng; đừng bịa số liệu, hãy nói người dùng xem trên thẻ. Nếu báo lỗi tham số, sửa định nghĩa theo thông báo rồi thử lại. Cần gọi liet_ke_nguon_bao_cao trước nếu chưa biết khóa trường.",
  parameters: { type: "object", properties: { definition_json: { type: "string", description: DEFINITION_HELP } }, required: ["definition_json"] },
  permission: "report.read",
  async run(args, { actor, prisma }): Promise<ToolOutput> {
    const input = runSchema.parse(args ?? {});
    let definition: unknown;
    try { definition = JSON.parse(input.definition_json); } catch { return { data: { status: "error", message: "definition_json không phải JSON hợp lệ." }, card: null }; }
    if (!definition || typeof definition !== "object" || Array.isArray(definition)) return { data: { status: "error", message: "definition_json phải là một đối tượng JSON." }, card: null };
    // ReportDomainError (validation, quyền dataset) được tool-runner trả lại cho mô hình dưới dạng thông báo để sửa và thử lại.
    const result = await runReport(actorOf(actor), prisma, { definition, page: 1, pageSize: CARD_ROWS }) as ReportRunResult;
    const dataset = listAvailableDatasets(actorOf(actor)).find((item) => item.key === result.dataset);
    const fieldOf = (key: string) => dataset?.fields.find((field) => field.key === key);

    const columns = result.columns.map((column) => ({ key: column.key, label: column.label, ...(column.kind === "number" ? { align: "right" as const } : {}) }));
    const rows = result.rows.map((row) => Object.fromEntries(result.columns.map((column) => [column.key, displayCell(row[column.key] ?? null, column.kind, fieldOf(column.key)?.options)])));
    const totals = result.totals ? Object.entries(result.totals).map(([key, value]) => ({ label: result.columns.find((column) => column.key === key)?.label ?? key, value })) : [];
    const chart = result.chart ? {
      type: result.chart.type, axisLabel: result.chart.axis.label, valueLabel: result.chart.value.label,
      points: result.chart.points.map((point) => ({ label: String(displayCell(point.label, result.chart!.axis.kind, fieldOf(result.chart!.axis.key)?.options) ?? "—"), value: point.value })),
    } : null;

    const card: AssistantCard = {
      type: "report", title: `Báo cáo ${dataset?.label ?? result.dataset}`, description: result.description, definition: definition as Record<string, unknown>,
      mode: result.mode, columns, rows, totalRows: result.totalRows, totals, chart,
      note: result.totalRows > rows.length && !chart ? `Hiển thị ${rows.length}/${result.totalRows} dòng đầu. Mở đầy đủ để xem hết.` : undefined,
    };
    // Chủ đích không đưa dòng dữ liệu hay con số tổng hợp lại cho mô hình: kết quả chỉ hiển thị trực tiếp cho người dùng.
    return { data: { status: "ok", description: result.description, total_rows: result.totalRows, columns: result.columns.map((column) => column.label), displayed_to_user: true }, card };
  },
};

export const REPORT_TOOLS: readonly AssistantTool[] = [liet_ke, chay];
