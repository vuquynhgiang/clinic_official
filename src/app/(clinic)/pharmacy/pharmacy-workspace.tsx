"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { App, Button, Collapse, Form, Input, InputNumber, Modal, Select, Space, Tabs, Tag, Tooltip, Typography } from "antd";
import { DeleteOutlined, EyeOutlined, MedicineBoxOutlined, RollbackOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { Note } from "@/app/components/note";
import { usePageSearch, type SearchConfig } from "@/app/components/page-search/search-store";
import { STD_FORM_PROPS } from "@/app/components/std-form";
import { generateUUID } from "@/app/uuid";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import type { PendingVisit, SalePreview, SaleView, VisitSaleDetail } from "@/server/pharmacy/prisma-pharmacy-repository";

const { Text } = Typography;
const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;
const METHOD_LABEL = { CASH: "Tiền mặt", TRANSFER: "Chuyển khoản", CARD: "Thẻ" } as const;
type Method = keyof typeof METHOD_LABEL;
const dateTime = (iso: string) => new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

/**
 * Quầy dược: sau khi bác sĩ hoàn thành phiếu khám, bệnh nhân quyết định mua thuốc nào ở phòng khám thì dược sĩ chọn dòng và số lượng,
 * hệ thống xuất kho theo FEFO và ghi thanh toán trong cùng một phiếu bán thuốc. Có thể mua một phần và quay lại mua tiếp; hủy phiếu bán thì hoàn kho.
 */
/**
 * `canVoid`: có quyền hủy phiếu bán thuốc (`pharmacy.void`); không có thì ẩn nút hủy, server vẫn chặn.
 * `canDispense`: có quyền bán (`pharmacy.dispense`); không có (ví dụ gói đã bỏ tính năng kho, D58) thì chỉ còn tab Phiếu đã bán.
 */
export function PharmacyWorkspace({ canVoid = false, canDispense = true }: { canVoid?: boolean; canDispense?: boolean }) {
  const { message, modal } = App.useApp();
  const [tab, setTab] = useState<"pending" | "sales">(canDispense ? "pending" : "sales");
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<PendingVisit[]>([]);
  const [sales, setSales] = useState<SaleView[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [detailVisitId, setDetailVisitId] = useState<string | null>(null);
  const [viewSale, setViewSale] = useState<SaleView | null>(null);

  const searchConfig = useMemo<SearchConfig>(() => ({
    placeholder: tab === "pending" ? "Tên, mã bệnh nhân hoặc mã phiếu khám" : "Mã phiếu bán, mã phiếu khám, tên hoặc mã bệnh nhân",
    groups: [], state: { query, filters: {} as Record<string, string[]> }, onChange: (next) => setQuery(next.query),
  }), [tab, query]);
  usePageSearch(searchConfig);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const response = tab === "pending"
      ? await apiFetch<{ items: PendingVisit[] }>(`/api/pharmacy/queue?search=${encodeURIComponent(query)}`)
      : await apiFetch<{ items: SaleView[] }>(`/api/pharmacy/sales?search=${encodeURIComponent(query)}`);
    setLoading(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể tải dữ liệu quầy dược.")); return; }
    if (tab === "pending") setPending((response.data as { items: PendingVisit[] }).items); else setSales((response.data as { items: SaleView[] }).items);
  }, [tab, query]);
  useEffect(() => { const timer = setTimeout(() => void load(), 250); return () => clearTimeout(timer); }, [load]);

  function voidSale(sale: SaleView) {
    let reason = "";
    // Một khóa cho hộp thoại này: bấm lại sau khi mất phản hồi không bị báo "đã hủy trước đó".
    const idempotencyKey = generateUUID();
    modal.confirm({
      title: `Hủy phiếu bán thuốc ${sale.saleCode}?`, okText: "Hủy phiếu và hoàn kho", cancelText: "Không hủy", okButtonProps: { danger: true },
      content: (<div style={{ display: "grid", gap: 8 }}><Note>Kho được hoàn lại đúng lô và vị trí đã xuất. Hoàn tiền cho bệnh nhân làm ngoài hệ thống; lý do được lưu lại.</Note><Input.TextArea rows={2} maxLength={500} placeholder="Lý do hủy (bắt buộc)" onChange={(event) => { reason = event.target.value; }} /></div>),
      onOk: async () => {
        if (reason.trim().length < 3) { message.error("Nhập lý do hủy (tối thiểu 3 ký tự)."); throw new Error("reason"); }
        const response = await apiFetch(`/api/pharmacy/sales/${sale.id}/void`, { method: "POST", body: { reason: reason.trim() }, idempotencyKey });
        if (!response.ok) { message.error(apiErrorMessage(response, "Không thể hủy phiếu bán thuốc.")); throw new Error("void"); }
        message.success(`Đã hủy phiếu ${sale.saleCode} và hoàn kho.`); setViewSale(null); void load();
      },
    });
  }

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <Tabs activeKey={tab} onChange={(key) => setTab(key as "pending" | "sales")} items={[...(canDispense ? [{ key: "pending", label: "Chờ xuất thuốc" }] : []), { key: "sales", label: "Phiếu đã bán" }]} style={{ marginBottom: 0 }} />
      {!canDispense && <Note>Chỉ xem và hủy phiếu bán đã có. Bán thuốc mới cần quyền bán thuốc và gói có tính năng kho.</Note>}
      {error && <Note tone="danger">{error}</Note>}
      {tab === "pending" ? (
        <ClinicTable<PendingVisit>
          rowKey="visitId" dataSource={pending} loading={loading} pagination={false} locale={{ emptyText: "Không có toa nào đang chờ xuất thuốc." }}
          columns={[
            { title: "Bệnh nhân", render: (_v, row) => <span className="cell-stack"><strong>{row.patientName}</strong><Text type="secondary" style={{ fontSize: 12 }}>{row.patientCode}</Text></span> },
            { title: "Phiếu khám", dataIndex: "visitCode", width: 150, render: (value: string | null) => value ?? "—" },
            { title: "Hoàn thành lúc", width: 150, render: (_v, row) => dateTime(row.completedAt) },
            { title: "Thuốc chưa bán", width: 130, align: "center", render: (_v, row) => `${row.remainingLineCount}/${row.lineCount}` },
            { title: "Tiền thuốc còn lại", width: 160, align: "right", render: (_v, row) => money(row.remainingAmount) },
            { title: "", width: 80, align: "right", render: (_v, row) => <Tooltip title="Bán thuốc"><Button type="primary" icon={<MedicineBoxOutlined />} aria-label={`Bán thuốc cho ${row.patientName}`} onClick={() => setDetailVisitId(row.visitId)} /></Tooltip> },
          ]}
        />
      ) : (
        <ClinicTable<SaleView>
          rowKey="id" dataSource={sales} loading={loading} pagination={false} locale={{ emptyText: "Chưa có phiếu bán thuốc." }}
          columns={[
            { title: "Mã phiếu bán", dataIndex: "saleCode", width: 150 },
            { title: "Bệnh nhân", render: (_v, row) => <span className="cell-stack"><strong>{row.patientName}</strong><Text type="secondary" style={{ fontSize: 12 }}>{row.patientCode} · {row.visitCode ?? "—"}</Text></span> },
            { title: "Thời gian", width: 150, render: (_v, row) => dateTime(row.soldAt) },
            { title: "Hình thức", width: 120, render: (_v, row) => METHOD_LABEL[row.paymentMethod] },
            { title: "Thành tiền", width: 140, align: "right", render: (_v, row) => <span style={row.status === "VOID" ? { textDecoration: "line-through", color: "var(--muted)" } : undefined}>{money(row.total)}</span> },
            { title: "Trạng thái", width: 110, render: (_v, row) => row.status === "VOID" ? <Tag style={{ marginInlineEnd: 0 }}>Đã hủy</Tag> : <Tag color="green" style={{ marginInlineEnd: 0 }}>Đã bán</Tag> },
            { title: "", width: 110, align: "right", render: (_v, row) => (
              <Space size={0}>
                <Tooltip title="Xem chi tiết"><Button type="text" icon={<EyeOutlined />} aria-label={`Xem ${row.saleCode}`} onClick={() => setViewSale(row)} /></Tooltip>
                {canVoid && row.status === "ACTIVE" && <Tooltip title="Hủy phiếu, hoàn kho"><Button type="text" danger icon={<RollbackOutlined />} aria-label={`Hủy ${row.saleCode}`} onClick={() => voidSale(row)} /></Tooltip>}
              </Space>) },
          ]}
        />
      )}
      <SaleModal visitId={detailVisitId} onClose={() => setDetailVisitId(null)} onSold={(sale) => { setDetailVisitId(null); message.success(`Đã bán thuốc, phiếu ${sale.saleCode}: ${money(sale.total)}.`); void load(); }} />
      <Modal open={viewSale !== null} onCancel={() => setViewSale(null)} footer={null} centered width={720} destroyOnHidden title={<ModalTitle icon={<EyeOutlined />}>{viewSale ? `Phiếu bán thuốc ${viewSale.saleCode}` : ""}</ModalTitle>}>
        {viewSale && (
          <div style={{ display: "grid", gap: 8 }}>
            <Note>{viewSale.patientName} ({viewSale.patientCode}) · phiếu khám {viewSale.visitCode ?? "—"} · {dateTime(viewSale.soldAt)} · {METHOD_LABEL[viewSale.paymentMethod]}{viewSale.status === "VOID" ? ` · đã hủy: ${viewSale.voidReason ?? ""}` : ""}</Note>
            <ClinicTable<SaleView["lines"][number]> rowKey={(line) => `${line.medicineName}-${line.quantity}`} dataSource={viewSale.lines} pagination={false} scroll={{ x: 560 }}
              columns={[
                { title: "Thuốc", dataIndex: "medicineName" },
                { title: "Lô / vị trí", render: (_v, line) => line.allocations.map((a) => `${a.lotNumber} · ${a.locationCode} × ${a.quantityBase}`).join("; ") },
                { title: "SL", width: 90, align: "right", render: (_v, line) => `${line.quantity} ${line.unit}` },
                { title: "Thành tiền", width: 120, align: "right", render: (_v, line) => money(line.amount) },
              ]} />
            <div style={{ textAlign: "right" }}><Text strong>Tổng: {money(viewSale.total)}</Text></div>
          </div>
        )}
      </Modal>
    </div>
  );
}

