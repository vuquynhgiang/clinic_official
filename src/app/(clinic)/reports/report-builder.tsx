"use client";

import { useStickyOffset } from "@/app/components/use-sticky-offset";
import { useMemo, useState } from "react";
import { App, AutoComplete, Alert, Button, Checkbox, DatePicker, Dropdown, Flex, Input, InputNumber, Modal, Popconfirm, Segmented, Select, Space, Spin, Transfer, Typography, type TableColumnsType } from "antd";
import { ArrowLeftOutlined, CheckOutlined, DeleteOutlined, EditOutlined, ExportOutlined, PlayCircleOutlined, PlusOutlined, PushpinOutlined, ReloadOutlined, SaveOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { PageHeading } from "@/app/components/page-heading";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { ReportChart } from "./report-chart";
import { formatValue, PRESETS } from "./report-format";
import { CLINIC_TIME_ZONE } from "@/shared/clinic-date";
import { REPORT_TEMPLATES, type ReportDatasetInfo, type ReportFieldInfo, type ReportRunResult, type SavedReportInfo } from "./report-templates";
import { Note } from "@/app/components/note";

const { Text } = Typography;

type Rule = { id: number; field: string; op: string; value: unknown };
type Draft = {
  dataset: string; columns: string[];
  dateField: string; datePreset: string; dateRange: [string, string] | null;
  match: "all" | "any"; rules: Rule[];
  groupBy: string[]; orderBy: Array<{ field: string; dir: "asc" | "desc" }>;
  summaries: Array<{ field: string; fn: string }>;
  chart: { type: string; axis: string; value: string };
};

const FN_OPTIONS = [{ value: "sum", label: "Tổng" }, { value: "avg", label: "Trung bình" }, { value: "min", label: "Nhỏ nhất" }, { value: "max", label: "Lớn nhất" }, { value: "count", label: "Đếm" }];
const OPS: Record<string, Array<{ value: string; label: string }>> = {
  text: [{ value: "contains", label: "chứa" }, { value: "not_contains", label: "không chứa" }, { value: "is", label: "là" }, { value: "is_not", label: "không phải" }, { value: "starts_with", label: "bắt đầu bằng" }, { value: "ends_with", label: "kết thúc bằng" }, { value: "in", label: "thuộc danh sách" }],
  number: [{ value: "eq", label: "=" }, { value: "neq", label: "≠" }, { value: "gt", label: ">" }, { value: "gte", label: "≥" }, { value: "lt", label: "<" }, { value: "lte", label: "≤" }, { value: "between", label: "trong khoảng" }],
  enum: [{ value: "is", label: "là" }, { value: "is_not", label: "không phải" }, { value: "in", label: "thuộc" }, { value: "not_in", label: "không thuộc" }],
};

let ruleSeq = 1;

function draftFromDefinition(definition: Record<string, unknown>): Draft {
  const filters = (definition.filters ?? {}) as { match?: "all" | "any"; rules?: Array<{ field: string; op: string; value: unknown }> };
  const dateFilter = definition.dateFilter as { field: string; preset?: string; from?: string; to?: string } | undefined;
  return {
    dataset: String(definition.dataset),
    columns: (definition.columns as string[] | undefined) ?? [],
    dateField: dateFilter?.field ?? "", datePreset: dateFilter ? (dateFilter.preset ?? "custom") : "",
    dateRange: dateFilter && !dateFilter.preset && dateFilter.from && dateFilter.to ? [dateFilter.from, dateFilter.to] : null,
    match: filters.match ?? "all", rules: (filters.rules ?? []).map((rule) => ({ id: ruleSeq++, ...rule })),
    groupBy: (definition.groupBy as string[] | undefined) ?? [], orderBy: (definition.orderBy as Draft["orderBy"] | undefined) ?? [],
    summaries: (definition.summaries as Draft["summaries"] | undefined) ?? [],
    chart: (definition.chart as Draft["chart"] | undefined) ?? { type: "", axis: "", value: "" },
  };
}

function ruleComplete(rule: Rule): boolean {
  if (!rule.field || !rule.op) return false;
  const value = rule.value;
  if (rule.op === "between") return Array.isArray(value) && value.length === 2 && value.every((item) => typeof item === "number");
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  return typeof value === "string" && value.trim() !== "";
}

/** null nếu định nghĩa chưa hoàn chỉnh, kèm lý do. */
function buildDefinition(draft: Draft): { definition: Record<string, unknown> } | { error: string } {
  if (draft.groupBy.length === 0 && draft.columns.length === 0) return { error: "Chọn ít nhất một cột hiển thị hoặc một trường để nhóm." };
  if (draft.rules.some((rule) => !ruleComplete(rule))) return { error: "Hoàn thiện hoặc xóa các điều kiện lọc còn trống." };
  if (draft.datePreset === "custom" && !draft.dateRange) return { error: "Chọn khoảng ngày cho bộ lọc ngày." };
  if (draft.datePreset && !draft.dateField) return { error: "Chọn trường ngày cho bộ lọc ngày." };
  if (draft.summaries.some((summary) => !summary.field || !summary.fn)) return { error: "Hoàn thiện hoặc xóa các dòng tổng hợp còn trống." };
  if (draft.orderBy.some((order) => !order.field)) return { error: "Hoàn thiện hoặc xóa các dòng sắp xếp còn trống." };
  if (draft.chart.type && (!draft.chart.axis || !draft.chart.value)) return { error: "Chọn cột nhãn và cột giá trị cho biểu đồ." };
  return {
    definition: {
      dataset: draft.dataset, columns: draft.columns,
      ...(draft.datePreset ? { dateFilter: draft.datePreset === "custom" ? { field: draft.dateField, from: draft.dateRange![0], to: draft.dateRange![1] } : { field: draft.dateField, preset: draft.datePreset } } : {}),
      filters: { match: draft.match, rules: draft.rules.map(({ field, op, value }) => ({ field, op, value })) },
      groupBy: draft.groupBy, orderBy: draft.orderBy, summaries: draft.summaries,
      ...(draft.chart.type ? { chart: draft.chart } : {}),
    },
  };
}

function RuleValue({ rule, field, dataset, onChange }: { rule: Rule; field: ReportFieldInfo | undefined; dataset: string; onChange: (value: unknown) => void }) {
  const [suggestions, setSuggestions] = useState<string[]>([]);
  if (!field) return <Input disabled placeholder="Chọn cột trước" />;
  async function suggest(query: string) {
    const result = await apiFetch<{ values?: string[] }>(`/api/reports/values?dataset=${encodeURIComponent(dataset)}&field=${encodeURIComponent(field!.key)}&q=${encodeURIComponent(query)}`);
    if (result.ok) setSuggestions(result.data.values ?? []);
  }
  if (field.kind === "number") {
    if (rule.op === "between") {
      const [from, to] = Array.isArray(rule.value) ? (rule.value as [number | null, number | null]) : [null, null];
      return (
        <Space.Compact style={{ width: "100%" }}>
          <InputNumber style={{ width: "50%" }} placeholder="Từ" value={from} onChange={(next) => onChange([next, to])} />
          <InputNumber style={{ width: "50%" }} placeholder="Đến" value={to} onChange={(next) => onChange([from, next])} />
        </Space.Compact>
      );
    }
    return <InputNumber style={{ width: "100%" }} value={typeof rule.value === "number" ? rule.value : null} onChange={(next) => onChange(next)} />;
  }
  if (field.kind === "enum") {
    const multiple = rule.op === "in" || rule.op === "not_in";
    return <Select style={{ width: "100%" }} mode={multiple ? "multiple" : undefined} value={(multiple ? (Array.isArray(rule.value) ? rule.value : []) : (rule.value as string | undefined)) as string | string[] | undefined} onChange={onChange} options={field.options?.map((option) => ({ value: option.value, label: option.label }))} placeholder="Chọn giá trị" />;
  }
  if (rule.op === "in") return <Select style={{ width: "100%" }} mode="tags" tokenSeparators={[","]} value={Array.isArray(rule.value) ? (rule.value as string[]) : []} onChange={onChange} placeholder="Nhập rồi Enter" />;
  if (field.lookup) {
    return <AutoComplete style={{ width: "100%" }} value={typeof rule.value === "string" ? rule.value : ""} options={suggestions.map((value) => ({ value }))} onSearch={(query) => { onChange(query); void suggest(query); }} onFocus={() => void suggest(typeof rule.value === "string" ? rule.value : "")} onChange={onChange} placeholder="Nhập hoặc chọn" />;
  }
  return <Input value={typeof rule.value === "string" ? rule.value : ""} onChange={(event) => onChange(event.target.value)} placeholder="Giá trị" />;
}

export function ReportBuilder({ datasets, initialSource, initialDefinition, initialResult, initialError = "", initialSaved, currentUserName }: { datasets: ReportDatasetInfo[]; initialSource: string; initialDefinition?: Record<string, unknown>; initialResult: ReportRunResult | null; initialError?: string; initialSaved: SavedReportInfo[]; currentUserName: string }) {
  const initialSavedReport = initialSource.startsWith("s:") ? initialSaved.find((item) => item.id === initialSource.slice(2)) : undefined;
  const initialTemplate = REPORT_TEMPLATES.find((template) => `t:${template.key}` === initialSource) ?? REPORT_TEMPLATES[0];
  const [draft, setDraft] = useState<Draft>(() => draftFromDefinition(initialDefinition ?? initialSavedReport?.definition ?? initialTemplate.definition));
  const [sourceValue, setSourceValue] = useState(initialDefinition ? "custom" : initialSavedReport ? initialSource : `t:${initialTemplate.key}`);
  const [result, setResult] = useState<ReportRunResult | null>(initialResult);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState(initialError);
  const [saved, setSaved] = useState<SavedReportInfo[]>(initialSaved);
  const [activeSavedId, setActiveSavedId] = useState(initialSavedReport?.id ?? "");
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveShared, setSaveShared] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dashboards, setDashboards] = useState<Array<{ id: string; name: string }>>([]);
  const { message } = App.useApp();
  const [view, setView] = useState<"result" | "edit">("result");
  const [step, setStep] = useState(0);
  const [visited, setVisited] = useState<number[]>([]);
  const [dirty, setDirty] = useState(Boolean(initialDefinition));
  const readOnly = useWriteLocked("report.create", useSubscriptionReadOnly());

  const dataset = datasets.find((item) => item.key === draft.dataset) ?? datasets[0];
  const fields = dataset?.fields ?? [];
  const fieldOf = (key: string) => fields.find((item) => item.key === key);
  const grouped = draft.groupBy.length > 0;
  const dateFields = fields.filter((field) => field.kind === "date" || field.kind === "datetime");
  const metricKeys = [...(grouped ? [{ value: "count", label: "Số dòng" }] : []), ...draft.summaries.filter((summary) => summary.field && summary.fn).map((summary) => ({ value: `${summary.field}_${summary.fn}`, label: `${FN_OPTIONS.find((fn) => fn.value === summary.fn)?.label} ${fieldOf(summary.field)?.label ?? ""}` }))];
  const orderOptions = grouped ? [...draft.groupBy.map((key) => ({ value: key, label: fieldOf(key)?.label ?? key })), ...metricKeys] : [...fields.filter((field) => field.sortable).map((field) => ({ value: field.key, label: field.label })), ...metricKeys];

  const numericOutputs = [...metricKeys, ...(grouped ? [] : draft.columns.filter((key) => fieldOf(key)?.kind === "number").map((key) => ({ value: key, label: fieldOf(key)?.label ?? key })))];
  const axisOutputs = grouped ? draft.groupBy.map((key) => ({ value: key, label: fieldOf(key)?.label ?? key })) : draft.columns.map((key) => ({ value: key, label: fieldOf(key)?.label ?? key }));
  const activeSaved = saved.find((item) => item.id === activeSavedId);

  const update = (patch: Partial<Draft>) => { setDirty(true); setDraft((current) => ({ ...current, ...patch })); };
  const updateRule = (id: number, patch: Partial<Rule>) => update({ rules: draft.rules.map((rule) => rule.id === id ? { ...rule, ...patch } : rule) });

  async function run(page = 1, nextDraft = draft) {
    const built = buildDefinition(nextDraft);
    if ("error" in built) { setError(built.error); return; }
    setLoading(true); setError(""); setView("result");
    const response = await apiFetch<ReportRunResult>("/api/reports/run", { method: "POST", body: { definition: built.definition, page, pageSize: 20 } });
    setLoading(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể chạy báo cáo.")); return; }
    setResult(response.data);
  }

  async function exportCsv() {
    const built = buildDefinition(draft);
    if ("error" in built) { setError(built.error); return; }
    setExporting(true); setError("");
    try {
      const response = await fetch("/api/reports/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ definition: built.definition, format: "csv" }) });
      if (!response.ok) {
        const body = await response.json() as { error?: { message?: string } };
        throw new Error(body.error?.message ?? "Không thể xuất CSV.");
      }
      const disposition = response.headers.get("content-disposition") ?? "";
      const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? "bao-cao.csv";
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = filename;
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể xuất CSV."); }
    finally { setExporting(false); }
  }

  function loadSource(value: string) {
    const [kind, id] = [value.slice(0, 2), value.slice(2)];
    const definition = kind === "t:" ? REPORT_TEMPLATES.find((item) => item.key === id)?.definition : saved.find((item) => item.id === id)?.definition;
    if (!definition) return;
    const next = draftFromDefinition(definition);
    setSourceValue(value); setActiveSavedId(kind === "s:" ? id : ""); setDraft(next); setDirty(false); void run(1, next);
  }

  async function refreshSaved() {
    const response = await apiFetch<{ items: SavedReportInfo[] }>("/api/reports/saved");
    if (response.ok) setSaved(response.data.items);
  }

  async function saveReport(mode: "new" | "update") {
    const built = buildDefinition(draft);
    if ("error" in built) { setError(built.error); return; }
    if (mode === "new" && !saveName.trim()) { setError("Nhập tên báo cáo."); return; }
    setSaving(true); setError("");
    const response = mode === "update" && activeSaved
      ? await apiFetch<{ item: SavedReportInfo }>(`/api/reports/saved/${activeSaved.id}`, { method: "PATCH", body: { definition: built.definition } })
      : await apiFetch<{ item: SavedReportInfo }>("/api/reports/saved", { method: "POST", body: { name: saveName.trim(), definition: built.definition, shared: saveShared }, idempotencyKey: crypto.randomUUID() });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể lưu báo cáo.")); return; }
    await refreshSaved();
    setSaveOpen(false); setSaveName(""); setSaveShared(false);
    setActiveSavedId(response.data.item.id); setSourceValue(`s:${response.data.item.id}`); setDirty(false);
  }

  async function deleteReport() {
    if (!activeSaved) return;
    const response = await apiFetch(`/api/reports/saved/${activeSaved.id}`, { method: "DELETE" });
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể xóa báo cáo.")); return; }
    await refreshSaved();
    setActiveSavedId(""); setSourceValue(`t:${REPORT_TEMPLATES[0].key}`); loadSource(`t:${REPORT_TEMPLATES[0].key}`);
  }

  function changeDataset(key: string) {
    const next: Draft = { dataset: key, columns: [], dateField: "", datePreset: "", dateRange: null, match: "all", rules: [], groupBy: [], orderBy: [], summaries: [], chart: { type: "", axis: "", value: "" } };
    setDraft(next); setResult(null); setError(""); setDirty(true);
  }

  const resultColumns: TableColumnsType<Record<string, string | number | null>> = useMemo(() => (result?.columns ?? []).map((column) => {
    const field = fields.find((item) => item.key === column.key);
    const sortKey = column.key;
    const sortable = result?.mode === "grouped" ? true : Boolean(field?.sortable);
    const active = draft.orderBy[0]?.field === sortKey ? draft.orderBy[0].dir : null;
    return {
      title: column.label, dataIndex: column.key, key: column.key, align: column.kind === "number" ? "right" as const : undefined,
      render: (value: string | number | null) => formatValue(value, column.kind, field),
      ...(sortable ? { sorter: true, sortOrder: active === "asc" ? "ascend" as const : active === "desc" ? "descend" as const : null, showSorterTooltip: false } : {}),
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- cột theo kết quả đang hiển thị và thứ tự sắp xếp đã áp dụng.
  }), [result, draft.orderBy, dataset]);

  // Tổng hợp của báo cáo (vd Tổng Số lượng tồn) hiện dưới dòng thông tin báo cáo, số in đậm.
  const stickyOffset = useStickyOffset(".settings-top");
  const totalItems = result?.totals ? Object.entries(result.totals).map(([key, value]) => ({ label: metricKeys.find((metric) => metric.value === key)?.label ?? key, value: new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value ?? 0)) })) : [];

  if (!dataset) return <Note>Bạn chưa có dataset nào để lập báo cáo.</Note>;

  const builtState = buildDefinition(draft);
  const filterCount = draft.rules.length + (draft.datePreset ? 1 : 0);
  // Mỗi bước "xong" khi đã được xem qua và cấu hình hiện tại hợp lệ; bước 1 bắt buộc có cột hoặc nhóm.
  const stepValid = [
    draft.groupBy.length > 0 || draft.columns.length > 0,
    draft.rules.every(ruleComplete) && !(draft.datePreset === "custom" && !draft.dateRange) && !(draft.datePreset && !draft.dateField),
    draft.orderBy.every((order) => order.field),
    draft.summaries.every((summary) => summary.field && summary.fn),
    !draft.chart.type || Boolean(draft.chart.axis && draft.chart.value),
  ];
  const stepDone = stepValid.map((valid, index) => valid && visited.includes(index));
  const goStep = (next: number) => { setVisited((current) => (current.includes(step) ? current : [...current, step])); setStep(next); };
  const openEditor = () => { setVisited((current) => [...new Set([...current, 0, 1, 2, 3, 4])]); setStep(0); setView("edit"); };

  const pinRef = !dirty && (sourceValue.startsWith("t:") || sourceValue.startsWith("s:")) ? sourceValue : "";
  async function loadDashboards() {
    const response = await apiFetch<{ items: Array<{ id: string; name: string }> }>("/api/reports/dashboards");
    if (response.ok) setDashboards(response.data.items.map(({ id, name }) => ({ id, name })));
  }
  async function addToDashboard(key: string) {
    let target = dashboards.find((item) => item.id === key);
    if (key === "__new") {
      const created = await apiFetch<{ id: string }>("/api/reports/dashboards", { method: "POST", body: { name: `Dashboard ${dashboards.length + 1}` } });
      if (!created.ok) { setError(apiErrorMessage(created, "Không thể tạo dashboard.")); return; }
      target = { id: created.data.id, name: `Dashboard ${dashboards.length + 1}` };
    }
    if (!target) return;
    const added = await apiFetch(`/api/reports/dashboards/${target.id}/widgets`, { method: "POST", body: { type: "report", ref: pinRef, kind: "auto" } });
    if (!added.ok) { setError(apiErrorMessage(added, "Không thể thêm vào dashboard.")); return; }
    message.success(`Đã thêm vào "${target.name}". Vào tab Tổng quan để đổi kiểu hiển thị và kích thước.`);
  }

  const activeTemplate = sourceValue.startsWith("t:") ? REPORT_TEMPLATES.find((item) => item.key === sourceValue.slice(2)) : undefined;
  const reportName = (activeSaved?.name ?? activeTemplate?.label ?? "Báo cáo tùy chỉnh") + (dirty ? " (đã chỉnh sửa)" : "");
  const creator = dirty ? `${currentUserName} (chưa lưu)` : activeSaved ? (activeSaved.ownerName ?? (activeSaved.owned ? currentUserName : "—")) : "Mẫu dựng sẵn của hệ thống";
  const dateTime = (iso: string) => new Intl.DateTimeFormat("vi-VN", { timeZone: CLINIC_TIME_ZONE, dateStyle: "short", timeStyle: "medium" }).format(new Date(iso));
  // Hai dòng thông tin: báo cáo là gì (tên, nguồn, người tạo) và lần chạy này (người chạy, ngày chạy).
  const metaRows: Array<Array<[string, string]>> = [
    [
      ["Tên báo cáo", reportName],
      ["Nguồn dữ liệu", dataset.label],
      ["Người tạo", creator],
      ...(activeSaved && !dirty ? [["Ngày tạo", dateTime(activeSaved.createdAt)] as [string, string]] : []),
    ],
    [
      ["Người chạy", currentUserName],
      ...(result ? [["Ngày chạy", dateTime(result.generatedAt)] as [string, string]] : []),
    ],
  ];

  const stepTitles = ["Chọn dữ liệu và trường hiển thị", filterCount > 0 ? `Bộ lọc (${filterCount})` : "Bộ lọc", draft.groupBy.length > 0 ? `Nhóm theo và sắp xếp (${draft.groupBy.length})` : "Nhóm theo và sắp xếp", draft.summaries.length > 0 ? `Tổng hợp (${draft.summaries.length})` : "Tổng hợp", draft.chart.type ? "Biểu đồ (đang bật)" : "Biểu đồ"];
  const stepBodies = [
    (              <div key="step0" style={{ display: "grid", gap: 12 }}>
                <Space wrap>
                  <Text type="secondary">Nguồn dữ liệu</Text>
                  <Select style={{ minWidth: 220 }} value={draft.dataset} onChange={changeDataset} options={datasets.map((item) => ({ value: item.key, label: item.label }))} />
                </Space>
                <Transfer
                  dataSource={fields.map((field) => ({ key: field.key, title: field.label }))}
                  targetKeys={draft.columns} onChange={(keys) => update({ columns: keys as string[] })}
                  titles={["Trường có sẵn", "Cột hiển thị"]} render={(item) => item.title} styles={{ section: { width: 260, height: 260 } }} showSearch
                  locale={{ itemUnit: "trường", itemsUnit: "trường", searchPlaceholder: "Tìm trường" }}
                />
                {grouped && <Text type="secondary">Đang nhóm theo trường ở bước 3 nên bảng kết quả hiển thị các trường nhóm cùng số liệu tổng hợp; cột chọn ở đây không dùng.</Text>}
              </div>),
    (              <div key="step1" style={{ display: "grid", gap: 12 }}>
                <Space wrap>
                  <Text type="secondary">Lọc theo ngày</Text>
                  <Select allowClear style={{ minWidth: 180 }} placeholder="Trường ngày" value={draft.dateField || undefined} onChange={(value) => update({ dateField: value ?? "", datePreset: value ? draft.datePreset : "" })} options={dateFields.map((field) => ({ value: field.key, label: field.label }))} />
                  <Select allowClear style={{ minWidth: 180 }} placeholder="Mốc thời gian" value={draft.datePreset || undefined} onChange={(value) => update({ datePreset: value ?? "", dateField: draft.dateField || dateFields[0]?.key || "" })} options={PRESETS} />
                  {draft.datePreset === "custom" && (
                    <DatePicker.RangePicker format="DD/MM/YYYY" value={draft.dateRange ? [dayjs(draft.dateRange[0]), dayjs(draft.dateRange[1])] : null} onChange={(range) => update({ dateRange: range?.[0] && range[1] ? [range[0].format("YYYY-MM-DD"), range[1].format("YYYY-MM-DD")] : null })} />
                  )}
                </Space>
                <Space wrap align="center">
                  <Text type="secondary">Điều kiện</Text>
                  <Segmented value={draft.match} onChange={(value) => update({ match: value as "all" | "any" })} options={[{ value: "all", label: "Khớp tất cả" }, { value: "any", label: "Khớp bất kỳ" }]} />
                </Space>
                {draft.rules.map((rule) => {
                  const field = fieldOf(rule.field);
                  return (
                    <Flex key={rule.id} gap={8} wrap align="center">
                      <Select style={{ width: 200 }} placeholder="Cột" value={rule.field || undefined} onChange={(value) => updateRule(rule.id, { field: value, op: OPS[fieldOf(value)!.kind]?.[0].value ?? "", value: undefined })} options={fields.filter((item) => item.filterable && OPS[item.kind]).map((item) => ({ value: item.key, label: item.label }))} />
                      <Select style={{ width: 160 }} placeholder="Điều kiện" value={rule.op || undefined} onChange={(value) => updateRule(rule.id, { op: value, value: undefined })} options={field ? OPS[field.kind] : []} />
                      <div style={{ width: 260 }}><RuleValue key={`${rule.id}-${rule.field}-${rule.op}`} rule={rule} field={field} dataset={draft.dataset} onChange={(value) => updateRule(rule.id, { value })} /></div>
                      <Button type="text" danger icon={<DeleteOutlined />} aria-label="Xóa điều kiện" onClick={() => update({ rules: draft.rules.filter((item) => item.id !== rule.id) })} />
                    </Flex>
                  );
                })}
                <div><Button icon={<PlusOutlined />} onClick={() => update({ rules: [...draft.rules, { id: ruleSeq++, field: "", op: "", value: undefined }] })}>Thêm điều kiện</Button></div>
              </div>),
    (              <div key="step2" style={{ display: "grid", gap: 12 }}>
                <Space wrap>
                  <Text type="secondary">Nhóm theo</Text>
                  <Select mode="multiple" maxCount={3} style={{ minWidth: 320 }} placeholder="Không nhóm (hiển thị từng dòng)" value={draft.groupBy} onChange={(keys) => update({ groupBy: keys, orderBy: [] })} options={fields.filter((field) => field.groupable).map((field) => ({ value: field.key, label: field.label }))} />
                </Space>
                {draft.orderBy.map((order, index) => (
                  <Space key={index} wrap>
                    <Text type="secondary">{index === 0 ? "Sắp xếp theo" : "Sau đó"}</Text>
                    <Select style={{ width: 220 }} placeholder="Cột" value={order.field || undefined} onChange={(value) => update({ orderBy: draft.orderBy.map((item, i) => i === index ? { ...item, field: value } : item) })} options={orderOptions} />
                    <Select style={{ width: 130 }} value={order.dir} onChange={(value) => update({ orderBy: draft.orderBy.map((item, i) => i === index ? { ...item, dir: value } : item) })} options={[{ value: "asc", label: "Tăng dần" }, { value: "desc", label: "Giảm dần" }]} />
                    <Button type="text" danger icon={<DeleteOutlined />} aria-label="Xóa sắp xếp" onClick={() => update({ orderBy: draft.orderBy.filter((_, i) => i !== index) })} />
                  </Space>
                ))}
                {draft.orderBy.length < 3 && <div><Button icon={<PlusOutlined />} onClick={() => update({ orderBy: [...draft.orderBy, { field: "", dir: "asc" }] })}>Thêm sắp xếp</Button></div>}
              </div>),
    (              <div key="step3" style={{ display: "grid", gap: 12 }}>
                {draft.summaries.map((summary, index) => (
                  <Space key={index} wrap>
                    <Select style={{ width: 220 }} placeholder="Trường số" value={summary.field || undefined} onChange={(value) => update({ summaries: draft.summaries.map((item, i) => i === index ? { ...item, field: value } : item) })} options={fields.filter((field) => field.aggregatable).map((field) => ({ value: field.key, label: field.label }))} />
                    <Select style={{ width: 150 }} placeholder="Hàm" value={summary.fn || undefined} onChange={(value) => update({ summaries: draft.summaries.map((item, i) => i === index ? { ...item, fn: value } : item) })} options={FN_OPTIONS} />
                    <Button type="text" danger icon={<DeleteOutlined />} aria-label="Xóa tổng hợp" onClick={() => update({ summaries: draft.summaries.filter((_, i) => i !== index) })} />
                  </Space>
                ))}
                {fields.some((field) => field.aggregatable) ? <div><Button icon={<PlusOutlined />} onClick={() => update({ summaries: [...draft.summaries, { field: "", fn: "sum" }] })}>Thêm tổng hợp</Button></div> : <Text type="secondary">Nguồn dữ liệu này không có trường số để tổng hợp.</Text>}
                {grouped && <Text type="secondary">Khi có nhóm, mỗi nhóm luôn kèm cột Số dòng.</Text>}
              </div>),
    (              <Space key="step4" wrap>
                <Select allowClear style={{ width: 160 }} placeholder="Không vẽ biểu đồ" value={draft.chart.type || undefined} onChange={(value) => update({ chart: { ...draft.chart, type: value ?? "" } })} options={[{ value: "bar", label: "Biểu đồ cột" }, { value: "line", label: "Biểu đồ đường" }, { value: "pie", label: "Biểu đồ tròn" }]} />
                <Select style={{ width: 200 }} placeholder="Cột nhãn" value={draft.chart.axis || undefined} onChange={(value) => update({ chart: { ...draft.chart, axis: value } })} options={axisOutputs} disabled={!draft.chart.type} />
                <Select style={{ width: 240 }} placeholder="Cột giá trị (số)" value={draft.chart.value || undefined} onChange={(value) => update({ chart: { ...draft.chart, value } })} options={numericOutputs} disabled={!draft.chart.type} />
                <Text type="secondary">Vẽ tối đa 100 dòng đầu của toàn bộ kết quả.</Text>
              </Space>),
  ];

  if (view === "edit") {
    return (
      <div style={{ display: "grid", gap: 16 }}>
        <Flex align="flex-end" justify="space-between" gap={16} wrap>
          <PageHeading title="Chỉnh sửa báo cáo" note={`${reportName} · làm lần lượt từng bước rồi chạy báo cáo.`} />
          <Space wrap>
            <Button icon={<ArrowLeftOutlined />} onClick={() => setView("result")} disabled={!result}>Về kết quả</Button>
            <Button type="primary" icon={<PlayCircleOutlined />} onClick={() => void run(1)} loading={loading} disabled={"error" in builtState}>Chạy báo cáo</Button>
          </Space>
        </Flex>
        {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}
        <ol style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label="Các bước lập báo cáo">
          {stepTitles.map((title, index) => {
            const active = step === index;
            const done = stepDone[index] && !active;
            return (
              <li key={title} style={{ display: "grid", gridTemplateColumns: "32px 1fr", columnGap: 12 }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <span aria-hidden style={{ width: 28, height: 28, borderRadius: "50%", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 600, flex: "none", border: `1px solid ${done ? "var(--accent)" : active ? "var(--primary)" : "var(--line)"}`, background: done ? "var(--accent)" : active ? "var(--primary)" : "transparent", color: done || active ? "var(--surface)" : "var(--muted)" }}>
                    {done ? <CheckOutlined /> : index + 1}
                  </span>
                  {index < stepTitles.length - 1 && <span aria-hidden style={{ width: 1, flex: 1, minHeight: 12, background: done ? "var(--accent)" : "var(--line)" }} />}
                </div>
                <div style={{ paddingBottom: 16 }}>
                  <button type="button" onClick={() => goStep(index)} aria-current={active ? "step" : undefined} style={{ all: "unset", cursor: "pointer", fontSize: 15, fontWeight: active ? 600 : 500, color: active ? "var(--ink)" : "var(--muted)", lineHeight: "28px" }}>
                    Bước {index + 1} · {title}{done ? <span className="sr-only"> (đã xong)</span> : null}
                  </button>
                  {active && (
                    <div style={{ marginTop: 8, display: "grid", gap: 12 }}>
                      {stepBodies[index]}
                      <Space>
                        {index > 0 && <Button onClick={() => goStep(index - 1)}>Quay lại</Button>}
                        {index < stepTitles.length - 1
                          ? <Button type="primary" onClick={() => goStep(index + 1)} disabled={!stepValid[index]}>Tiếp tục</Button>
                          : <Button type="primary" icon={<PlayCircleOutlined />} onClick={() => void run(1)} loading={loading} disabled={"error" in builtState}>Chạy báo cáo</Button>}
                      </Space>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Flex align="flex-end" justify="flex-start" gap={16} wrap>
        <Space wrap>
          <Select
            style={{ minWidth: 240 }} value={sourceValue} onChange={loadSource} aria-label="Loại báo cáo"
            options={[
              { label: "Mẫu dựng sẵn", options: REPORT_TEMPLATES.map((template) => ({ value: `t:${template.key}`, label: template.label })) },
              ...(saved.some((item) => item.owned) ? [{ label: "Của tôi", options: saved.filter((item) => item.owned).map((item) => ({ value: `s:${item.id}`, label: item.name })) }] : []),
              ...(saved.some((item) => !item.owned) ? [{ label: "Được chia sẻ", options: saved.filter((item) => !item.owned).map((item) => ({ value: `s:${item.id}`, label: item.name })) }] : []),
            ]}
          />
          {pinRef && (
            <Dropdown
              trigger={["click"]} disabled={readOnly} onOpenChange={(open) => { if (open) void loadDashboards(); }}
              menu={{
                items: [
                  ...dashboards.map((item) => ({ key: item.id, label: item.name })),
                  ...(dashboards.length > 0 ? [{ type: "divider" as const }] : []),
                  { key: "__new", icon: <PlusOutlined />, label: "Dashboard mới" },
                ],
                onClick: ({ key }) => void addToDashboard(key),
              }}
            >
              <Button icon={<PushpinOutlined />} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : "Thêm báo cáo này vào một dashboard"}>Thêm vào dashboard</Button>
            </Dropdown>
          )}
          <Button icon={<EditOutlined />} onClick={openEditor}>Chỉnh sửa</Button>
          <Button icon={<ReloadOutlined />} onClick={() => void run(result?.page ?? 1)} loading={loading}>Chạy lại</Button>
          {activeSaved?.owned && !dirty ? null : <Button icon={<SaveOutlined />} onClick={() => setSaveOpen(true)} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>{activeSaved ? "Lưu bản mới" : "Lưu báo cáo"}</Button>}
          {activeSaved?.owned && dirty && <Button icon={<SaveOutlined />} onClick={() => void saveReport("update")} loading={saving} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : "Lưu thay đổi vào báo cáo này"}>Cập nhật</Button>}
          {activeSaved?.owned && (
            <Popconfirm title={`Xóa báo cáo "${activeSaved.name}"?`} okText="Xóa" cancelText="Đóng" okButtonProps={{ danger: true }} onConfirm={() => void deleteReport()}>
              <Button danger icon={<DeleteOutlined />} aria-label="Xóa báo cáo" disabled={readOnly} />
            </Popconfirm>
          )}
          <Button icon={<ExportOutlined />} onClick={() => void exportCsv()} loading={exporting}>Xuất CSV</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => { changeDataset(draft.dataset); setSourceValue("custom"); setActiveSavedId(""); setVisited([]); setStep(0); setView("edit"); }}>Báo cáo mới</Button>
        </Space>
      </Flex>

      <div style={{ display: "grid", gap: 4 }}>
        {metaRows.map((row, index) => (
          <dl key={index} style={{ display: "flex", flexWrap: "wrap", gap: "4px 24px", margin: 0, fontSize: 13 }}>
            {row.map(([label, value]) => (
              <div key={label} style={{ display: "flex", gap: 6 }}><dt style={{ color: "var(--muted)" }}>{label}:</dt><dd style={{ margin: 0, color: "var(--ink)" }}>{value}</dd></div>
            ))}
          </dl>
        ))}
        {!result && <Note>Chưa có kết quả. Chọn báo cáo hoặc chỉnh sửa rồi chạy.</Note>}
      </div>
      {totalItems.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 24px", fontSize: 14 }}>
          {totalItems.map((item) => <span key={item.label}><span style={{ color: "var(--muted)" }}>{item.label}: </span><strong style={{ color: "var(--ink)" }}>{item.value}</strong></span>)}
        </div>
      )}

      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}

      <Spin spinning={loading} description="Đang tải báo cáo...">
        <div style={{ display: "grid", gap: 16, minHeight: loading && !result ? 200 : undefined }}>
          {result?.chart && <ReportChart chart={result.chart} axisField={fieldOf(result.chart.axis.key)} />}
          {result && (
            <ClinicTable<Record<string, string | number | null>>
              className="list-table"
              rowKey="__row"
              columns={resultColumns}
              dataSource={result.rows.map((row, index) => ({ ...row, __row: index }))}
              onChange={(_pagination, _filters, sorter, extra) => {
                if (extra.action !== "sort") return;
                const single = Array.isArray(sorter) ? sorter[0] : sorter;
                const nextDraft: Draft = { ...draft, orderBy: single?.order && single.columnKey ? [{ field: String(single.columnKey), dir: single.order === "ascend" ? "asc" : "desc" }] : [] };
                setDraft(nextDraft); void run(1, nextDraft);
              }}
              pagination={{ current: result.page, pageSize: result.pageSize, total: result.totalRows, showSizeChanger: false, placement: ["bottomCenter"], onChange: (page) => void run(page) }}
              locale={{ emptyText: "Không có dòng nào phù hợp. Thử đổi bộ lọc." }}
              scroll={{ x: "max-content" }}
              sticky={{ offsetHeader: stickyOffset }}
            />
          )}
        </div>
      </Spin>
      <Modal
        open={saveOpen} onCancel={() => setSaveOpen(false)} title={<ModalTitle icon={<SaveOutlined />}>Lưu báo cáo</ModalTitle>} destroyOnHidden
        footer={(
          <Space>
            <Button onClick={() => setSaveOpen(false)}>Hủy</Button>
            <Button type="primary" onClick={() => void saveReport("new")} loading={saving}>Lưu</Button>
          </Space>
        )}
      >
        <div style={{ display: "grid", gap: 12 }}>
          <Input value={saveName} onChange={(event) => setSaveName(event.target.value)} maxLength={120} placeholder="Tên báo cáo" onPressEnter={() => void saveReport("new")} />
          <Checkbox checked={saveShared} onChange={(event) => setSaveShared(event.target.checked)}>Chia sẻ cho cả phòng khám</Checkbox>
        </div>
      </Modal>
    </div>
  );
}