"use client";

import Link from "next/link";
import { useState } from "react";
import { App, Button, Dropdown, Empty, Input, Modal, Space, Table, Tag, Typography } from "antd";
import { ExportOutlined, PlusOutlined, PushpinOutlined, SaveOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ModalTitle } from "@/app/components/modal-title";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { ReportChart } from "../reports/report-chart";

const { Text } = Typography;
type CellValue = string | number | null;
export type ReportCardData = {
  type: "report"; title: string; description: string; definition: Record<string, unknown>; mode: "table" | "grouped";
  columns: { key: string; label: string; align?: "right" }[]; rows: Record<string, CellValue>[]; totalRows: number;
  totals: { label: string; value: number | null }[];
  chart: { type: "pie" | "bar" | "line"; axisLabel: string; valueLabel: string; points: { label: string; value: number | null }[] } | null;
  note?: string;
};

const number = (value: unknown) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value ?? 0));
/** base64url của JSON (UTF-8) để mang định nghĩa báo cáo sang trang Báo cáo qua URL; server kiểm tra lại toàn bộ khi chạy. */
export function encodeDefinition(definition: Record<string, unknown>): string {
  const bytes = new TextEncoder().encode(JSON.stringify(definition));
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function ReportChatCard({ card }: { card: ReportCardData }) {
  const { message } = App.useApp();
  const readOnly = useWriteLocked("report.create", useSubscriptionReadOnly());
  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [savedId, setSavedId] = useState("");
  const [dashboards, setDashboards] = useState<Array<{ id: string; name: string }>>([]);

  async function save() {
    if (!name.trim()) { setSaveError("Nhập tên báo cáo."); return; }
    setSaving(true); setSaveError("");
    const response = await apiFetch<{ item: { id: string } }>("/api/reports/saved", { method: "POST", body: { name: name.trim(), definition: card.definition, shared: false }, idempotencyKey: crypto.randomUUID() });
    setSaving(false);
    if (!response.ok) { setSaveError(apiErrorMessage(response, "Không thể lưu báo cáo.")); return; }
    setSavedId(response.data.item.id); setSaveOpen(false);
    message.success("Đã lưu báo cáo.");
  }

  async function loadDashboards() {
    const response = await apiFetch<{ items: Array<{ id: string; name: string }> }>("/api/reports/dashboards");
    if (response.ok) setDashboards(response.data.items.map(({ id, name: dashboardName }) => ({ id, name: dashboardName })));
  }

  async function addToDashboard(key: string) {
    let target = dashboards.find((item) => item.id === key);
    if (key === "__new") {
      const label = `Dashboard ${dashboards.length + 1}`;
      const created = await apiFetch<{ id: string }>("/api/reports/dashboards", { method: "POST", body: { name: label } });
      if (!created.ok) { message.error(apiErrorMessage(created, "Không thể tạo dashboard.")); return; }
      target = { id: created.data.id, name: label };
    }
    if (!target) return;
    const added = await apiFetch(`/api/reports/dashboards/${target.id}/widgets`, { method: "POST", body: { type: "report", ref: `s:${savedId}`, kind: card.chart ? "chart" : "table" } });
    if (!added.ok) { message.error(apiErrorMessage(added, "Không thể thêm vào dashboard.")); return; }
    message.success(`Đã thêm vào "${target.name}".`);
  }

  return (
    <div className="assistant-card">
      <Text strong className="assistant-card-title">{card.title}</Text>
      <Text type="secondary" style={{ display: "block", fontSize: 13 }}>{card.totalRows} dòng · {card.description}</Text>
      {card.totals.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 24px", marginTop: 8 }}>
          {card.totals.slice(0, 4).map((item) => (
            <span key={item.label} style={{ display: "grid" }}><strong style={{ fontSize: 22, color: "var(--primary-dark)", lineHeight: 1.2 }}>{number(item.value)}</strong><Text type="secondary" style={{ fontSize: 12 }}>{item.label}</Text></span>
          ))}
        </div>
      )}
      {card.chart && card.chart.points.length > 0 ? (
        <div style={{ marginTop: 8 }}>
          <ReportChart height={240} chart={{ type: card.chart.type, axis: { key: "axis", label: card.chart.axisLabel, kind: "text" }, value: { key: "value", label: card.chart.valueLabel, kind: "number" }, points: card.chart.points }} />
        </div>
      ) : card.rows.length === 0 || card.chart ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có dữ liệu trong khoảng đã chọn, nên chưa vẽ được biểu đồ." /> : (
        <Table
          className="assistant-minimal-table" size="small" pagination={false} style={{ marginTop: 8 }} scroll={{ x: "max-content" }} rowKey="__rowKey"
          dataSource={card.rows.map((row, index) => ({ ...row, __rowKey: String(index) }))}
          columns={card.columns.map((column) => ({ title: column.label, dataIndex: column.key, align: column.align, render: (value: CellValue) => (typeof value === "number" ? number(value) : value ?? "—") }))}
        />
      )}
      {card.note ? <Text type="secondary" style={{ display: "block", marginTop: 8 }}>{card.note}</Text> : null}
      <Space wrap style={{ marginTop: 12 }}>
        <Link href={`/reports?def=${encodeDefinition(card.definition)}`}><Button icon={<ExportOutlined />}>Mở đầy đủ</Button></Link>
        {savedId ? (
          <>
            <Tag color="success">Đã lưu</Tag>
            <Dropdown
              trigger={["click"]} disabled={readOnly} onOpenChange={(open) => { if (open) void loadDashboards(); }}
              menu={{ items: [...dashboards.map((item) => ({ key: item.id, label: item.name })), ...(dashboards.length > 0 ? [{ type: "divider" as const }] : []), { key: "__new", icon: <PlusOutlined />, label: "Dashboard mới" }], onClick: ({ key }) => void addToDashboard(key) }}
            >
              <Button icon={<PushpinOutlined />}>Thêm vào dashboard</Button>
            </Dropdown>
          </>
        ) : (
          <Button icon={<SaveOutlined />} onClick={() => { setName(""); setSaveError(""); setSaveOpen(true); }} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>Lưu báo cáo</Button>
        )}
      </Space>
      <Modal
        open={saveOpen} onCancel={() => setSaveOpen(false)} destroyOnHidden title={<ModalTitle icon={<SaveOutlined />}>Lưu báo cáo</ModalTitle>}
        okText="Lưu" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void save()}
      >
        <div style={{ display: "grid", gap: 8 }}>
          <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder="Tên báo cáo" onPressEnter={() => void save()} />
          {saveError && <Text type="danger" style={{ fontSize: 13 }}>{saveError}</Text>}
        </div>
      </Modal>
    </div>
  );
}
