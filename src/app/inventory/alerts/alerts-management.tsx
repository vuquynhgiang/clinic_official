"use client";

import Link from "next/link";
import { useState } from "react";
import { CLINIC_TIME_ZONE, formatDateOnlyVi } from "@/shared/clinic-date";
import { Alert, Button, Card, Col, Flex, Row, Space, Table, Tabs, Tag, Typography } from "antd";
import { ExclamationCircleOutlined, WarningOutlined, ExportOutlined, CheckOutlined } from "@ant-design/icons";

const { Text, Title } = Typography;

type ExpiryAlert = { kind: "EXPIRY"; id: string; medicineId: string; medicineName: string; unitBase: "Hộp" | "Cái" | "Vỉ"; lotId: string; lotNumber: string; expiryDate: string; daysUntilExpiry: number; severity: "EXPIRED" | "TODAY" | "WITHIN_30" | "WITHIN_60" | "WITHIN_90"; severityLabel: string; qtyOnHand: number; locations: Array<{ id: string; code: string; qtyOnHand: number }>; acknowledged: boolean };
type LowStockAlert = { kind: "LOW_STOCK"; id: string; medicineId: string; medicineName: string; unitBase: "Hộp" | "Cái" | "Vỉ"; qtyOnHand: number; reorderThreshold: number; medicineActive: boolean };
type AlertResult = { clinicDate: string; generatedAt: string; expiryAlerts: ExpiryAlert[]; lowStockAlerts: LowStockAlert[]; total: number };

const severityColor: Record<ExpiryAlert["severity"], string> = { EXPIRED: "error", TODAY: "error", WITHIN_30: "warning", WITHIN_60: "warning", WITHIN_90: "processing" };

