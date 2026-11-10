"use client";


import { VisitStatusTags } from "./visit-status";
import { useCan } from "@/app/components/permissions";
import { READ_ONLY_HINT } from "@/app/components/subscription-read-only";
import { PageHeading } from "@/app/components/page-heading";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { useRouter } from "next/navigation";
import { generateUUID } from "@/app/uuid";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Tooltip, Input, Modal, Select, Space, Typography, Flex, InputNumber } from "antd";
import { ClinicTable } from "@/app/components/clinic-table";


import { ModalTitle } from "@/app/components/modal-title";
import { usePageSearch, type SearchConfig } from "@/app/components/page-search/search-store";
import { type BodySiteValue } from "@/shared/body-regions";
import { CheckCircleOutlined, UndoOutlined, EditOutlined, PlusOutlined, DeleteOutlined } from "@ant-design/icons";



const { Text } = Typography;
const { TextArea } = Input;

type VisitStatus = "DRAFT" | "CONFIRMED" | "CANCELLED";
type ClinicalFields = { reasonForVisit: string; symptoms: string; examFindings: string; diagnosis: string; conclusion: string; recommendation: string; serviceFee: number; revisitDate: string | null };
type PrescriptionLine = { id: string; prescriptionId: string; medicineId: string; quantityBase: number; unitBaseSnapshot: "Hộp" | "Cái"; conversionUnitSnapshot: number; unitPriceSnapshot: number; lineAmount: number; externalPurchase: boolean; notes: string; createdAt: string; medicine: { id: string; name: string; active: boolean } };
type FefoAllocation = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string; locationId: string; locationCode: string; quantityBase: number };
type FefoExcluded = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string | null; locationId: string; locationCode: string; qtyOnHand: number; reasonCode: string };
type FefoAvailableCandidate = { stockId: string; lotId: string; lotNumber: string; expiryDate: string; locationId: string; locationCode: string; qtyOnHand: number };
type FefoPreviewLine = { lineId: string; medicineId: string; medicineName: string; quantityRequestedBase: number; quantityAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; allocations: FefoAllocation[]; excluded: FefoExcluded[]; availableCandidates: FefoAvailableCandidate[] };
type FefoPreview = { prescriptionId: string; visitId: string; clinicDate: string; totalRequestedBase: number; totalAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; lines: FefoPreviewLine[] };
type Visit = { id: string; visitCode: string | null; patientId: string; visitDate: string; status: VisitStatus; patient: PatientOption; prescription: { id: string; status: "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED"; totalAmount: number } } & ClinicalFields & { totalAmount: number; bodySites?: BodySiteValue[]; cancelReason?: string | null; cancelledAt?: string | null; reopenReason?: string | null; reopenedAt?: string | null; paraclinicalAmount?: number; paraclinicalOpenOrders?: number; paraclinicalResultedOrders?: number; cashierEnabled?: boolean; due?: number; paid?: number; outstanding?: number; payments?: Array<{ id: string; amount: number; method: "CASH" | "TRANSFER" | "CARD" | null }> };
type StockDeductionItem = { medicineId: string; medicineName: string; locationCode: string; lotNumber: string; expiryDate: string | null; quantityBase: number };
type PatientOption = { id: string; patientCode: string; fullName: string; gender: "Nam" | "Nữ" | "Khác" | "Chưa xác định"; phoneRaw: string | null; birthDate: string | null };


