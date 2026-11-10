import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { REPORT_TEMPLATES } from "@/app/(clinic)/reports/report-templates";
import { DATE_PRESETS } from "../domain/date-presets";
import { ReportDomainError } from "../domain/report-errors";
import { requirePermission, type ReportActor } from "./permissions";
import { getSavedReport, listSavedReports } from "./saved-report-service";

export const MAX_DASHBOARDS = 8;
export const MAX_WIDGETS = 24;
const NAME_MAX = 60;
const TITLE_MAX = 120;
const BODY_MAX = 1000;
const REF_PATTERN = /^(t:[a-z0-9-]{1,40}|s:[0-9a-f-]{36})$/i;
const ID_PATTERN = /^[0-9a-f-]{36}$/i;

export const WIDGET_KINDS = ["auto", "number", "chart", "table"] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];
const SIZE: Record<WidgetKind | "text", [number, number]> = { auto: [4, 6], number: [3, 4], chart: [6, 8], table: [12, 10], text: [12, 3] };

/** Bộ thẻ gợi ý cho dashboard mới của Kho. */
const DEFAULT_WIDGETS: Array<{ ref: string; kind: WidgetKind; x: number; y: number; w: number; h: number }> = [
  { ref: "t:stock-expiring", kind: "number", x: 0, y: 0, w: 4, h: 4 },
  { ref: "t:stock-low", kind: "number", x: 4, y: 0, w: 4, h: 4 },
  { ref: "t:stock-current", kind: "number", x: 8, y: 0, w: 4, h: 4 },
  { ref: "t:stock-by-location", kind: "chart", x: 0, y: 4, w: 6, h: 8 },
  { ref: "t:ledger-30d", kind: "chart", x: 6, y: 4, w: 6, h: 8 },
  { ref: "t:stock-expiring", kind: "table", x: 0, y: 12, w: 12, h: 10 },
];

export type DashboardWidget = {
  id: string; type: "report" | "text"; ref: string | null; kind: WidgetKind; title: string | null; body: string | null;
  x: number; y: number; w: number; h: number; name: string | null; definition: Record<string, unknown> | null;
};
export type Dashboard = { id: string; name: string; datePreset: string | null; widgets: DashboardWidget[] };

const invalid = (message: string) => new ReportDomainError("VALIDATION_ERROR", message);
const int = (value: unknown, min: number, max: number): value is number => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

function parseName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > NAME_MAX) throw invalid(`Tên dashboard phải từ 1 đến ${NAME_MAX} ký tự.`);
  return name;
}

function parseBox(item: Record<string, unknown>, fallback?: { w: number; h: number }): { x: number; y: number; w: number; h: number } {
  const x = item.x ?? 0; const y = item.y ?? 1000; const w = item.w ?? fallback?.w; const h = item.h ?? fallback?.h;
  if (!int(x, 0, 11) || !int(y, 0, 10_000) || !int(w, 1, 12) || !int(h, 2, 40) || x + w > 12) throw invalid("Bố cục không hợp lệ.");
  return { x, y, w, h };
}

function parseKind(value: unknown): WidgetKind {
  if (!WIDGET_KINDS.includes(value as WidgetKind)) throw invalid("Kiểu hiển thị không hợp lệ.");
  return value as WidgetKind;
}

function parseText(value: unknown, max: number, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > max) throw invalid(`${label} tối đa ${max} ký tự.`);
  return value.trim() || null;
}

async function findOwned(actor: ReportActor, prisma: PrismaClient, id: string) {
  const row = ID_PATTERN.test(id) ? await prisma.reportDashboard.findUnique({ where: { id } }) : null;
  if (!row || row.ownerId !== actor.id) throw new ReportDomainError("NOT_FOUND", "Không tìm thấy dashboard.");
  return row;
}

/** Dashboard của người dùng, mỗi thẻ báo cáo đã kèm định nghĩa để chạy; thẻ trỏ tới báo cáo không còn tồn tại hoặc hết quyền bị bỏ. */
export async function listDashboards(actor: ReportActor, prisma: PrismaClient): Promise<Dashboard[]> {
  requirePermission(actor, "report.view");
  const [rows, saved] = await Promise.all([
    prisma.reportDashboard.findMany({ where: { ownerId: actor.id }, orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }], include: { widgets: { orderBy: [{ y: "asc" }, { x: "asc" }, { createdAt: "asc" }, { id: "asc" }] } } }),
    listSavedReports(actor, prisma),
  ]);
  return rows.map((row) => ({
    id: row.id, name: row.name, datePreset: row.datePreset,
    widgets: row.widgets.flatMap((widget): DashboardWidget[] => {
      const base = { id: widget.id, kind: widget.kind as WidgetKind, title: widget.title, body: widget.body, x: widget.x, y: widget.y, w: widget.w, h: widget.h };
      if (widget.type === "text") return [{ ...base, type: "text", ref: null, name: null, definition: null }];
      const ref = widget.ref ?? "";
      if (ref.startsWith("t:")) {
        const template = REPORT_TEMPLATES.find((item) => item.key === ref.slice(2));
        return template ? [{ ...base, type: "report", ref, name: template.label, definition: template.definition }] : [];
      }
      const report = saved.find((item) => item.id === ref.slice(2));
      return report ? [{ ...base, type: "report", ref, name: report.name, definition: report.definition as unknown as Record<string, unknown> }] : [];
    }),
  }));
}

