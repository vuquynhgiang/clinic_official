"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CLINIC_TIME_ZONE, formatDateOnlyVi } from "@/shared/clinic-date";
import { Alert, Button, Col, DatePicker, Flex, Form, Input, Row, Select, Space, Table, Tag, Typography } from "antd";
import { ExportOutlined, SearchOutlined } from "@ant-design/icons";
import dayjs from "dayjs";

const { Text, Title } = Typography;

type LocationOption = { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
type ReportItem = { id: string; medicineId: string; medicineName: string; unitBase: "Hộp" | "Cái" | "Vỉ"; medicineActive: boolean; lotId: string; lotNumber: string; expiryDate: string | null; daysUntilExpiry: number | null; locationId: string; locationCode: string; locationActive: boolean; qtyOnHand: number; status: "ACTIVE" | "INACTIVE" | "LOW_STOCK" | "EXPIRING" | "EXPIRED" | "ZERO_STOCK"; updatedAt: string };
type ReportResult = { clinicDate: string; generatedAt: string; filters: { medicineId?: string; lotId?: string; location?: string; locationId?: string; status: string; from?: string; to?: string }; items: ReportItem[]; totalRows: number; totalQty: number; page: number; pageSize: number; totalPages: number; selectors: { medicines: Array<{ id: string; name: string; unitBase: ReportItem["unitBase"] }>; lots: Array<{ id: string; lotNumber: string; medicineId: string }>; locations: LocationOption[] } };

function formatTimestamp(value: string) { return new Intl.DateTimeFormat("vi-VN", { timeZone: CLINIC_TIME_ZONE, dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }
function statusLabel(status: ReportItem["status"]) { return { ACTIVE: "Đang dùng", INACTIVE: "Không hoạt động", LOW_STOCK: "Dưới ngưỡng", EXPIRING: "Sắp hết hạn", EXPIRED: "Quá hạn", ZERO_STOCK: "Hết tồn" }[status]; }
function statusColor(status: ReportItem["status"]) { return { ACTIVE: "green", INACTIVE: "default", LOW_STOCK: "warning", EXPIRING: "warning", EXPIRED: "error", ZERO_STOCK: "default" }[status]; }
function queryString(filters: Record<string, string | undefined>) { const params = new URLSearchParams(); Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); }); return params.toString(); }

