"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Responsive, WidthProvider, type Layout } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import { Alert, Button, Checkbox, Dropdown, Empty, Input, Modal, Radio, Select, Skeleton, Space, Tabs, Tooltip, Typography, type TableColumnsType } from "antd";
import { CheckOutlined, CloseOutlined, DeleteOutlined, EditOutlined, HolderOutlined, LayoutOutlined, MoreOutlined, PlusOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { ReportChart } from "./report-chart";
import { applyDatePreset, formatValue, PRESETS } from "./report-format";
import { REPORT_TEMPLATES, type ReportDatasetInfo, type ReportRunResult, type SavedReportInfo } from "./report-templates";

const { Text } = Typography;
const GridLayout = WidthProvider(Responsive);

type Kind = "auto" | "number" | "chart" | "table";
type Widget = { id: string; type: "report" | "text"; ref: string | null; kind: Kind; title: string | null; body: string | null; x: number; y: number; w: number; h: number; name: string | null; definition: Record<string, unknown> | null };
type Dashboard = { id: string; name: string; datePreset: string | null; widgets: Widget[] };
type Box = { x: number; y: number; w: number; h: number; kind: Kind; title: string | null; body: string | null };

const ROW = 40;
const MARGIN = 16;
const TABLE_PAGE_SIZE = 10;
const KIND_OPTIONS = [{ value: "auto", label: "Tự động" }, { value: "number", label: "Con số" }, { value: "chart", label: "Biểu đồ" }, { value: "table", label: "Bảng đầy đủ" }];
const DATE_PRESET_OPTIONS = PRESETS.filter((preset) => preset.value !== "custom");
const number = (value: unknown) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value ?? 0));

