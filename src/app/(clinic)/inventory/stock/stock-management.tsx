"use client";
import type { MedicineBaseUnitLabel } from "@/shared/medicine-units";

import { PageHeading } from "@/app/components/page-heading";
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { Tabs, Button, Tag, Space, Typography, Flex, Alert, Card, Image, Tooltip } from "antd";
import { usePageSearch, type SearchConfig } from "@/app/components/page-search/search-store";
import { ClinicTable } from "@/app/components/clinic-table";
import { EyeOutlined, MedicineBoxOutlined, CheckCircleOutlined, StopOutlined } from "@ant-design/icons";

const { Text, Title } = Typography;

type LocationOption = { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
type MedicineSummary = { id: string; barcode: string | null; name: string; unitBase: MedicineBaseUnitLabel; active: boolean; imageKey: string | null };
type ProductStockItem = { scope: "product"; id: string; medicineId: string; qtyOnHand: number; updatedAt: string; medicine: MedicineSummary; status: { medicineActive: boolean } };
type LocationStockItem = { scope: "location"; id: string; medicineId: string; lotId: string; locationId: string; qtyOnHand: number; updatedAt: string; medicine: MedicineSummary; lot: { id: string; lotNumber: string; expiredDate: string | null }; location: LocationOption; status: { medicineActive: boolean; locationActive: boolean } };
type StockItem = ProductStockItem | LocationStockItem;
type CardEntry = { id: string; type: "NHAP" | "XUAT" | "DIEU_CHINH" | "CHUYEN_VI_TRI" | "HUY" | "TRA_NHA_CUNG_CAP"; medicineId: string; lotId: string; locationId: string; qtyDelta: number; reason: string | null; isReversal: boolean; performedBy: string; performedAt: string; lot: { id: string; lotNumber: string; expiredDate: string | null }; location: LocationOption };
type StockCard = { scope: "product" | "location"; stock: StockItem; items: CardEntry[]; page: number; pageSize: number; total: number; totalPages: number };
type View = "product" | "location";

function formatDateTime(value: string) { return new Date(value).toLocaleString("vi-VN"); }
function formatNumber(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function movementLabel(type: CardEntry["type"], isReversal: boolean, qtyDelta: number) { if (isReversal) return type === "CHUYEN_VI_TRI" ? "Hoàn tác chuyển vị trí" : type === "HUY" ? "Hoàn tác hủy thuốc" : "Hoàn tác trả nhà cung cấp"; return type === "NHAP" ? "Nhập (+)" : type === "XUAT" ? "Xuất (-)" : type === "DIEU_CHINH" ? "Điều chỉnh (+/-)" : type === "CHUYEN_VI_TRI" ? `Chuyển vị trí (${qtyDelta > 0 ? "+" : "-"})` : type === "HUY" ? "Hủy thuốc (-)" : "Trả nhà cung cấp (-)"; }
function movementColor(type: CardEntry["type"], isReversal: boolean, qtyDelta: number) { if (isReversal || type === "DIEU_CHINH") return "warning"; return qtyDelta > 0 ? "success" : "error"; }

export function StockManagement({ initialItems, initialView = "product", initialSearch = "", initialOpenCard = false, initialLocationId = "", initialTotal, initialTotalPages, locations }: { initialItems: StockItem[]; initialView?: View; initialSearch?: string; initialOpenCard?: boolean; initialLocationId?: string; initialTotal: number; initialTotalPages: number; locations: LocationOption[] }) {
  const [view, setView] = useState<View>(initialView);
  const [items, setItems] = useState<StockItem[]>(initialItems);
  const [search, setSearch] = useState(initialSearch);
  const [submittedSearch, setSubmittedSearch] = useState(initialSearch);
  const [locationId, setLocationId] = useState(initialLocationId);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(initialTotal);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  
  const [expandedKeys, setExpandedKeys] = useState<readonly React.Key[]>([]);
  const [selectedItem, setSelectedItem] = useState<StockItem | null>(null);
  const [card, setCard] = useState<StockCard | null>(null);
  const [cardLoading, setCardLoading] = useState(false);
  const [cardError, setCardError] = useState("");
  
  const cardRequestRef = useRef(0);
  const stockRequestRef = useRef(0);

  // Thanh tìm kiếm chung (icon cạnh chuông). Vị trí chỉ chọn một: chọn thêm mục mới thì thay mục cũ.
  const searchConfig = useMemo<SearchConfig>(() => ({
    placeholder: view === "product" ? "Tên thuốc" : "Thuốc, số lô, tầng",
    groups: view === "location" ? [{ key: "location", options: locations.map((loc) => ({ value: loc.id, label: `Tầng ${loc.level} · ${loc.code}${loc.active ? "" : " (Ngừng)"}` })) }] : [],
    state: { query: submittedSearch, filters: { location: locationId ? [locationId] : [] } },
    onChange: (next) => {
      const picked = next.filters.location ?? [];
      const nextLocation = view === "location" ? (picked.find((id) => id !== locationId) ?? picked[0] ?? "") : "";
      setSubmittedSearch(next.query); setSearch(next.query); setLocationId(nextLocation); setExpandedKeys([]); setPage(1);
      void load(view, 1, next.query, nextLocation);
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps -- load đọc state hiện tại mỗi lần render; chỉ cần đăng ký lại khi các giá trị này đổi.
  }), [view, locations, submittedSearch, locationId]);
  usePageSearch(searchConfig);

  async function load(targetView: View, targetPage: number, targetSearch = search, targetLocationId = locationId) {
    const requestId = ++stockRequestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ view: targetView, page: String(targetPage), pageSize: "10" });
      if (targetSearch.trim()) params.set("search", targetSearch.trim());
      if (targetView === "location" && targetLocationId) params.set("locationId", targetLocationId);
      const response = await fetch(`/api/inventory/stock?${params}`);
      const body = await response.json();
      if (requestId !== stockRequestRef.current) return;
      if (!response.ok) { setError(body.error?.message ?? "Không thể tải tồn kho."); return; }
      const resolvedTotalPages = Math.max(1, body.totalPages ?? 1);
      if (targetPage > resolvedTotalPages) { await load(targetView, resolvedTotalPages, targetSearch, targetLocationId); return; }
      setItems(body.items ?? []); setPage(body.page ?? targetPage); setTotal(body.total ?? 0); setTotalPages(resolvedTotalPages); setError("");
    } catch { if (requestId === stockRequestRef.current) setError("Không thể kết nối để tải tồn kho."); }
    finally { if (requestId === stockRequestRef.current) setLoading(false); }
  }

  async function loadCard(item: StockItem, targetPage = 1) {
    const requestId = ++cardRequestRef.current;
    if (targetPage === 1) setCard(null); setCardError(""); setCardLoading(true);
    try {
      const params = new URLSearchParams({ medicineId: item.medicineId, page: String(targetPage), pageSize: "10" });
      if (item.scope === "location") {
        const locItem = item as LocationStockItem;
        params.set("lotId", locItem.lotId);
        params.set("locationId", locItem.locationId);
      }
      const response = await fetch(`/api/inventory/stock/card?${params}`);
      const body = await response.json();
      if (requestId !== cardRequestRef.current) return;
      if (!response.ok) { setCardError(body.error?.message ?? "Không thể tải thẻ kho."); return; }
      setCard(body); setCardError("");
    } catch { if (requestId === cardRequestRef.current) setCardError("Không thể kết nối để tải thẻ kho."); }
    finally { if (requestId === cardRequestRef.current) setCardLoading(false); }
  }

  function toggleCard(item: StockItem) {
    const isExpanded = expandedKeys.includes(item.id);
    if (isExpanded) {
      setExpandedKeys([]); setSelectedItem(null); setCard(null);
    } else {
      setExpandedKeys([item.id]); setSelectedItem(item); loadCard(item, 1);
    }
  }

  useEffect(() => {
    if (!initialOpenCard) return;
    const timer = window.setTimeout(() => {
      const item = initialItems.find(candidate => candidate.scope === initialView);
      if (item) toggleCard(item);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cardColumns = [
    { title: "Thời gian", dataIndex: "performedAt", width: 150, render: (v: string) => formatDateTime(v) },
    { title: "Loại biến động", width: 180, render: (_: unknown, r: CardEntry) => <><Tag color={movementColor(r.type, r.isReversal, r.qtyDelta)}>{movementLabel(r.type, r.isReversal, r.qtyDelta)}</Tag>{r.reason && <div style={{ fontSize: 12, marginTop: 4, color: "var(--muted)" }}>{r.reason}</div>}</> },
    { title: "Số lô", width: 150, render: (_: unknown, r: CardEntry) => <div className="cell-stack"><Text strong>{r.lot.lotNumber}</Text><Text type="secondary" style={{ fontSize: 12 }}>{formatDateOnlyVi(r.lot.expiredDate)}</Text></div> },
    { title: "Vị trí", width: 150, render: (_: unknown, r: CardEntry) => <div className="cell-stack"><Text strong>Tầng {r.location.level}</Text><Text type="secondary" style={{ fontSize: 12 }}>{r.location.code}</Text></div> },
    { title: "Số lượng", width: 120, align: "right" as const, render: (_: unknown, r: CardEntry) => <Text strong type={r.qtyDelta > 0 ? "success" : r.qtyDelta < 0 ? "danger" : undefined}>{r.qtyDelta > 0 ? "+" : ""}{formatNumber(r.qtyDelta)}</Text> },
    { title: "Người thực hiện", dataIndex: "performedBy", width: 150 },
  ];

  const expandedRowRender = () => {
    return (
      <Card size="small" title="Lịch sử biến động" variant="borderless" style={{ margin: "16px 0", background: "var(--muted-surface)" }}>
        {cardError ? <Alert type="error" title={cardError} showIcon /> : (
          <ClinicTable
            dataSource={card?.items || []}
            rowKey="id"
            columns={cardColumns}
            pagination={card ? { current: card.page, total: card.total, pageSize: card.pageSize, onChange: (p) => loadCard(selectedItem!, p), showSizeChanger: false } : false}
            loading={cardLoading}
            size="small"
            scroll={{ x: 800 }}
          />
        )}
      </Card>
    );
  };

  function medicineCell(medicine: MedicineSummary, includeCode = false) {
    const image = medicine.imageKey
      ? <Image width={36} height={36} src={`/api/medicines/${medicine.id}/image?size=thumb`} preview={{ src: `/api/medicines/${medicine.id}/image` }} alt={`Ảnh ${medicine.name}`} style={{ objectFit: "cover", borderRadius: 6 }} />
      : <Flex align="center" justify="center" style={{ width: 36, height: 36, borderRadius: 6, color: "var(--muted)", background: "var(--muted-surface)", border: "1px solid var(--line)" }} aria-label="Chưa có ảnh thuốc"><MedicineBoxOutlined /></Flex>;
    return <Space size={8} align="center">{image}<div style={{ lineHeight: 1.2 }}><Text strong style={{ display: "block", lineHeight: 1.25 }}>{medicine.name}</Text>{includeCode && <Text type="secondary" style={{ display: "block", fontSize: 12, lineHeight: 1.2, marginTop: 2 }}>Mã: {medicine.barcode || "—"}</Text>}</div></Space>;
  }

  const productColumns = [
    { title: "Mã thuốc", width: 140, render: (_: unknown, r: ProductStockItem) => r.medicine.barcode || "—" },
    { title: "Thuốc", width: 280, render: (_: unknown, r: ProductStockItem) => medicineCell(r.medicine) },
    { title: "Số lượng", dataIndex: "qtyOnHand", width: 120, align: "right" as const, render: (v: number) => <Text strong>{formatNumber(v)}</Text> },
    { title: "Đơn vị cơ sở", width: 120, render: () => "Cái" },
    { title: "Trạng thái", width: 90, align: "center" as const, render: (_: unknown, r: ProductStockItem) => (
        <Tooltip title={r.status.medicineActive ? "Đang dùng" : "Thuốc ngừng dùng"}>
          {r.status.medicineActive ? <CheckCircleOutlined style={{ color: "var(--accent)", fontSize: 16 }} /> : <StopOutlined style={{ color: "var(--danger)", fontSize: 16 }} />}
        </Tooltip>
      ) },
    { title: "Thao tác", width: 100, align: "center" as const, render: (_: unknown, r: ProductStockItem) => <Button type="text" icon={<EyeOutlined />} onClick={(e) => { e.stopPropagation(); toggleCard(r); }} /> }
  ];

  const locationColumns = [
    { title: "Thuốc", width: 280, render: (_: unknown, r: LocationStockItem) => medicineCell(r.medicine, true) },
    { title: "Số lô", dataIndex: ["lot", "lotNumber"], width: 120 },
    { title: "Hạn dùng", width: 120, render: (_: unknown, r: LocationStockItem) => r.lot?.expiredDate ? formatDateOnlyVi(r.lot.expiredDate) : "Không hạn" },
    { title: "Vị trí", width: 150, render: (_: unknown, r: LocationStockItem) => r.location ? <div style={{ lineHeight: 1.2 }}><Text strong style={{ display: "block", lineHeight: 1.25 }}>Tầng {r.location.level}</Text><Text type="secondary" style={{ display: "block", fontSize: 12, lineHeight: 1.2, marginTop: 2 }}>{r.location.code}</Text></div> : <Text type="secondary">Chưa xác định</Text> },
    { title: "Số lượng", dataIndex: "qtyOnHand", width: 120, align: "right" as const, render: (v: number) => <Text strong>{formatNumber(v)}</Text> },
    { title: "Đơn vị cơ sở", width: 120, render: () => "Cái" },
    { title: "Trạng thái", width: 90, align: "center" as const, render: (_: unknown, r: LocationStockItem) => {
        const inactive = [];
        if (!r.status.medicineActive) inactive.push("Thuốc ngừng dùng");
        if (!r.status.locationActive) inactive.push("Vị trí ngừng dùng");
        return (
          <Tooltip title={inactive.length ? inactive.join(", ") : "Đang dùng"}>
            {inactive.length ? <StopOutlined style={{ color: "var(--danger)", fontSize: 16 }} /> : <CheckCircleOutlined style={{ color: "var(--accent)", fontSize: 16 }} />}
          </Tooltip>
        );
    } },
    { title: "Thao tác", width: 100, align: "center" as const, render: (_: unknown, r: LocationStockItem) => <Button type="text" icon={<EyeOutlined />} onClick={(e) => { e.stopPropagation(); toggleCard(r); }} /> }
  ];

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {error && <Alert type="error" title={error} showIcon closable onClose={() => setError("")} style={{ marginBottom: 0 }} />}
      
      <div>
        <Tabs
          activeKey={view}
          onChange={(key) => { setView(key as View); setExpandedKeys([]); setSelectedItem(null); setPage(1); load(key as View, 1, submittedSearch, key === "location" ? locationId : ""); }}
          items={[
            { key: "product", label: "Tồn theo sản phẩm" },
            { key: "location", label: "Tồn theo vị trí" }
          ]}
        />
        
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20, marginTop: 8 }} wrap>
          <PageHeading title={<>{view === "product" ? "Tổng tồn theo thuốc" : "Số dư theo lô và vị trí"}</>} note="Dùng biểu tượng tìm kiếm cạnh chuông để tìm thuốc, số lô hoặc tầng; tab Tồn theo vị trí có thể lọc theo vị trí kệ." />
        </Flex>

        <ClinicTable
          className="list-table"
          dataSource={items}
          rowKey="id"
          loading={loading}
          pagination={{ current: page, total, pageSize: 10, onChange: (p) => load(view, p, submittedSearch, view === "location" ? locationId : ""), showSizeChanger: false, placement: ["bottomCenter"] }}
          columns={(view === "product" ? productColumns : locationColumns) as never[]}
          expandable={{
            expandedRowRender,
            expandedRowKeys: expandedKeys,
            onExpand: (_, record) => toggleCard(record),
            expandIcon: () => null // Hide the default + icon since we use the Eye action button
          }}
          scroll={{ x: 1000 }}
        />
      </div>
    </div>
  );
}