/** Bán thuốc cho một phiếu khám: chọn số lượng từng dòng, xem trước lô FEFO và thành tiền, chọn hình thức thanh toán rồi xuất kho và thu tiền. */
function SaleModal({ visitId, onClose, onSold }: { visitId: string | null; onClose: () => void; onSold: (sale: SaleView) => void }) {
  const [detail, setDetail] = useState<VisitSaleDetail | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<Method>("CASH");
  const [preview, setPreview] = useState<SalePreview | null>(null);
  // Lô/vị trí xuất cho từng dòng: mặc định theo FEFO của lần xem trước, dược sĩ đổi được (đổi số lượng, thêm hoặc bỏ lô).
  const [manual, setManual] = useState<Record<string, Array<{ stockId: string; quantity: number }>>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [key, setKey] = useState("");
  // Dòng thuốc nào mở/đóng phần vị trí xuất; chưa chọn thì tự mở dòng chưa phân bổ đủ.
  const [openLines, setOpenLines] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!visitId) return;
    let cancelled = false;
    void apiFetch<{ item: VisitSaleDetail }>(`/api/pharmacy/visits/${visitId}`).then((response) => {
      if (cancelled) return;
      if (!response.ok) { setError(apiErrorMessage(response, "Không thể tải toa thuốc.")); return; }
      setDetail(response.data.item); setOpenLines({}); setError(""); setPreview(null); setMethod("CASH"); setKey(generateUUID());
      setQuantities(Object.fromEntries(response.data.item.lines.map((line) => [line.prescriptionLineId, line.remaining])));
    });
    return () => { cancelled = true; };
  }, [visitId]);

  const items = useMemo(() => Object.entries(quantities).filter(([, quantity]) => quantity > 0).map(([prescriptionLineId, quantity]) => ({ prescriptionLineId, quantity })), [quantities]);
  const itemsKey = JSON.stringify(items);

  useEffect(() => {
    if (!visitId || !detail || items.length === 0) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void apiFetch<{ preview: SalePreview }>("/api/pharmacy/preview", { method: "POST", body: { visitId, items } }).then((response) => {
        if (cancelled) return;
        if (!response.ok) { setError(apiErrorMessage(response, "Không thể xem trước phân bổ kho.")); setPreview(null); return; }
        setError(""); setPreview(response.data.preview);
        setManual(Object.fromEntries(response.data.preview.lines.map((line) => [line.prescriptionLineId, line.allocations.map((a) => ({ stockId: a.stockId, quantity: a.quantityBase }))])));
      });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
    // items đã gói trong itemsKey; items là mảng mới mỗi lần nên không đưa vào deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visitId, detail, itemsKey]);

  const shownPreview = items.length > 0 ? preview : null;
  const total = items.reduce((sum, item) => sum + item.quantity * (detail?.lines.find((line) => line.prescriptionLineId === item.prescriptionLineId)?.unitPrice ?? 0), 0);
  const allocatedOf = (lineId: string) => (manual[lineId] ?? []).reduce((sum, item) => sum + (item.quantity || 0), 0);
  const allocationsOk = Boolean(shownPreview) && items.every((item) => allocatedOf(item.prescriptionLineId) === item.quantity);
  const canSell = Boolean(detail) && items.length > 0 && allocationsOk && !saving;

  async function submit() {
    if (!visitId || !canSell) return;
    setSaving(true); setError("");
    const response = await apiFetch<{ item: SaleView }>("/api/pharmacy/sales", { method: "POST", body: { visitId, items, paymentMethod: method, allocations: items.flatMap((item) => (manual[item.prescriptionLineId] ?? []).filter((a) => a.quantity > 0).map((a) => ({ prescriptionLineId: item.prescriptionLineId, stockId: a.stockId, quantity: a.quantity }))) }, idempotencyKey: key });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể bán thuốc.")); return; }
    onSold(response.data.item);
  }

  return (
    <Modal
      open={visitId !== null} onCancel={() => { if (!saving) { onClose(); setDetail(null); } }} centered width={900} destroyOnHidden styles={{ body: { maxHeight: "calc(100vh - 220px)", overflowY: "auto", paddingRight: 8 } }}
      title={<ModalTitle icon={<MedicineBoxOutlined />}>{detail ? `Bán thuốc - ${detail.patient.name} (${detail.patient.code})` : "Bán thuốc"}</ModalTitle>}
      okText="Xuất kho và thu tiền" cancelText="Đóng" okButtonProps={{ disabled: !canSell, loading: saving }} onOk={() => void submit()}
    >
      {error && <Note tone="danger" style={{ marginBottom: 8 }}>{error}</Note>}
      {detail && (
        <div style={{ display: "grid", gap: 8 }}>
          <Note>Phiếu khám {detail.visitCode ?? "—"}. Nhập số lượng bệnh nhân mua lần này (0 là không mua); phần chưa mua vẫn còn trong danh sách chờ. Vị trí và lô xuất mặc định theo FEFO, đổi được bên dưới.</Note>
          <ClinicTable<VisitSaleDetail["lines"][number]>
            rowKey="prescriptionLineId" dataSource={detail.lines} pagination={false} scroll={{ x: 760 }}
            columns={[
              { title: "Thuốc", render: (_v, line) => <span className="cell-stack"><strong>{line.medicineName}</strong>{line.notes && <Text type="secondary" style={{ fontSize: 12 }}>{line.notes}</Text>}</span> },
              { title: "Đã kê", width: 80, align: "right", render: (_v, line) => `${line.prescribed} ${line.unit}` },
              { title: "Đã bán", width: 80, align: "right", dataIndex: "sold" },
              { title: "Còn lại", width: 80, align: "right", dataIndex: "remaining" },
              { title: "Mua lần này", width: 120, render: (_v, line) => <InputNumber variant="underlined" min={0} max={line.remaining} precision={0} disabled={line.remaining === 0} value={quantities[line.prescriptionLineId] ?? 0} style={{ width: 90 }} aria-label={`Số lượng mua ${line.medicineName}`} onChange={(value) => setQuantities((previous) => ({ ...previous, [line.prescriptionLineId]: Number(value ?? 0) }))} /> },
              { title: "Đơn giá", width: 100, align: "right", render: (_v, line) => money(line.unitPrice) },
              { title: "Thành tiền", width: 120, align: "right", render: (_v, line) => money((quantities[line.prescriptionLineId] ?? 0) * line.unitPrice) },
            ]}
          />
          {shownPreview && <Collapse size="small" activeKey={shownPreview.lines.filter((line) => openLines[line.prescriptionLineId] ?? allocatedOf(line.prescriptionLineId) !== line.quantity).map((line) => line.prescriptionLineId)} onChange={(keys) => { const open = new Set(Array.isArray(keys) ? keys : [keys]); setOpenLines(Object.fromEntries(shownPreview.lines.map((line) => [line.prescriptionLineId, open.has(line.prescriptionLineId)]))); }} items={shownPreview.lines.map((line) => {
            const rows = manual[line.prescriptionLineId] ?? [];
            const total = allocatedOf(line.prescriptionLineId);
            const byStock = new Map(line.availableCandidates.map((candidate) => [candidate.stockId, candidate]));
            const usedIds = new Set(rows.map((row) => row.stockId));
            const addable = line.availableCandidates.filter((candidate) => !usedIds.has(candidate.stockId));
            const setRows = (next: Array<{ stockId: string; quantity: number }>) => setManual((previous) => ({ ...previous, [line.prescriptionLineId]: next }));
            const summary = rows.map((row) => `${byStock.get(row.stockId)?.locationCode ?? "—"} × ${row.quantity}`).join(", ");
            return {
              key: line.prescriptionLineId,
              label: <span style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}><Text strong>{line.medicineName}</Text><Text type="secondary" ellipsis style={{ fontSize: 12, flex: 1, minWidth: 0 }}>Vị trí xuất: {rows.length === 0 ? "chưa chọn" : `${rows.length} vị trí (${summary})`}</Text></span>,
              extra: <Text type={total === line.quantity ? "success" : "danger"} strong>{total}/{line.quantity} {line.unit}</Text>,
              children: (
              <div style={{ display: "grid", gap: 4 }}>
                {line.shortage > 0 && total < line.quantity && addable.length === 0 && <Note tone="danger">Kho không đủ: thiếu {line.quantity - total} {line.unit}. Giảm số lượng mua hoặc nhập thêm kho.</Note>}
                <ClinicTable<{ stockId: string; quantity: number }>
                  rowKey="stockId" dataSource={rows} pagination={false} size="small" scroll={{ x: 560 }} locale={{ emptyText: "Chưa chọn lô nào" }}
                  columns={[
                    { title: "Vị trí xuất", render: (_v, row) => <Text strong>{byStock.get(row.stockId)?.locationCode ?? "—"}</Text> },
                    { title: "Số lô", render: (_v, row) => byStock.get(row.stockId)?.lotNumber ?? "—" },
                    { title: "Hạn dùng", width: 110, render: (_v, row) => formatDateOnlyVi(byStock.get(row.stockId)?.expiryDate ?? null) },
                    { title: "Tồn lô", width: 80, align: "right", render: (_v, row) => byStock.get(row.stockId)?.qtyOnHand ?? 0 },
                    { title: "SL lấy", width: 110, render: (_v, row) => <InputNumber variant="underlined" min={0} max={byStock.get(row.stockId)?.qtyOnHand} precision={0} value={row.quantity} style={{ width: 80 }} aria-label={`Số lượng lấy lô ${byStock.get(row.stockId)?.lotNumber ?? ""}`} onChange={(value) => setRows(rows.map((item) => item.stockId === row.stockId ? { ...item, quantity: Number(value ?? 0) } : item))} /> },
                    { title: "", width: 50, align: "center", render: (_v, row) => <Button type="text" danger icon={<DeleteOutlined />} aria-label="Bỏ lô" onClick={() => setRows(rows.filter((item) => item.stockId !== row.stockId))} /> },
                  ]}
                />
                {addable.length > 0 && (
                  <Select
                    showSearch={{ optionFilterProp: "label" }} placeholder="Thêm vị trí hoặc lô khác để xuất" style={{ width: "100%" }} value={null}
                    onChange={(stockId) => { if (stockId) setRows([...rows, { stockId, quantity: Math.max(0, Math.min(line.quantity - total, byStock.get(stockId)?.qtyOnHand ?? 0)) }]); }}
                    options={addable.map((candidate) => ({ value: candidate.stockId, label: `${candidate.locationCode} · lô ${candidate.lotNumber} · HD ${formatDateOnlyVi(candidate.expiryDate)} · tồn ${candidate.qtyOnHand}` }))}
                  />
                )}
              </div>
              ),
            };
          })} />}
          <Form {...STD_FORM_PROPS} style={{ marginTop: 4 }}>
            <Form.Item label="Hình thức thanh toán" required>
              <Select value={method} onChange={setMethod} options={(Object.keys(METHOD_LABEL) as Method[]).map((value) => ({ value, label: METHOD_LABEL[value] }))} />
            </Form.Item>
            <Form.Item label="Thành tiền"><Text strong style={{ fontSize: 16, color: "var(--primary-dark)" }}>{money(total)}</Text></Form.Item>
          </Form>
        </div>
      )}
    </Modal>
  );
}