function ReportCard({ widget, box, datasets, preset, editing, onKind, onRemove }: { widget: Widget; box: Box; datasets: ReportDatasetInfo[]; preset: string | null; editing: boolean; onKind: (kind: Kind) => void; onRemove: () => void }) {
  const router = useRouter();
  const readOnly = useWriteLocked("report.create", useSubscriptionReadOnly());
  const [result, setResult] = useState<ReportRunResult | null>(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const kind = box.kind;
  const asTable = kind === "table";
  const ref = widget.ref ?? "";

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      // Biểu đồ và tổng hợp tính trên toàn bộ dữ liệu, không phụ thuộc trang; chỉ thẻ bảng mới cần nhiều dòng.
      const definition = applyDatePreset(widget.definition ?? {}, preset);
      const response = await apiFetch<ReportRunResult>("/api/reports/run", { method: "POST", body: { definition, page: asTable ? page : 1, pageSize: asTable ? TABLE_PAGE_SIZE : 1 } });
      if (cancelled) return;
      if (response.ok) { setResult(response.data); setError(""); } else setError(apiErrorMessage(response, "Không chạy được báo cáo."));
    }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [widget.definition, preset, asTable, page]);

  const open = () => router.push(ref.startsWith("t:") ? `/reports?template=${ref.slice(2)}` : `/reports?saved=${ref.slice(2)}`);
  const cardHeight = box.h * ROW + (box.h - 1) * MARGIN;
  const bodyHeight = Math.max(80, cardHeight - 84);
  const fields = datasets.find((dataset) => dataset.key === widget.definition?.dataset)?.fields ?? [];
  const totals = result?.totals ? Object.entries(result.totals) : [];
  const metricLabel = (key: string) => (result?.columns.find((column) => column.key === key)?.label ?? key);
  const showChart = (kind === "chart" || kind === "auto") && result?.chart;

  const columns: TableColumnsType<Record<string, string | number | null>> = (result?.columns ?? []).map((column) => ({
    title: column.label, dataIndex: column.key, key: column.key, align: column.kind === "number" ? "right" as const : undefined,
    render: (value: string | number | null) => formatValue(value, column.kind, fields.find((field) => field.key === column.key)),
  }));

  let body;
  if (error) body = <Text type="danger" style={{ fontSize: 13 }}>{error}</Text>;
  else if (!result) body = <Skeleton active paragraph={{ rows: 2 }} title={false} />;
  else if (asTable) {
    body = (
      <ClinicTable<Record<string, string | number | null>>
        className="list-table" rowKey="__row" columns={columns} dataSource={result.rows.map((row, index) => ({ ...row, __row: index }))}
        scroll={{ x: "max-content", y: Math.max(60, bodyHeight - 56) }}
        pagination={{ current: result.page, pageSize: result.pageSize, total: result.totalRows, size: "small", onChange: setPage, showTotal: undefined }}
      />
    );
  } else if (showChart && result.chart) body = <ReportChart chart={result.chart} height={bodyHeight} />;
  else if (kind === "chart") body = <Text type="secondary" style={{ fontSize: 13 }}>Báo cáo này chưa cấu hình biểu đồ. Mở báo cáo và thêm biểu đồ ở bước 5, hoặc chọn kiểu hiển thị khác.</Text>;
  else {
    body = (
      <button type="button" onClick={open} style={{ all: "unset", cursor: "pointer", display: "grid", gap: 4, alignContent: "start" }}>
        {totals.length > 0 && (
          <span style={{ display: "flex", flexWrap: "wrap", gap: "4px 24px" }}>
            {totals.slice(0, 3).map(([key, value]) => (
              <span key={key} style={{ display: "grid" }}><strong style={{ fontSize: 28, color: "var(--primary-dark)", lineHeight: 1.2 }}>{number(value)}</strong><Text type="secondary" style={{ fontSize: 12 }}>{metricLabel(key)}</Text></span>
            ))}
          </span>
        )}
        <span style={{ display: "grid" }}><strong style={{ fontSize: totals.length > 0 ? 16 : 28, color: "var(--primary-dark)", lineHeight: 1.2 }}>{number(result.totalRows)}</strong><Text type="secondary" style={{ fontSize: 12 }}>dòng</Text></span>
      </button>
    );
  }

  return (
    <article style={{ display: "grid", gridTemplateRows: "auto 1fr", gap: 8, height: "100%", border: `1px solid ${editing ? "var(--primary)" : "var(--line)"}`, borderRadius: 12, padding: 16, background: "var(--surface)", minWidth: 0, overflow: "hidden" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          {editing && <HolderOutlined className="pin-drag-handle" aria-label="Kéo để di chuyển" style={{ cursor: "move", color: "var(--muted)", fontSize: 16 }} />}
          <button type="button" onClick={open} style={{ all: "unset", cursor: "pointer", fontSize: 14, fontWeight: 600, color: "var(--ink)", lineHeight: 1.4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} aria-label={`Mở báo cáo ${widget.name}`}>{widget.name}</button>
        </span>
        <Space size={4} className="pin-no-drag">
          {editing && <Select size="small" value={kind} onChange={onKind} options={KIND_OPTIONS} style={{ width: 120 }} aria-label="Kiểu hiển thị" />}
          <Tooltip title={readOnly ? READ_ONLY_HINT : "Xóa thẻ"}>
            <Button type="text" size="small" icon={<CloseOutlined />} disabled={readOnly} aria-label={`Xóa thẻ ${widget.name}`} onClick={onRemove} />
          </Tooltip>
        </Space>
      </header>
      <div style={{ minHeight: 0, overflow: "hidden" }}>{body}</div>
    </article>
  );
}

function TextCard({ box, editing, onEdit, onRemove }: { box: Box; editing: boolean; onEdit: () => void; onRemove: () => void }) {
  const readOnly = useWriteLocked("report.create", useSubscriptionReadOnly());
  return (
    <article style={{ display: "grid", gridTemplateRows: "auto 1fr", gap: 4, height: "100%", border: `1px ${editing ? "solid var(--primary)" : "dashed var(--line)"}`, borderRadius: 12, padding: "12px 16px", background: "transparent", minWidth: 0, overflow: "hidden" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          {editing && <HolderOutlined className="pin-drag-handle" aria-label="Kéo để di chuyển" style={{ cursor: "move", color: "var(--muted)", fontSize: 16 }} />}
          {box.title && <strong style={{ fontSize: 16, color: "var(--ink)" }}>{box.title}</strong>}
        </span>
        <Space size={4} className="pin-no-drag">
          {editing && <Button type="text" size="small" icon={<EditOutlined />} aria-label="Sửa nội dung" onClick={onEdit} />}
          <Button type="text" size="small" icon={<CloseOutlined />} disabled={readOnly} aria-label="Xóa thẻ văn bản" onClick={onRemove} />
        </Space>
      </header>
      <div style={{ color: "var(--muted)", fontSize: 13, whiteSpace: "pre-wrap", overflow: "hidden" }}>{box.body}</div>
    </article>
  );
}

export function ReportOverview({ datasets }: { datasets: ReportDatasetInfo[] }) {
  const [dashboards, setDashboards] = useState<Dashboard[] | null>(null);
  const [activeId, setActiveId] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, Box>>({});
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createDefaults, setCreateDefaults] = useState(true);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [widgetOpen, setWidgetOpen] = useState(false);
  const [widgetType, setWidgetType] = useState<"report" | "text">("report");
  const [widgetRef, setWidgetRef] = useState<string | undefined>();
  const [widgetKind, setWidgetKind] = useState<Kind>("table");
  const [widgetTitle, setWidgetTitle] = useState("");
  const [widgetBody, setWidgetBody] = useState("");
  const [editTextId, setEditTextId] = useState("");
  const [saved, setSaved] = useState<SavedReportInfo[]>([]);
  const readOnly = useWriteLocked("report.create", useSubscriptionReadOnly());

  async function reload(selectId?: string) {
    const response = await apiFetch<{ items: Dashboard[] }>("/api/reports/dashboards");
    if (!response.ok) { setError(apiErrorMessage(response, "Không tải được Tổng quan.")); return; }
    setDashboards(response.data.items);
    setActiveId((current) => selectId ?? (response.data.items.some((item) => item.id === current) ? current : (response.data.items[0]?.id ?? "")));
    setError("");
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function mutate<T>(action: () => Promise<{ ok: true; data: T } | { ok: false }>, fallback: string): Promise<T | null> {
    setBusy(true); setError("");
    const response = await action();
    setBusy(false);
    if (!response.ok) { setError(apiErrorMessage(response as never, fallback)); return null; }
    return response.data;
  }

  if (error && !dashboards) return <Alert type="error" showIcon title={error} />;
  if (!dashboards) return <Skeleton active />;

  const active = dashboards.find((item) => item.id === activeId) ?? dashboards[0];

  async function createDashboard(name: string, withDefaults: boolean) {
    const created = await mutate(() => apiFetch<{ id: string }>("/api/reports/dashboards", { method: "POST", body: { name, withDefaults } }), "Không thể tạo dashboard.");
    if (created) { setCreateOpen(false); setCreateName(""); await reload(created.id); }
  }

  if (!active) {
    return (
      <>
        {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} style={{ marginBottom: 12 }} />}
        <Empty description="Chưa có dashboard nào. Tạo dashboard từ bộ thẻ gợi ý của Kho hoặc bắt đầu từ trang trống.">
          <Space>
            <Button type="primary" onClick={() => void createDashboard("Tổng quan", true)} loading={busy} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>Dùng bộ thẻ gợi ý</Button>
            <Button onClick={() => { setCreateName(""); setCreateDefaults(false); setCreateOpen(true); }} disabled={readOnly}>Tạo dashboard trống</Button>
          </Space>
        </Empty>
        {createModal()}
      </>
    );
  }

  const widgets = active.widgets;
  const boxOf = (widget: Widget): Box => draft[widget.id] ?? { x: widget.x, y: widget.y, w: widget.w, h: widget.h, kind: widget.kind, title: widget.title, body: widget.body };
  const layout: Layout[] = widgets.map((widget) => { const box = boxOf(widget); return { i: widget.id, x: box.x, y: box.y, w: box.w, h: box.h, minW: 2, minH: 2 }; });
  const base = `/api/reports/dashboards/${active.id}`;

  function startEditing() { setDraft(Object.fromEntries(widgets.map((widget) => [widget.id, boxOf(widget)]))); setEditing(true); }
  function stopEditing() { setEditing(false); setDraft({}); }
  function onLayoutChange(next: Layout[]) {
    if (!editing) return;
    setDraft((current) => {
      const merged = { ...current };
      for (const cell of next) if (merged[cell.i]) merged[cell.i] = { ...merged[cell.i], x: cell.x, y: cell.y, w: cell.w, h: cell.h };
      return merged;
    });
  }
  async function saveLayout() {
    const items = widgets.map((widget) => { const box = boxOf(widget); return { id: widget.id, kind: box.kind, x: box.x, y: box.y, w: box.w, h: box.h, ...(widget.type === "text" ? { title: box.title ?? "", body: box.body ?? "" } : {}) }; });
    const done = await mutate(() => apiFetch(`${base}/widgets`, { method: "PATCH", body: { items } }), "Không thể lưu bố cục.");
    if (done !== null) { stopEditing(); await reload(active.id); }
  }
  async function removeWidget(widget: Widget) {
    const done = await mutate(() => apiFetch(`${base}/widgets/${widget.id}`, { method: "DELETE" }), "Không thể xóa thẻ.");
    if (done !== null) await reload(active.id);
  }
  async function setPreset(value: string | null) {
    const done = await mutate(() => apiFetch(base, { method: "PATCH", body: { datePreset: value } }), "Không thể đổi mốc thời gian.");
    if (done !== null) await reload(active.id);
  }
  async function renameDashboard() {
    const done = await mutate(() => apiFetch(base, { method: "PATCH", body: { name: renameValue } }), "Không thể đổi tên.");
    if (done !== null) { setRenameOpen(false); await reload(active.id); }
  }
  async function deleteDashboard() {
    const done = await mutate(() => apiFetch(base, { method: "DELETE" }), "Không thể xóa dashboard.");
    if (done !== null) { stopEditing(); await reload(); }
  }
  async function openWidgetModal() {
    setWidgetType("report"); setWidgetRef(undefined); setWidgetKind("table"); setWidgetTitle(""); setWidgetBody(""); setEditTextId(""); setWidgetOpen(true);
    const response = await apiFetch<{ items: SavedReportInfo[] }>("/api/reports/saved");
    if (response.ok) setSaved(response.data.items);
  }
  function openTextEditor(widget: Widget) {
    const box = boxOf(widget);
    setWidgetType("text"); setWidgetTitle(box.title ?? ""); setWidgetBody(box.body ?? ""); setEditTextId(widget.id); setWidgetOpen(true);
  }
  async function submitWidget() {
    if (editTextId) {
      if (!widgetTitle.trim() && !widgetBody.trim()) { setError("Nhập tiêu đề hoặc nội dung."); return; }
      setDraft((current) => ({ ...current, [editTextId]: { ...current[editTextId], title: widgetTitle.trim() || null, body: widgetBody.trim() || null } }));
      setWidgetOpen(false); return;
    }
    const body = widgetType === "text" ? { type: "text", title: widgetTitle, body: widgetBody } : { type: "report", ref: widgetRef, kind: widgetKind };
    if (widgetType === "report" && !widgetRef) { setError("Chọn một báo cáo."); return; }
    const created = await mutate(() => apiFetch(`${base}/widgets`, { method: "POST", body }), "Không thể thêm thẻ.");
    if (created !== null) { setWidgetOpen(false); await reload(active.id); }
  }

  function createModal() {
    return (
      <Modal open={createOpen} onCancel={() => setCreateOpen(false)} destroyOnHidden title={<ModalTitle icon={<PlusOutlined />}>Tạo dashboard</ModalTitle>} okText="Tạo" cancelText="Đóng" okButtonProps={{ loading: busy }} onOk={() => void createDashboard(createName, createDefaults)}>
        <div style={{ display: "grid", gap: 12 }}>
          <Input value={createName} onChange={(event) => setCreateName(event.target.value)} maxLength={60} placeholder="Tên dashboard" onPressEnter={() => void createDashboard(createName, createDefaults)} />
          <Checkbox checked={createDefaults} onChange={(event) => setCreateDefaults(event.target.checked)}>Bắt đầu với bộ thẻ gợi ý của Kho</Checkbox>
        </div>
      </Modal>
    );
  }

  const reportOptions = [
    { label: "Mẫu dựng sẵn", options: REPORT_TEMPLATES.map((template) => ({ value: `t:${template.key}`, label: template.label })) },
    ...(saved.length > 0 ? [{ label: "Báo cáo đã lưu", options: saved.map((item) => ({ value: `s:${item.id}`, label: item.name })) }] : []),
  ];

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}
      <Tabs
        activeKey={active.id} onChange={(key) => { if (!editing) setActiveId(key); }}
        items={dashboards.map((item) => ({ key: item.id, label: item.name, disabled: editing && item.id !== active.id }))}
        tabBarExtraContent={{
          right: (
            <Space wrap>
              <Select
                allowClear style={{ width: 160 }} placeholder="Mọi mốc thời gian" value={active.datePreset ?? undefined} options={DATE_PRESET_OPTIONS}
                onChange={(value) => void setPreset(value ?? null)} disabled={readOnly || editing} aria-label="Mốc thời gian chung"
              />
              {editing ? (
                <>
                  <Button onClick={stopEditing} disabled={busy}>Hủy</Button>
                  <Button type="primary" icon={<CheckOutlined />} onClick={() => void saveLayout()} loading={busy}>Xong</Button>
                </>
              ) : (
                <>
                  <Button icon={<PlusOutlined />} onClick={() => void openWidgetModal()} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>Thêm thẻ</Button>
                  <Button icon={<LayoutOutlined />} onClick={startEditing} disabled={readOnly || widgets.length === 0} title={readOnly ? READ_ONLY_HINT : "Kéo thả, đổi kích thước và kiểu hiển thị các thẻ"}>Sắp xếp</Button>
                  <Button icon={<PlusOutlined />} onClick={() => { setCreateName(""); setCreateDefaults(false); setCreateOpen(true); }} disabled={readOnly} aria-label="Tạo dashboard" title="Tạo dashboard mới" />
                  <Dropdown
                    trigger={["click"]} disabled={readOnly}
                    menu={{
                      items: [{ key: "rename", icon: <EditOutlined />, label: "Đổi tên" }, { key: "delete", icon: <DeleteOutlined />, danger: true, label: "Xóa dashboard" }],
                      onClick: ({ key }) => { if (key === "rename") { setRenameValue(active.name); setRenameOpen(true); } else setDeleteOpen(true); },
                    }}
                  >
                    <Button icon={<MoreOutlined />} aria-label="Tùy chọn dashboard" />
                  </Dropdown>
                </>
              )}
            </Space>
          ),
        }}
      />
      {widgets.length === 0 ? (
        <Empty description="Dashboard này chưa có thẻ nào."><Button type="primary" icon={<PlusOutlined />} onClick={() => void openWidgetModal()} disabled={readOnly}>Thêm thẻ</Button></Empty>
      ) : (
        <GridLayout
          className="report-grid" layouts={{ lg: layout }} breakpoints={{ lg: 900, xs: 0 }} cols={{ lg: 12, xs: 1 }}
          rowHeight={ROW} margin={[MARGIN, MARGIN]} containerPadding={[0, 0]}
          isDraggable={editing} isResizable={editing} draggableHandle=".pin-drag-handle" draggableCancel=".pin-no-drag"
          onLayoutChange={onLayoutChange}
        >
          {widgets.map((widget) => (
            <div key={widget.id}>
              {widget.type === "text"
                ? <TextCard box={boxOf(widget)} editing={editing} onEdit={() => openTextEditor(widget)} onRemove={() => void removeWidget(widget)} />
                : <ReportCard widget={widget} box={boxOf(widget)} datasets={datasets} preset={active.datePreset} editing={editing} onRemove={() => void removeWidget(widget)} onKind={(kind) => setDraft((current) => ({ ...current, [widget.id]: { ...boxOf(widget), kind } }))} />}
            </div>
          ))}
        </GridLayout>
      )}

      {createModal()}
      <Modal open={renameOpen} onCancel={() => setRenameOpen(false)} destroyOnHidden title={<ModalTitle icon={<EditOutlined />}>Đổi tên dashboard</ModalTitle>} okText="Lưu" cancelText="Đóng" okButtonProps={{ loading: busy }} onOk={() => void renameDashboard()}>
        <Input value={renameValue} onChange={(event) => setRenameValue(event.target.value)} maxLength={60} onPressEnter={() => void renameDashboard()} />
      </Modal>
      <Modal
        open={widgetOpen} onCancel={() => setWidgetOpen(false)} destroyOnHidden width={520}
        title={<ModalTitle icon={editTextId ? <EditOutlined /> : <PlusOutlined />}>{editTextId ? "Sửa thẻ văn bản" : "Thêm thẻ"}</ModalTitle>}
        okText={editTextId ? "Áp dụng" : "Thêm"} cancelText="Đóng" okButtonProps={{ loading: busy }} onOk={() => void submitWidget()}
      >
        <div style={{ display: "grid", gap: 12 }}>
          {!editTextId && <Radio.Group value={widgetType} onChange={(event) => setWidgetType(event.target.value)} options={[{ value: "report", label: "Báo cáo" }, { value: "text", label: "Tiêu đề / ghi chú" }]} optionType="button" />}
          {widgetType === "report" ? (
            <>
              <Select showSearch optionFilterProp="label" placeholder="Chọn báo cáo" value={widgetRef} onChange={setWidgetRef} options={reportOptions} />
              <Select value={widgetKind} onChange={setWidgetKind} options={KIND_OPTIONS} aria-label="Kiểu hiển thị" />
              <Text type="secondary" style={{ fontSize: 12 }}>Một báo cáo có thể thêm nhiều lần với kiểu khác nhau (ví dụ vừa biểu đồ vừa bảng).</Text>
            </>
          ) : (
            <>
              <Input value={widgetTitle} onChange={(event) => setWidgetTitle(event.target.value)} maxLength={120} placeholder="Tiêu đề (để chia nhóm)" />
              <Input.TextArea value={widgetBody} onChange={(event) => setWidgetBody(event.target.value)} maxLength={1000} rows={3} placeholder="Ghi chú (không bắt buộc)" />
            </>
          )}
        </div>
      </Modal>
      <Modal open={deleteOpen} onCancel={() => setDeleteOpen(false)} destroyOnHidden title={<ModalTitle icon={<DeleteOutlined />}>Xóa dashboard</ModalTitle>} okText="Xóa" cancelText="Đóng" okButtonProps={{ danger: true, loading: busy }} onOk={async () => { await deleteDashboard(); setDeleteOpen(false); }}>
        Xóa dashboard &quot;{active.name}&quot; và toàn bộ thẻ của nó? Báo cáo gốc không bị ảnh hưởng.
      </Modal>
    </div>
  );
}