export function StockReportManagement({ initial, initialError = "" }: { initial: ReportResult | null; initialError?: string }) {
  const [result, setResult] = useState(initial);
  const [medicineId, setMedicineId] = useState(initial?.filters.medicineId ?? "");
  const [lotId, setLotId] = useState(initial?.filters.lotId ?? "");
  const [location, setLocation] = useState(initial?.filters.location ?? "");
  const [status, setStatus] = useState(initial?.filters.status ?? "ALL");
  const [from, setFrom] = useState(initial?.filters.from ?? "");
  const [to, setTo] = useState(initial?.filters.to ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(initialError);
  const [exporting, setExporting] = useState(false);
  
  const csvHref = useMemo(() => `/api/inventory/reports/stock?${queryString({ medicineId, lotId, location, status, from, to, page: "1", pageSize: "100", format: "csv" })}`, [from, location, lotId, medicineId, status, to]);

  async function load(page = 1) {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/inventory/reports/stock?${queryString({ medicineId, lotId, location, status, from, to, page: String(page), pageSize: "20" })}`);
      const body = await response.json() as ReportResult & { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Không thể tải báo cáo tồn kho.");
      setResult(body);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể tải báo cáo tồn kho."); }
    finally { setLoading(false); }
  }

  async function retryInitialQuery() {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/inventory/reports/stock");
      const body = await response.json() as ReportResult & { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Không thể tải báo cáo tồn kho.");
      setResult(body);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể tải báo cáo tồn kho."); }
    finally { setLoading(false); }
  }

  async function exportCsv() {
    setExporting(true); setError("");
    try {
      const response = await fetch(csvHref);
      if (!response.ok) {
        const body = await response.json() as { error?: { message?: string } };
        throw new Error(body.error?.message ?? "Không thể xuất CSV báo cáo tồn kho.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `thclinic-stock-${result?.clinicDate ?? "report"}.csv`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể xuất CSV báo cáo tồn kho."); }
    finally { setExporting(false); }
  }

  if (!result) return (
    <div style={{ display: "grid", gap: 20 }}>
      <div style={{ border: "1px solid var(--line)", borderRadius: 18, background: "var(--surface)", padding: "16px 24px" }}>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <div>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: "var(--muted)" }}>BÁO CÁO TỒN KHO</p>
            <Title level={2} style={{ margin: 0, fontSize: 20 }}>Tồn hiện tại và thẻ kho</Title>
            <Text type="secondary">Không thể tải dữ liệu báo cáo.</Text>
          </div>
        </Flex>
        
        {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} />}
        <Button type="primary" onClick={() => void retryInitialQuery()} loading={loading}>Thử lại</Button>
      </div>
    </div>
  );

  const columns = [
    { title: "Thuốc", width: 220, render: (_: unknown, r: ReportItem) => <Space orientation="vertical" size={0}><Text strong>{r.medicineName}</Text><Text type="secondary" style={{ fontSize: 12 }}>{r.unitBase}</Text></Space> },
    { title: "Số lô", dataIndex: "lotNumber", width: 140 },
    { title: "Hạn dùng", width: 140, render: (_: unknown, r: ReportItem) => (
      <Space orientation="vertical" size={0}>
        <Text>{formatDateOnlyVi(r.expiryDate)}</Text>
        {r.daysUntilExpiry !== null && (
          <Text type="secondary" style={{ fontSize: 12 }}>
            {r.daysUntilExpiry < 0 ? `Đã quá ${Math.abs(r.daysUntilExpiry)} ngày` : r.daysUntilExpiry === 0 ? "Hết hạn hôm nay" : `Còn ${r.daysUntilExpiry} ngày`}
          </Text>
        )}
      </Space>
    ) },
    { title: "Vị trí", width: 160, render: (_: unknown, r: ReportItem) => <Space orientation="vertical" size={0}><Text strong>{r.locationCode}</Text><Text type="secondary" style={{ fontSize: 12 }}>{r.locationActive ? "Đang hoạt động" : "Đã ngừng dùng"}</Text></Space> },
    { title: "Số lượng", dataIndex: "qtyOnHand", width: 100, align: "right" as const },
    { title: "Trạng thái", width: 130, render: (_: unknown, r: ReportItem) => <Tag color={statusColor(r.status)}>{statusLabel(r.status)}</Tag> },
    { title: "Cập nhật", dataIndex: "updatedAt", width: 150, render: (v: string) => formatTimestamp(v) },
    { title: "Thao tác", width: 100, align: "center" as const, render: (_: unknown, r: ReportItem) => (
      <Link href={`/inventory/stock?medicineId=${r.medicineId}&lotId=${r.lotId}&locationId=${r.locationId}&openCard=1`} title="Mở tồn và thẻ kho">
        <Button size="small" icon={<ExportOutlined />} type="link">Mở tồn</Button>
      </Link>
    ) }
  ];

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div style={{ border: "1px solid var(--line)", borderRadius: 18, background: "var(--surface)", padding: "16px 24px" }}>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <div>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: "var(--muted)" }}>BÁO CÁO TỒN KHO</p>
            <Title level={2} style={{ margin: 0, fontSize: 20 }}>Tồn hiện tại và thẻ kho</Title>
            <Text type="secondary">Ngày phòng khám: {formatDateOnlyVi(result.clinicDate)} · Tạo lúc {formatTimestamp(result.generatedAt)}</Text>
          </div>
          <Button type="primary" icon={<ExportOutlined />} onClick={() => void exportCsv()} loading={exporting}>Xuất CSV</Button>
        </Flex>

        <div style={{ background: "var(--muted-surface)", padding: 16, borderRadius: 8, marginBottom: 20 }}>
          <Form layout="vertical">
            <Row gutter={16}>
              <Col span={6}>
                <Form.Item label="Thuốc" style={{ marginBottom: 12 }}>
                  <Select value={medicineId} onChange={setMedicineId} showSearch optionFilterProp="children" allowClear placeholder="Tất cả thuốc">
                    <Select.Option value="">Tất cả thuốc</Select.Option>
                    {result.selectors.medicines.map((medicine) => <Select.Option key={medicine.id} value={medicine.id}>{medicine.name}</Select.Option>)}
                  </Select>
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item label="Lô thuốc" style={{ marginBottom: 12 }}>
                  <Select value={lotId} onChange={setLotId} showSearch optionFilterProp="children" allowClear placeholder="Tất cả lô">
                    <Select.Option value="">Tất cả lô</Select.Option>
                    {result.selectors.lots.map((lot) => <Select.Option key={lot.id} value={lot.id}>{lot.lotNumber}</Select.Option>)}
                  </Select>
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item label="Vị trí / mã quét" style={{ marginBottom: 12 }}>
                  <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="LOC:<id> hoặc UUID" allowClear />
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item label="Trạng thái" style={{ marginBottom: 12 }}>
                  <Select value={status} onChange={setStatus}>
                    <Select.Option value="ALL">Tất cả</Select.Option>
                    <Select.Option value="ACTIVE">Đang dùng</Select.Option>
                    <Select.Option value="LOW_STOCK">Dưới ngưỡng</Select.Option>
                    <Select.Option value="EXPIRING">Sắp hết hạn</Select.Option>
                    <Select.Option value="EXPIRED">Quá hạn</Select.Option>
                    <Select.Option value="ZERO_STOCK">Hết tồn</Select.Option>
                    <Select.Option value="INACTIVE">Không hoạt động</Select.Option>
                  </Select>
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item label="Từ ngày" style={{ marginBottom: 0 }}>
                  <DatePicker style={{ width: "100%" }} value={from ? dayjs(from) : null} onChange={(d) => setFrom(d ? d.format("YYYY-MM-DD") : "")} format="DD/MM/YYYY" placeholder="Chọn ngày" />
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item label="Đến ngày" style={{ marginBottom: 0 }}>
                  <DatePicker style={{ width: "100%" }} value={to ? dayjs(to) : null} onChange={(d) => setTo(d ? d.format("YYYY-MM-DD") : "")} format="DD/MM/YYYY" placeholder="Chọn ngày" />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item label=" " style={{ marginBottom: 0 }}>
                  <Button type="primary" icon={<SearchOutlined />} onClick={() => void load(1)} loading={loading} style={{ width: "100%" }}>
                    Lọc báo cáo
                  </Button>
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </div>
        
        {error && <Alert type="error" message={error} showIcon closable onClose={() => setError("")} style={{ marginBottom: 16 }} />}

        <Flex justify="space-between" align="center" style={{ marginBottom: 16, padding: "8px 16px", background: "#f0f5ff", borderRadius: 8, borderLeft: "4px solid #1677ff" }}>
          <Space size={24}>
            <Text>{result.totalRows} dòng tồn</Text>
            <Text strong>Tổng tồn: {formatNumber(result.totalQty)}</Text>
          </Space>
          <Text type="secondary" style={{ fontSize: 12 }}>Điều kiện lọc được ghi trong file CSV</Text>
        </Flex>

        <Table
          dataSource={result.items}
          rowKey="id"
          columns={columns}
          loading={loading}
          pagination={{
            current: result.page,
            pageSize: result.pageSize,
            total: result.totalRows,
            onChange: (p) => void load(p),
            showSizeChanger: false,
            placement: ["bottomCenter"]
          }}
          scroll={{ x: 1000 }}
          locale={{ emptyText: "Không có dòng tồn phù hợp. Thử đổi bộ lọc hoặc quét lại mã vị trí đang hoạt động." }}
        />
      </div>
    </div>
  );
}

function formatNumber(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
