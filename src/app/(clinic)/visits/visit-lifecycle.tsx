"use client";
import type { MedicineBaseUnitLabel } from "@/shared/medicine-units";

import { useRef, useState, type ReactNode } from "react";
import { Alert, Button, Flex, Input, InputNumber, Modal, Select, Typography } from "antd";
import { CheckCircleOutlined, DeleteOutlined, StopOutlined, UndoOutlined } from "@ant-design/icons";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { generateUUID } from "@/app/uuid";

const { Text } = Typography;
const { TextArea } = Input;

type PrescriptionLine = { id: string; prescriptionId: string; medicineId: string; quantityBase: number; unitBaseSnapshot: MedicineBaseUnitLabel; conversionUnitSnapshot: number; unitPriceSnapshot: number; lineAmount: number; externalPurchase: boolean; notes: string; createdAt: string; medicine: { id: string; name: string; active: boolean } };
type FefoAllocation = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string; locationId: string; locationCode: string; quantityBase: number };
type FefoExcluded = { stockId: string; medicineId: string; lotId: string; lotNumber: string; expiryDate: string | null; locationId: string; locationCode: string; qtyOnHand: number; reasonCode: string };
type FefoAvailableCandidate = { stockId: string; lotId: string; lotNumber: string; expiryDate: string; locationId: string; locationCode: string; qtyOnHand: number };
type FefoPreviewLine = { lineId: string; medicineId: string; medicineName: string; quantityRequestedBase: number; quantityAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; allocations: FefoAllocation[]; excluded: FefoExcluded[]; availableCandidates: FefoAvailableCandidate[] };
type FefoPreview = { prescriptionId: string; visitId: string; clinicDate: string; totalRequestedBase: number; totalAllocatedBase: number; shortageBase: number; fullyAvailable: boolean; lines: FefoPreviewLine[] };
type StockDeductionItem = { medicineId: string; medicineName: string; locationCode: string; lotNumber: string; expiryDate: string | null; quantityBase: number };

export type LifecycleVisit = { id: string; visitCode: string | null; patientName: string };
type Mode = "reopen" | "cancel";

/**
 * Hoàn thành, mở lại và hủy phiếu khám (hộp thoại xác nhận lô FEFO và hoàn kho), dùng chung cho danh sách và trang phiếu.
 * `onDone` chạy sau khi server xác nhận; `kind` cho biết thao tác để nơi gọi làm tiếp (vd mở lại thì vào chế độ sửa).
 */
export function useVisitLifecycle({ onDone }: { onDone: (kind: "complete" | Mode, visitId: string) => void | Promise<void> }) {
  const [preview, setPreview] = useState<FefoPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [lineAllocations, setLineAllocations] = useState<Record<string, Array<{ stockId: string; quantityBase: number }>>>({});
  const [completeDialog, setCompleteDialog] = useState<{ visitId: string; label: string; stockLineCount: number; externalLineCount: number; alreadyDeducted: boolean } | null>(null);
  const [reopenTarget, setReopenTarget] = useState<(LifecycleVisit & { mode: Mode }) | null>(null);
  const [reopenReasonText, setReopenReasonText] = useState("");
  const [reopenItems, setReopenItems] = useState<StockDeductionItem[] | null>(null);
  const [reopenError, setReopenError] = useState("");
  const [reopening, setReopening] = useState(false);
  const reopenKeyRef = useRef("");
  const completeKeyRef = useRef("");
  const previewRequestRef = useRef(0);
  const [dispensing, setDispensing] = useState(false);
  const [dispenseError, setDispenseError] = useState("");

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
      await onDone("complete", visitId);
    } catch (err: unknown) {
      setDispenseError(err instanceof Error ? err.message : "Không thể hoàn thành phiếu khám.");
    } finally { setDispensing(false); }
  }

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



  /** Mở hộp thoại mở lại (hoàn kho, phiếu về nháp) hoặc hủy hẳn (hoàn kho, phiếu thành Đã hủy); cùng xem trước phần kho sẽ hoàn. */
  async function openReopenDialog(visit: LifecycleVisit, mode: Mode = "reopen") {
    setReopenTarget({ ...visit, mode }); setReopenReasonText(""); setReopenError(""); setReopenItems(null);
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
    const { id, mode } = reopenTarget;
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(id)}/${mode}`, { method: "POST", headers: { "idempotency-key": reopenKeyRef.current, "content-type": "application/json" }, body: JSON.stringify({ reason: reopenReasonText.trim() }) });
      const body = await response.json();
      if (!response.ok || !body.item) throw new Error(body.error?.message ?? (mode === "cancel" ? "Không thể hủy phiếu khám." : "Không thể mở lại phiếu khám."));
      setReopenTarget(null);
      await onDone(mode, id);
    } catch (err: unknown) {
      setReopenError(err instanceof Error ? err.message : "Thao tác không thành công.");
    } finally { setReopening(false); }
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

  const isCancel = reopenTarget?.mode === "cancel";
  const dialogs: ReactNode = (
    <>
      <Modal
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
      </Modal>

      <Modal
        open={Boolean(reopenTarget)} width="min(820px, calc(100vw - 32px))" destroyOnHidden mask={{ closable: false }}
        title={<ModalTitle icon={isCancel ? <StopOutlined /> : <UndoOutlined />}>{`${isCancel ? "Hủy phiếu khám" : "Mở lại phiếu khám"}${reopenTarget ? ` - ${[reopenTarget.visitCode, reopenTarget.patientName].filter(Boolean).join(" · ")}` : ""}`}</ModalTitle>}
        onCancel={() => { if (!reopening) setReopenTarget(null); }}
        okText={isCancel ? "Hủy phiếu và hoàn kho" : "Mở lại và hoàn kho"} cancelText={isCancel ? "Không hủy" : "Không mở lại"} okButtonProps={{ danger: isCancel, disabled: !reopenReasonText.trim() || reopenItems === null }} confirmLoading={reopening}
        onOk={() => void confirmReopen()}
      >
        {reopenError && <Alert type="error" showIcon title={reopenError} style={{ marginBottom: 12 }} />}
        <Alert type="warning" showIcon style={{ marginBottom: 12 }} title={`Kho được hoàn lại đúng các vị trí và lô bên dưới (bút toán nhập mới, lịch sử xuất kho cũ giữ nguyên). ${isCancel ? "Phiếu và toa chuyển sang Đã hủy và không khôi phục được." : "Phiếu và toa trở về Nháp để chỉnh sửa; sau khi sửa, bấm Hoàn thành phiếu để trừ kho lại theo nội dung mới."}`} />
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
          <Flex gap={4} style={{ marginBottom: 6 }}><Text style={{ color: "var(--danger)" }}>*</Text><Text strong>{isCancel ? "Lý do hủy" : "Lý do mở lại"}</Text></Flex>
          <TextArea value={reopenReasonText} onChange={(event) => setReopenReasonText(event.target.value)} maxLength={500} showCount autoSize={{ minRows: 2, maxRows: 5 }} placeholder={isCancel ? "Ví dụ: lập nhầm bệnh nhân, bệnh nhân không khám nữa..." : "Ví dụ: nhập nhầm số lượng, cần đổi thuốc..."} />
        </div>
      </Modal>
    </>
  );

  return { dialogs, openCompleteDialog, openReopenDialog, busy: dispensing || reopening };
}