export async function createDashboard(actor: ReportActor, prisma: PrismaClient, body: { name?: unknown; withDefaults?: unknown }): Promise<{ id: string }> {
  requirePermission(actor, "report.create");
  const name = parseName(body.name);
  const existing = await prisma.reportDashboard.findMany({ where: { ownerId: actor.id }, select: { position: true } });
  if (existing.length >= MAX_DASHBOARDS) throw invalid(`Chỉ tạo tối đa ${MAX_DASHBOARDS} dashboard.`);
  const position = existing.reduce((max, item) => Math.max(max, item.position), -1) + 1;
  const row = await prisma.reportDashboard.create({
    data: { ownerId: actor.id, name, position, ...(body.withDefaults === true ? { widgets: { create: DEFAULT_WIDGETS.map((widget) => ({ type: "report", ...widget })) } } : {}) },
  });
  return { id: row.id };
}

export async function updateDashboard(actor: ReportActor, prisma: PrismaClient, id: string, body: { name?: unknown; datePreset?: unknown }): Promise<void> {
  requirePermission(actor, "report.create");
  const row = await findOwned(actor, prisma, id);
  const data: Prisma.ReportDashboardUpdateInput = {};
  if (body.name !== undefined) data.name = parseName(body.name);
  if (body.datePreset !== undefined) {
    if (body.datePreset !== null && !DATE_PRESETS.includes(body.datePreset as (typeof DATE_PRESETS)[number])) throw invalid("Mốc thời gian không hợp lệ.");
    data.datePreset = body.datePreset as string | null;
  }
  await prisma.reportDashboard.update({ where: { id: row.id }, data });
}

export async function deleteDashboard(actor: ReportActor, prisma: PrismaClient, id: string): Promise<void> {
  requirePermission(actor, "report.create");
  const row = await findOwned(actor, prisma, id);
  await prisma.reportDashboard.delete({ where: { id: row.id } });
}

export async function addWidget(actor: ReportActor, prisma: PrismaClient, dashboardId: string, input: Record<string, unknown>): Promise<{ id: string }> {
  requirePermission(actor, "report.create");
  const dashboard = await findOwned(actor, prisma, dashboardId);
  if (await prisma.reportWidget.count({ where: { dashboardId: dashboard.id } }) >= MAX_WIDGETS) throw invalid(`Mỗi dashboard tối đa ${MAX_WIDGETS} thẻ.`);
  if (input.type === "text") {
    const title = parseText(input.title, TITLE_MAX, "Tiêu đề"); const body = parseText(input.body, BODY_MAX, "Nội dung");
    if (!title && !body) throw invalid("Nhập tiêu đề hoặc nội dung cho thẻ văn bản.");
    const row = await prisma.reportWidget.create({ data: { dashboardId: dashboard.id, type: "text", kind: "auto", title, body, ...parseBox(input, { w: SIZE.text[0], h: SIZE.text[1] }) } });
    return { id: row.id };
  }
  if (input.type !== "report") throw invalid("Loại thẻ không hợp lệ.");
  const ref = input.ref;
  if (typeof ref !== "string" || !REF_PATTERN.test(ref)) throw invalid("Báo cáo không hợp lệ.");
  if (ref.startsWith("t:")) {
    if (!REPORT_TEMPLATES.some((item) => item.key === ref.slice(2))) throw new ReportDomainError("NOT_FOUND", "Không tìm thấy mẫu báo cáo.");
  } else {
    await getSavedReport(actor, prisma, ref.slice(2)); // NOT_FOUND nếu không thấy hoặc không có quyền
  }
  const kind = input.kind === undefined ? "auto" : parseKind(input.kind);
  const row = await prisma.reportWidget.create({ data: { dashboardId: dashboard.id, type: "report", ref, kind, ...parseBox(input, { w: SIZE[kind][0], h: SIZE[kind][1] }) } });
  return { id: row.id };
}

/** Lưu bố cục, kiểu hiển thị và nội dung văn bản của nhiều thẻ trong một transaction. */
export async function saveWidgets(actor: ReportActor, prisma: PrismaClient, dashboardId: string, input: unknown): Promise<void> {
  requirePermission(actor, "report.create");
  const dashboard = await findOwned(actor, prisma, dashboardId);
  const list = Array.isArray(input) ? input as Array<Record<string, unknown>> : null;
  if (!list || list.length > MAX_WIDGETS) throw invalid("Bố cục không hợp lệ.");
  const owned = new Map((await prisma.reportWidget.findMany({ where: { dashboardId: dashboard.id }, select: { id: true, type: true } })).map((row) => [row.id, row.type]));
  const seen = new Set<string>();
  const updates = list.map((item) => {
    const id = item.id;
    if (typeof id !== "string" || !owned.has(id) || seen.has(id)) throw invalid("Bố cục không hợp lệ.");
    seen.add(id);
    const data: Prisma.ReportWidgetUpdateInput = { kind: parseKind(item.kind), ...parseBox(item, { w: 0, h: 0 }) };
    if (owned.get(id) === "text") {
      const title = parseText(item.title, TITLE_MAX, "Tiêu đề"); const body = parseText(item.body, BODY_MAX, "Nội dung");
      if (!title && !body) throw invalid("Nhập tiêu đề hoặc nội dung cho thẻ văn bản.");
      data.title = title; data.body = body;
    }
    return prisma.reportWidget.update({ where: { id }, data });
  });
  await prisma.$transaction(updates);
}

export async function deleteWidget(actor: ReportActor, prisma: PrismaClient, dashboardId: string, widgetId: string): Promise<void> {
  requirePermission(actor, "report.create");
  const dashboard = await findOwned(actor, prisma, dashboardId);
  if (ID_PATTERN.test(widgetId)) await prisma.reportWidget.deleteMany({ where: { id: widgetId, dashboardId: dashboard.id } });
}