export function VisitsWorkspace({ initialItems, initialTotal, initialTotalPages, initialSearch = "" }: { initialItems: Visit[]; initialTotal: number; initialTotalPages: number; initialSearch?: string }) {
  const can = useCan();
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [, setTotalPages] = useState(initialTotalPages);
  const [page, setPage] = useState(1);
  const [submittedSearch, setSubmittedSearch] = useState(initialSearch);
  const [filters, setFilters] = useState<Record<string, string[]>>({ status: [], period: [], revisit: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<FefoPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  // Phân bổ lô đang chỉnh cho từng dòng toa — khởi tạo theo đề xuất FEFO mỗi khi preview mới về,
  // người dùng có thể sửa lại (đổi số lượng, thêm/xóa lô) miễn tổng mỗi dòng khớp quantityBase.
  const [lineAllocations, setLineAllocations] = useState<Record<string, Array<{ stockId: string; quantityBase: number }>>>({});
  // Hộp thoại xác nhận hoàn thành: hiện các lô sẽ bị trừ (FEFO, chỉnh được) trước khi chốt phiếu.
  const [completeDialog, setCompleteDialog] = useState<{ visitId: string; label: string; stockLineCount: number; externalLineCount: number; alreadyDeducted: boolean } | null>(null);
  const [completingRowId, setCompletingRowId] = useState<string | null>(null);
  // Hủy phiếu đã hoàn thành: xem trước phần kho sẽ được hoàn lại, bắt buộc nhập lý do.
  const [reopenTarget, setReopenTarget] = useState<Visit | null>(null);
  const [reopenReasonText, setReopenReasonText] = useState("");
  const [reopenItems, setReopenItems] = useState<StockDeductionItem[] | null>(null);
  const [reopenError, setReopenError] = useState("");
  const [reopening, setReopening] = useState(false);
  const reopenKeyRef = useRef("");
  const completeKeyRef = useRef("");
  const [dispensing, setDispensing] = useState(false);
  const [dispenseError, setDispenseError] = useState("");
  const [hydrated, setHydrated] = useState(false);
  

  useEffect(() => { setHydrated(true); }, []);
  
  const listRequestRef = useRef(0);
  const previewRequestRef = useRef(0);

  const load = useCallback(async (nextPage = page, nextSearch = submittedSearch, nextFilters = filters) => {
    const requestId = ++listRequestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(nextPage), pageSize: "10", search: nextSearch });
      for (const key of ["status", "period", "revisit"]) if (nextFilters[key]?.length) params.set(key, nextFilters[key].join(","));
      const response = await fetch(`/api/clinical/visits?${params}`);
      const body = await response.json();
      if (requestId !== listRequestRef.current) return;
      if (!response.ok) { setError(response.status === 401 ? "Phiên đăng nhập hết hạn." : body.error?.message ?? "Lỗi tải lượt khám."); return; }
      setItems(body.items ?? []); setTotal(body.total ?? 0); setTotalPages(body.totalPages ?? 1); setPage(nextPage); setError("");
    } catch { if (requestId === listRequestRef.current) setError("Lỗi kết nối tải lượt khám."); }
    finally { if (requestId === listRequestRef.current) setLoading(false); }
  }, [filters, page, submittedSearch]);

  // Thanh tìm kiếm chung (icon cạnh chuông) điều khiển danh sách này. "Thời gian" và "Tái khám" chỉ chọn một nên khi chọn mới thì thay giá trị cũ.
  const searchConfig = useMemo<SearchConfig>(() => ({
    placeholder: "Mã hồ sơ, tên hoặc SĐT",
    groups: [
      { key: "status", options: [{ value: "DRAFT", label: "Nháp" }, { value: "CONFIRMED", label: "Đã hoàn thành" }, { value: "CANCELLED", label: "Đã hủy" }] },
      { key: "period", options: [{ value: "today", label: "Hôm nay" }, { value: "7d", label: "7 ngày gần đây" }, { value: "30d", label: "30 ngày gần đây" }] },
      { key: "revisit", options: [{ value: "has", label: "Có hẹn tái khám" }] },
    ],
    state: { query: submittedSearch, filters },
    onChange: (next) => {
      const single = (key: string) => (next.filters[key]?.length > 1 ? next.filters[key].filter((value) => !filters[key]?.includes(value)).slice(-1) : next.filters[key] ?? []);
      const normalized = { ...next.filters, period: single("period") };
      setSubmittedSearch(next.query); setFilters(normalized); void load(1, next.query, normalized);
    },
  }), [filters, load, submittedSearch]);
  usePageSearch(searchConfig);




  /** Xem trước phân bổ lô FEFO cho các dòng cần trừ kho; trả null (và báo lỗi) nếu không xem trước được. */
  async function loadPreview(visitId: string, reportError: (message: string) => void): Promise<FefoPreview | null> {
    const requestId = ++previewRequestRef.current;
    setPreviewLoading(true); setPreview(null);
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/prescription/preview`, { method: "POST" });
      const body = await response.json();
      if (!response.ok || !body.preview) throw new Error(body.error?.message ?? "Không thể kiểm tra tồn kho.");
      if (requestId !== previewRequestRef.current) return null;
      setPreview(body.preview);
      const nextAllocations: Record<string, Array<{ stockId: string; quantityBase: number }>> = {};
      for (const line of body.preview.lines as FefoPreviewLine[]) {
        nextAllocations[line.lineId] = line.allocations.map((a) => ({ stockId: a.stockId, quantityBase: a.quantityBase }));
      }
      setLineAllocations(nextAllocations);
      return body.preview as FefoPreview;
    } catch (err: unknown) {
      reportError(err instanceof Error ? err.message : "Không thể kiểm tra tồn kho.");
      return null;
    } finally { if (requestId === previewRequestRef.current) setPreviewLoading(false); }
  }

  // Sửa phân bổ lô cho 1 dòng toa: đổi số lượng 1 lô, thêm lô mới (SL 0 để người dùng tự nhập),
  // hoặc xóa 1 lô khỏi danh sách đã chọn.
  function setAllocationQuantity(lineId: string, stockId: string, quantityBase: number) {
    setLineAllocations((curr) => ({ ...curr, [lineId]: (curr[lineId] ?? []).map((a) => a.stockId === stockId ? { ...a, quantityBase } : a) }));
  }
  function addAllocation(lineId: string, stockId: string) {
    setLineAllocations((curr) => {
      const existing = curr[lineId] ?? [];
      if (existing.some((a) => a.stockId === stockId)) return curr;
      return { ...curr, [lineId]: [...existing, { stockId, quantityBase: 0 }] };
    });
  }
  function removeAllocation(lineId: string, stockId: string) {
    setLineAllocations((curr) => ({ ...curr, [lineId]: (curr[lineId] ?? []).filter((a) => a.stockId !== stockId) }));
  }

  /** Xác nhận hoàn thành: một lệnh duy nhất chốt phiếu và trừ kho theo toa (bỏ qua dòng mua ngoài). */
  async function confirmComplete() {
    if (!completeDialog || dispensing) return;
    const { visitId } = completeDialog;
    setDispensing(true); setDispenseError("");
    try {
      const allocations = preview ? preview.lines.flatMap((line) => (lineAllocations[line.lineId] ?? []).filter((a) => a.quantityBase > 0).map((a) => ({ lineId: line.lineId, stockId: a.stockId, quantityBase: a.quantityBase }))) : [];
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/complete`, { method: "POST", headers: { "idempotency-key": completeKeyRef.current, "content-type": "application/json" }, body: JSON.stringify({ allocations }) });
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Không thể hoàn thành phiếu khám.");
      setCompleteDialog(null);
      await load(1, submittedSearch);
    } catch (err: unknown) {
      setDispenseError(err instanceof Error ? err.message : "Không thể hoàn thành phiếu khám.");
    } finally { setDispensing(false); }
  }



  /** Tạo và sửa phiếu khám nay làm trên trang phiếu khám (cùng bố cục với trang xem). */
  function openCreate() { router.push("/visits/new"); }
  function openEdit(item: Visit) { router.push(`/visits/${item.id}?edit=1`); }

  function openDetail(item: Visit) { router.push(`/visits/${item.id}`); }

  /**
   * Chuẩn bị hộp thoại hoàn thành cho một phiếu đã lưu: tải toa và xem trước vị trí/lô xuất kho (FEFO) cho các dòng
   * cần trừ kho. Dùng chung cho nút trong form và nút ngoài danh sách. Trả false (đã báo lỗi) nếu không mở được.
   */
  async function openCompleteDialog(visitId: string, label: string, reportError: (message: string) => void): Promise<boolean> {
    setDispenseError("");
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/prescription`);
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Không thể tải toa thuốc.");
      const lines = (body.item.lines ?? []) as PrescriptionLine[];
      const stockLines = lines.filter((line) => !line.externalPurchase);
      // Toa đã trừ kho từ trước (quy trình cũ) hoặc không có dòng cần trừ: không cần chọn vị trí xuất.
      const alreadyDeducted = body.item.status !== "DRAFT";
      const needsStock = stockLines.length > 0 && !alreadyDeducted;
      if (needsStock) {
        if (!await loadPreview(visitId, reportError)) return false;
      } else { setPreview(null); setLineAllocations({}); }
      completeKeyRef.current = generateUUID();
      setCompleteDialog({ visitId, label, stockLineCount: needsStock ? stockLines.length : 0, externalLineCount: lines.length - stockLines.length, alreadyDeducted });
      return true;
    } catch (e: unknown) {
      reportError(e instanceof Error ? e.message : "Không thể chuẩn bị hoàn thành phiếu.");
      return false;
    }
  }


  async function openReopenDialog(visit: Visit) {
    setReopenTarget(visit); setReopenReasonText(""); setReopenError(""); setReopenItems(null);
    reopenKeyRef.current = generateUUID();
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visit.id)}/stock-deductions`);
      const body = await response.json();
      if (!response.ok || !body.items) throw new Error(body.error?.message ?? "Không thể tải danh sách xuất kho của phiếu.");
      setReopenItems(body.items as StockDeductionItem[]);
    } catch (err: unknown) {
      setReopenError(err instanceof Error ? err.message : "Không thể tải danh sách xuất kho của phiếu.");
    }
  }

  async function confirmReopen() {
    if (!reopenTarget || reopening || !reopenReasonText.trim()) return;
    setReopening(true); setReopenError("");
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(reopenTarget.id)}/reopen`, { method: "POST", headers: { "idempotency-key": reopenKeyRef.current, "content-type": "application/json" }, body: JSON.stringify({ reason: reopenReasonText.trim() }) });
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? "Không thể mở lại phiếu khám.");
      const reopenedId = reopenTarget.id;
      setReopenTarget(null);
        await load(1, submittedSearch);
      // Phiếu đã về nháp: mở thẳng form chỉnh sửa để bác sĩ sửa rồi hoàn thành lại.
      const detail = await fetch(`/api/clinical/visits/${encodeURIComponent(reopenedId)}`).then((r) => r.ok ? r.json() : null).catch(() => null);
      if (detail?.item) openEdit(detail.item as Visit);
    } catch (err: unknown) {
      setReopenError(err instanceof Error ? err.message : "Không thể mở lại phiếu khám.");
    } finally { setReopening(false); }
  }

  /** Từ danh sách: hoàn thành phiếu nháp đã lưu, không cần mở form sửa. */
  async function completeFromList(record: Visit) {
    if (completingRowId || dispensing) return;
    setCompletingRowId(record.id); setError("");
    try {
      await openCompleteDialog(record.id, [record.visitCode, record.patient.fullName].filter(Boolean).join(" · "), setError);
    } finally { setCompletingRowId(null); }
  }

  /** Bảng chọn lô cho một dòng thuốc: mặc định theo FEFO, bác sĩ có thể đổi số lượng, thêm hoặc bỏ lô. */
  function renderAllocationEditor(line: FefoPreviewLine) {
    const currentAllocations = lineAllocations[line.lineId] ?? [];
    const allocatedTotal = currentAllocations.reduce((sum, a) => sum + (a.quantityBase || 0), 0);
    const matched = allocatedTotal === line.quantityRequestedBase;
    const usedStockIds = new Set(currentAllocations.map((a) => a.stockId));
    const addableCandidates = line.availableCandidates.filter((c) => !usedStockIds.has(c.stockId));
    return (
      <div key={line.lineId} style={{ marginBottom: 16 }}>
        <Flex justify="space-between" align="center" style={{ marginBottom: 8 }}>
          <Text strong>{line.medicineName}</Text>
          <Text type={matched ? "success" : "danger"} strong>{allocatedTotal}/{line.quantityRequestedBase}</Text>
        </Flex>
        {!line.fullyAvailable && <Alert type="error" showIcon style={{ marginBottom: 8 }} title={`Thiếu ${line.shortageBase} đơn vị trong kho. Nhập thêm kho hoặc tích "Mua ngoài" cho dòng này.`} />}
        <ClinicTable
          dataSource={currentAllocations} rowKey="stockId" size="small" pagination={false}
          locale={{ emptyText: "Chưa có lô nào được chọn" }}
          columns={[
            { title: "Vị trí xuất", render: (_, a) => <Text strong>{line.availableCandidates.find((c) => c.stockId === a.stockId)?.locationCode ?? "—"}</Text> },
            { title: "Số lô", render: (_, a) => line.availableCandidates.find((c) => c.stockId === a.stockId)?.lotNumber ?? "—" },
            { title: "Hạn dùng", render: (_, a) => formatDateOnlyVi(line.availableCandidates.find((c) => c.stockId === a.stockId)?.expiryDate ?? null) },
            { title: "Tồn lô", width: 90, align: "right", render: (_, a) => line.availableCandidates.find((c) => c.stockId === a.stockId)?.qtyOnHand ?? 0 },
            { title: "SL lấy", width: 100, render: (_, a) => <InputNumber min={0} max={line.availableCandidates.find((c) => c.stockId === a.stockId)?.qtyOnHand} value={a.quantityBase} onChange={(val) => setAllocationQuantity(line.lineId, a.stockId, val || 0)} style={{ width: "100%" }} /> },
            { title: "", width: 50, align: "center", render: (_, a) => <Button type="text" danger icon={<DeleteOutlined />} aria-label="Bỏ lô" onClick={() => removeAllocation(line.lineId, a.stockId)} /> },
          ]}
        />
        {addableCandidates.length > 0 && (
          <Select
            showSearch={{ optionFilterProp: "label" }} placeholder="Thêm vị trí/lô khác để xuất" style={{ width: "100%", marginTop: 8 }} value={null}
            onChange={(stockId) => { if (stockId) addAllocation(line.lineId, stockId); }}
            options={addableCandidates.map((c) => ({ value: c.stockId, label: `${c.locationCode} · Lô ${c.lotNumber} · HD ${formatDateOnlyVi(c.expiryDate)} · Tồn ${c.qtyOnHand}` }))}
          />
        )}
      </div>
    );
  }


  return (
    <div style={{ display: "grid", gap: 20 }}>
      {error && <Alert type="error" title={error} showIcon closable onClose={() => setError("")} style={{ marginBottom: 0 }} />}
      
      <div>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <PageHeading title="Danh sách lượt khám" note="Dùng biểu tượng tìm kiếm cạnh chuông để tìm theo mã hồ sơ, tên hoặc SĐT; lọc theo trạng thái, thời gian và tái khám." />
          <Space>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate} disabled={!can("visit.write")} title={can("visit.write") ? undefined : READ_ONLY_HINT}>Lượt khám mới</Button>
          </Space>
        </Flex>

        <ClinicTable
          className="visits-table list-table"
          dataSource={items}
          rowKey="id"
          size="small"
          loading={loading}
          pagination={{ current: page, total, pageSize: 10, onChange: (p) => load(p, submittedSearch), showSizeChanger: false, placement: ["bottomCenter"] }}
          onRow={(record) => ({ onClick: () => openDetail(record), style: { cursor: "pointer" } })}
          columns={[
            { title: "Mã phiếu", dataIndex: "visitCode", width: 110, render: (v) => v ? <Text style={{ fontFamily: '"Fira Code", monospace', fontWeight: 600, color: "var(--primary-dark)" }}>{v}</Text> : <Text type="secondary">—</Text> },
            { title: "Ngày khám", dataIndex: "visitDate", width: 120, render: (v) => formatDateOnlyVi(v) },
            { title: "Bệnh nhân", width: 200, dataIndex: ["patient", "fullName"] },
            { title: "Kết luận", width: 240, render: (_, r) => r.conclusion ? <Text ellipsis={{ tooltip: r.conclusion }}>{r.conclusion}</Text> : <Text type="secondary">—</Text> },
            { title: "Trạng thái", dataIndex: "status", width: 190, render: (_: VisitStatus, r: Visit) => <VisitStatusTags visit={r} /> },
            { title: "Thao tác", width: 100, align: "center", render: (_, r) => r.status === "DRAFT" ? (
              <Space size={4}>
                <Tooltip title="Sửa phiếu nháp"><Button type="text" icon={<EditOutlined />} aria-label={`Sửa phiếu ${r.visitCode ?? ""}`} onClick={(e) => { e.stopPropagation(); openEdit(r); }} /></Tooltip>
                <Tooltip title="Hoàn thành phiếu (trừ kho)"><Button type="text" icon={<CheckCircleOutlined style={{ color: "var(--accent)" }} />} loading={completingRowId === r.id} aria-label={`Hoàn thành phiếu ${r.visitCode ?? ""}`} onClick={(e) => { e.stopPropagation(); void completeFromList(r); }} /></Tooltip>
              </Space>
            ) : r.status === "CONFIRMED" ? (
              <Tooltip title="Mở lại để chỉnh sửa (hoàn kho)"><Button type="text" icon={<UndoOutlined />} aria-label={`Mở lại phiếu ${r.visitCode ?? ""}`} onClick={(e) => { e.stopPropagation(); void openReopenDialog(r); }} /></Tooltip>
            ) : <Text type="secondary" style={{ fontSize: 12 }}>Đã hủy</Text> }
          ]}
          scroll={{ x: 1070 }}
        />
      </div>

      {hydrated && <Modal
        open={Boolean(completeDialog)} width="min(900px, calc(100vw - 32px))" destroyOnHidden mask={{ closable: false }}
        title={<ModalTitle icon={<CheckCircleOutlined />}>{`Hoàn thành phiếu khám${completeDialog?.label ? ` - ${completeDialog.label}` : ""}`}</ModalTitle>}
        onCancel={() => { if (!dispensing) { setCompleteDialog(null); setDispenseError(""); } }}
        okText="Xác nhận hoàn thành" cancelText="Đóng" confirmLoading={dispensing}
        okButtonProps={{ disabled: previewLoading || Boolean(preview && (!preview.fullyAvailable || preview.lines.some((line) => (lineAllocations[line.lineId] ?? []).reduce((sum, a) => sum + (a.quantityBase || 0), 0) !== line.quantityRequestedBase))) }}
        onOk={() => void confirmComplete()}
      >
        {dispenseError && <Alert type="error" showIcon title={dispenseError} style={{ marginBottom: 12 }} />}
        <Alert type="warning" showIcon style={{ marginBottom: 12 }} title="Sau khi hoàn thành, phiếu là chính thức và không thể sửa. Kho được trừ ngay từ các vị trí và lô bên dưới; bạn có thể đổi vị trí xuất cho từng thuốc." />
        {completeDialog && completeDialog.externalLineCount > 0 && (
          <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>{completeDialog.externalLineCount} dòng thuốc mua ngoài: giữ trong toa, không trừ kho và không tính tiền.</Text>
        )}
        {completeDialog && completeDialog.stockLineCount === 0
          ? <Text>{completeDialog.alreadyDeducted ? "Toa này đã được trừ kho trước đây; hoàn thành chỉ chốt phiếu, không trừ lại." : "Toa không có thuốc cần trừ kho."}</Text>
          : previewLoading ? <Text type="secondary">Đang kiểm tra tồn kho...</Text>
          : preview?.lines.map((line) => renderAllocationEditor(line))}
      </Modal>}

      {hydrated && <Modal
        open={Boolean(reopenTarget)} width="min(820px, calc(100vw - 32px))" destroyOnHidden mask={{ closable: false }}
        title={<ModalTitle icon={<UndoOutlined />}>{`Mở lại phiếu khám${reopenTarget ? ` - ${[reopenTarget.visitCode, reopenTarget.patient.fullName].filter(Boolean).join(" · ")}` : ""}`}</ModalTitle>}
        onCancel={() => { if (!reopening) setReopenTarget(null); }}
        okText="Mở lại và hoàn kho" cancelText="Không mở lại" okButtonProps={{ disabled: !reopenReasonText.trim() || reopenItems === null }} confirmLoading={reopening}
        onOk={() => void confirmReopen()}
      >
        {reopenError && <Alert type="error" showIcon title={reopenError} style={{ marginBottom: 12 }} />}
        <Alert type="warning" showIcon style={{ marginBottom: 12 }} title="Kho được hoàn lại đúng các vị trí và lô bên dưới (bút toán nhập mới, lịch sử xuất kho cũ giữ nguyên). Phiếu và toa trở về Nháp để chỉnh sửa; sau khi sửa, bấm Hoàn thành phiếu để trừ kho lại theo nội dung mới." />
        {reopenItems === null && !reopenError ? <Text type="secondary">Đang tải danh sách xuất kho...</Text> : (
          <ClinicTable<StockDeductionItem>
            dataSource={reopenItems ?? []} rowKey={(item) => `${item.locationCode}:${item.lotNumber}:${item.medicineId}`} pagination={false} size="small" scroll={{ x: 600 }}
            locale={{ emptyText: "Phiếu này không có thuốc đã trừ kho nên không có gì cần hoàn." }}
            columns={[
              { title: "Thuốc", dataIndex: "medicineName" },
              { title: "Hoàn về vị trí", width: 130, render: (_, item) => <Text strong>{item.locationCode}</Text> },
              { title: "Số lô", width: 120, dataIndex: "lotNumber" },
              { title: "Hạn dùng", width: 110, render: (_, item) => formatDateOnlyVi(item.expiryDate) },
              { title: "SL hoàn", width: 90, align: "right", dataIndex: "quantityBase" },
            ]}
          />
        )}
        <div style={{ marginTop: 16 }}>
          <Flex gap={4} style={{ marginBottom: 6 }}><Text style={{ color: "var(--danger)" }}>*</Text><Text strong>Lý do mở lại</Text></Flex>
          <TextArea value={reopenReasonText} onChange={(event) => setReopenReasonText(event.target.value)} maxLength={500} showCount autoSize={{ minRows: 2, maxRows: 5 }} placeholder="Ví dụ: nhập nhầm số lượng, cần đổi thuốc..." />
        </div>
      </Modal>}
    </div>
  );
}