function expiryText(days: number) { if (days < 0) return `Đã quá ${Math.abs(days)} ngày`; if (days === 0) return "Hết hạn hôm nay"; return `Còn ${days} ngày`; }
function formatTimestamp(value: string) { return new Intl.DateTimeFormat("vi-VN", { timeZone: CLINIC_TIME_ZONE, dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }

export function AlertsManagement({ initial, initialError = "" }: { initial: AlertResult | null; initialError?: string }) {
  const [result, setResult] = useState(initial);
  const [error, setError] = useState(initialError);
  const [acknowledging, setAcknowledging] = useState("");
  const [retrying, setRetrying] = useState(false);

  async function retryInitialQuery() {
    setRetrying(true); setError("");
    try {
      const response = await fetch("/api/inventory/alerts");
      const body = await response.json() as AlertResult & { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Không thể tải cảnh báo.");
      setResult(body);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể tải cảnh báo."); }
    finally { setRetrying(false); }
  }

  async function acknowledge(alert: ExpiryAlert) {
    setAcknowledging(alert.id);
    setError("");
    try {
      const response = await fetch("/api/inventory/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lotId: alert.lotId, severity: alert.severity }) });
      if (!response.ok) { const body = await response.json() as { error?: { message?: string } }; throw new Error(body.error?.message ?? "Không thể đánh dấu cảnh báo."); }
      setResult((current) => current ? ({ ...current, expiryAlerts: current.expiryAlerts.map((item) => item.id === alert.id ? { ...item, acknowledged: true } : item) }) : current);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể đánh dấu cảnh báo."); }
    finally { setAcknowledging(""); }
  }

  if (!result) return (
    <div style={{ display: "grid", gap: 20 }}>
      <div style={{ border: "1px solid var(--line)", borderRadius: 18, background: "var(--surface)", padding: "16px 24px" }}>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <div>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: "var(--muted)" }}>CẢNH BÁO TỒN KHO</p>
            <Title level={2} style={{ margin: 0, fontSize: 20 }}>Hạn dùng và tồn thấp</Title>
            <Text type="secondary">Không thể tải dữ liệu cảnh báo.</Text>
          </div>
          <Link href="/reports"><Button>Báo cáo tồn</Button></Link>
        </Flex>
        
        {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}
        <Button type="primary" onClick={() => void retryInitialQuery()} loading={retrying}>Thử lại</Button>
      </div>
    </div>
  );

  const expiryColumns = [
    { title: "Thuốc", width: 200, render: (_: unknown, r: ExpiryAlert) => <Space orientation="vertical" size={0}><Text strong>{r.medicineName}</Text><Text type="secondary" style={{ fontSize: 12 }}>{r.unitBase}</Text></Space> },
    { title: "Số lô", dataIndex: "lotNumber", width: 120 },
    { title: "Hạn dùng", dataIndex: "expiryDate", width: 120, render: (v: string) => formatDateOnlyVi(v) },
    { title: "Trạng thái", width: 160, render: (_: unknown, r: ExpiryAlert) => <Space orientation="vertical" size={0}><Tag color={severityColor[r.severity]}>{r.severityLabel}</Tag><Text type="secondary" style={{ fontSize: 12 }}>{expiryText(r.daysUntilExpiry)}</Text></Space> },
    { title: "Số lượng", dataIndex: "qtyOnHand", width: 100, align: "right" as const },
    { title: "Vị trí / Thao tác", width: 220, render: (_: unknown, r: ExpiryAlert) => (
      <Space wrap>
        {r.locations.map((loc) => (
          <Link key={loc.id} href={`/inventory/stock?medicineId=${r.medicineId}&lotId=${r.lotId}&locationId=${loc.id}&openCard=1`} title={`Mở ${loc.code}`}>
            <Button size="small" icon={<ExportOutlined />} type="link" style={{ padding: 0 }}>{loc.code}</Button>
          </Link>
        ))}
        {r.acknowledged ? (
          <Tag color="green" icon={<CheckOutlined />}>Đã xem</Tag>
        ) : (
          <Button size="small" onClick={() => void acknowledge(r)} loading={acknowledging === r.id}>Đã xem</Button>
        )}
      </Space>
    ) }
  ];

  const lowStockColumns = [
    { title: "Thuốc", width: 200, render: (_: unknown, r: LowStockAlert) => <Space orientation="vertical" size={0}><Text strong>{r.medicineName}</Text><Text type="secondary" style={{ fontSize: 12 }}>{r.unitBase}</Text></Space> },
    { title: "Tồn hiện tại", dataIndex: "qtyOnHand", width: 120, align: "right" as const },
    { title: "Ngưỡng tồn", dataIndex: "reorderThreshold", width: 120, align: "right" as const },
    { title: "Trạng thái", width: 150, render: (_: unknown, r: LowStockAlert) => <Tag color={r.medicineActive ? "warning" : "default"}>{r.medicineActive ? "Dưới ngưỡng" : "Thuốc ngừng dùng"}</Tag> },
    { title: "Thao tác", width: 100, align: "center" as const, render: (_: unknown, r: LowStockAlert) => (
      <Link href={`/inventory/stock?medicineId=${r.medicineId}&view=product&openCard=1`} title="Mở tồn và thẻ kho">
        <Button size="small" icon={<ExportOutlined />} type="link">Mở tồn</Button>
      </Link>
    ) }
  ];

  return (
    <div style={{ display: "grid", gap: 20 }}>
        {error && <Alert type="error" title={error} showIcon closable onClose={() => setError("")} style={{ marginBottom: 0 }} />}

      <div style={{ border: "1px solid var(--line)", borderRadius: 18, background: "var(--surface)", padding: "16px 24px" }}>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <div>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: "var(--muted)" }}>CẢNH BÁO TỒN KHO</p>
            <Title level={2} style={{ margin: 0, fontSize: 20 }}>Hạn dùng và tồn thấp</Title>
            <Text type="secondary">Ngày phòng khám: {formatDateOnlyVi(result.clinicDate)} · Cập nhật {formatTimestamp(result.generatedAt)}</Text>
          </div>
          <Link href="/reports"><Button>Báo cáo tồn</Button></Link>
        </Flex>

        <Row gutter={16} style={{ marginBottom: 24 }}>
          <Col span={12}>
            <Card size="small" variant="borderless" style={{ background: "color-mix(in srgb, var(--danger) 10%, var(--surface))", borderLeft: "4px solid var(--danger)" }}>
              <Space align="start">
                <ExclamationCircleOutlined style={{ color: "var(--danger)", fontSize: 24, marginTop: 4 }} />
                <div>
                  <Text type="secondary" style={{ display: "block", marginBottom: 4 }}>Lô cần xử lý</Text>
                  <Title level={3} style={{ margin: 0 }}>{result.expiryAlerts.length}</Title>
                  <Text type="secondary" style={{ fontSize: 12 }}>Chỉ tính lô còn tồn và có hạn trong 90 ngày</Text>
                </div>
              </Space>
            </Card>
          </Col>
          <Col span={12}>
            <Card size="small" variant="borderless" style={{ background: "color-mix(in srgb, var(--accent) 10%, var(--surface))", borderLeft: "4px solid var(--accent)" }}>
              <Space align="start">
                <WarningOutlined style={{ color: "var(--accent)", fontSize: 24, marginTop: 4 }} />
                <div>
                  <Text type="secondary" style={{ display: "block", marginBottom: 4 }}>Thuốc tồn thấp</Text>
                  <Title level={3} style={{ margin: 0 }}>{result.lowStockAlerts.length}</Title>
                  <Text type="secondary" style={{ fontSize: 12 }}>Tổng theo mọi lô và vị trí</Text>
                </div>
              </Space>
            </Card>
          </Col>
        </Row>

        <Tabs 
          defaultActiveKey="expiry"
          items={[
            {
              key: "expiry",
              label: `Hạn dùng (${result.expiryAlerts.length})`,
              children: (
                <Table
                  dataSource={result.expiryAlerts}
                  rowKey="id"
                  columns={expiryColumns}
                  pagination={{ pageSize: 10, showSizeChanger: false, placement: ["bottomCenter"] }}
                  locale={{ emptyText: "Không có lô cần cảnh báo. Khi có tồn và hạn dùng trong 90 ngày, dữ liệu sẽ xuất hiện ở đây." }}
                  scroll={{ x: 800 }}
                />
              )
            },
            {
              key: "low",
              label: `Tồn thấp (${result.lowStockAlerts.length})`,
              children: (
                <Table
                  dataSource={result.lowStockAlerts}
                  rowKey="id"
                  columns={lowStockColumns}
                  pagination={{ pageSize: 10, showSizeChanger: false, placement: ["bottomCenter"] }}
                  locale={{ emptyText: "Không có thuốc tồn thấp. Ngưỡng tồn bằng 0 không tạo cảnh báo." }}
                  scroll={{ x: 800 }}
                />
              )
            }
          ]}
        />
      </div>
    </div>
  );
}
