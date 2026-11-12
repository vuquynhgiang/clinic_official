"use client";
import { useRef, useState, type ReactNode } from "react";
import { Alert, Flex, Input, Modal, Typography } from "antd";
import { CheckCircleOutlined, StopOutlined, UndoOutlined } from "@ant-design/icons";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { generateUUID } from "@/app/uuid";
import { Note } from "@/app/components/note";

const { Text } = Typography;
const { TextArea } = Input;

type StockDeductionItem = { medicineId: string; medicineName: string; locationCode: string; lotNumber: string; expiryDate: string | null; quantityBase: number };

export type LifecycleVisit = { id: string; visitCode: string | null; patientName: string };
type Mode = "reopen" | "cancel";

/**
 * Hoàn thành, mở lại và hủy phiếu khám (hộp thoại xác nhận), dùng chung cho danh sách và trang phiếu.
 * `onDone` chạy sau khi server xác nhận; `kind` cho biết thao tác để nơi gọi làm tiếp (vd mở lại thì vào chế độ sửa).
 */
export function useVisitLifecycle({ onDone }: { onDone: (kind: "complete" | Mode, visitId: string) => void | Promise<void> }) {
  const [completeDialog, setCompleteDialog] = useState<{ visitId: string; label: string; lineCount: number } | null>(null);
  const [reopenTarget, setReopenTarget] = useState<(LifecycleVisit & { mode: Mode }) | null>(null);
  const [reopenReasonText, setReopenReasonText] = useState("");
  const [reopenItems, setReopenItems] = useState<StockDeductionItem[] | null>(null);
  const [reopenError, setReopenError] = useState("");
  const [reopening, setReopening] = useState(false);
  const reopenKeyRef = useRef("");
  const completeKeyRef = useRef("");
  const [dispensing, setDispensing] = useState(false);
  const [dispenseError, setDispenseError] = useState("");

  /** Hoàn thành chỉ chốt phiếu khám và toa; không trừ kho và không tính tiền thuốc (bệnh nhân mua thuốc ở quầy dược). */
  async function confirmComplete() {
    if (!completeDialog || dispensing) return;
    const { visitId } = completeDialog;
    setDispensing(true); setDispenseError("");
    try {
      const response = await fetch(`/api/clinical/visits/${encodeURIComponent(visitId)}/complete`, { method: "POST", headers: { "idempotency-key": completeKeyRef.current, "content-type": "application/json" }, body: JSON.stringify({}) });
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
      completeKeyRef.current = generateUUID();
      setCompleteDialog({ visitId, label, lineCount: (body.item.lines ?? []).length });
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

  const isCancel = reopenTarget?.mode === "cancel";
  const dialogs: ReactNode = (
    <>
      <Modal
        open={Boolean(completeDialog)} width={520} centered destroyOnHidden
        title={<ModalTitle icon={<CheckCircleOutlined />}>{`Hoàn thành phiếu khám${completeDialog?.label ? ` - ${completeDialog.label}` : ""}`}</ModalTitle>}
        onCancel={() => { if (!dispensing) { setCompleteDialog(null); setDispenseError(""); } }}
        okText="Xác nhận hoàn thành" cancelText="Đóng" confirmLoading={dispensing}
        onOk={() => void confirmComplete()}
      >
        {dispenseError && <Alert type="error" showIcon title={dispenseError} style={{ marginBottom: 12 }} />}
        <Note>Sau khi hoàn thành, phiếu là chính thức và không thể sửa. Việc xuất kho và thu tiền thuốc do quầy dược thực hiện khi bệnh nhân quyết định mua thuốc tại phòng khám{completeDialog && completeDialog.lineCount > 0 ? ` (toa có ${completeDialog.lineCount} thuốc)` : ""}.</Note>
      </Modal>

      <Modal
        open={Boolean(reopenTarget)} width="min(820px, calc(100vw - 32px))" destroyOnHidden mask={{ closable: false }}
        title={<ModalTitle icon={isCancel ? <StopOutlined /> : <UndoOutlined />}>{`${isCancel ? "Hủy phiếu khám" : "Mở lại phiếu khám"}${reopenTarget ? ` - ${[reopenTarget.visitCode, reopenTarget.patientName].filter(Boolean).join(" · ")}` : ""}`}</ModalTitle>}
        onCancel={() => { if (!reopening) setReopenTarget(null); }}
        okText={isCancel ? "Hủy phiếu" : "Mở lại"} cancelText={isCancel ? "Không hủy" : "Không mở lại"} okButtonProps={{ danger: isCancel, disabled: !reopenReasonText.trim() || reopenItems === null }} confirmLoading={reopening}
        onOk={() => void confirmReopen()}
      >
        {reopenError && <Alert type="error" showIcon title={reopenError} style={{ marginBottom: 12 }} />}
        <Note style={{ marginBottom: 12 }}>{`${reopenItems && reopenItems.length > 0 ? "Kho được hoàn lại đúng các vị trí và lô bên dưới (bút toán nhập mới, lịch sử xuất kho cũ giữ nguyên). " : "Thuốc đã bán tại quầy dược không bị hoàn ở đây: nếu toa đã có phiếu bán thuốc thì phải hủy phiếu bán thuốc trước. "}${isCancel ? "Phiếu và toa chuyển sang Đã hủy và không khôi phục được." : "Phiếu và toa trở về Nháp để chỉnh sửa; sau khi sửa, bấm Hoàn thành phiếu để chốt lại."}`}</Note>
        {reopenItems === null && !reopenError ? <Text type="secondary">Đang tải danh sách xuất kho...</Text> : (
          <ClinicTable<StockDeductionItem>
            dataSource={reopenItems ?? []} rowKey={(item) => `${item.locationCode}:${item.lotNumber}:${item.medicineId}`} pagination={false} size="small" scroll={{ x: 600 }}
            locale={{ emptyText: "Không có thuốc nào đã trừ kho theo quy trình cũ nên không có gì cần hoàn." }}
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
