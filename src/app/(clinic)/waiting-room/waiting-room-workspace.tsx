"use client";

import { PageHeading } from "@/app/components/page-heading";
import { ClinicTable } from "@/app/components/clinic-table";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, App, Button, Form, Modal, Popconfirm, Select, Tag, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import { CloseCircleOutlined, FileTextOutlined, PlusOutlined, SearchOutlined, SoundOutlined } from "@ant-design/icons";
import { ModalTitle } from "@/app/components/modal-title";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";

type DisplayStatus = "WAITING" | "IN_PROGRESS" | "DONE" | "CANCELLED";
type PatientOption = { id: string; patientCode: string; fullName: string; phoneRaw: string | null };
type Ticket = { id: string; number: number; patient: PatientOption; appointmentCode: string | null; visitId: string; visitCode: string | null; status: DisplayStatus; calledAt: string | null };

const STATUS_LABEL: Record<DisplayStatus, string> = { WAITING: "Đang chờ", IN_PROGRESS: "Đang khám", DONE: "Xong", CANCELLED: "Đã hủy" };
// Màu qua token CSS, không hardcode mã màu.
const STATUS_COLOR: Record<DisplayStatus, string> = { WAITING: "var(--warning)", IN_PROGRESS: "var(--primary)", DONE: "var(--accent)", CANCELLED: "var(--muted)" };
const POLL_MS = 15_000;

async function readError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error?.message ?? fallback;
}

export function WaitingRoomWorkspace() {
  const { message } = App.useApp();
  const subscriptionReadOnly = useWriteLocked("queue.manage", useSubscriptionReadOnly());
  const [items, setItems] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [patientId, setPatientId] = useState<string | undefined>();
  const [patientOptions, setPatientOptions] = useState<PatientOption[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const searchRequest = useRef(0);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/clinical/queue", { cache: "no-store" });
      if (!response.ok) throw new Error(await readError(response, "Không thể tải phòng chờ."));
      setItems((await response.json()).items as Ticket[]);
      setLoadError("");
    } catch (error) { setLoadError(error instanceof Error ? error.message : "Không thể tải phòng chờ."); }
    finally { setLoading(false); }
  }, []);

  // Phòng chờ đổi liên tục (nhiều người thao tác): tự làm mới định kỳ thay vì bắt người dùng bấm tải lại.
  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  function searchPatients(value: string) {
    clearTimeout(searchTimer.current);
    searchRequest.current += 1;
    const requestId = searchRequest.current;
    if (!value.trim()) { setPatientOptions([]); return; }
    searchTimer.current = setTimeout(() => {
      void fetch(`/api/clinical/patients?search=${encodeURIComponent(value)}&page=1&pageSize=10`).then((r) => r.json()).then((body) => { if (requestId === searchRequest.current) setPatientOptions(body.items ?? []); }).catch(() => { if (requestId === searchRequest.current) setPatientOptions([]); });
    }, 250);
  }

  async function act(ticket: Ticket, action: "call" | "cancel") {
    try {
      const response = await fetch(`/api/clinical/queue/${ticket.id}/${action}`, { method: "POST" });
      if (!response.ok) throw new Error(await readError(response, "Không thể thực hiện thao tác."));
      message.success(action === "call" ? `Đã gọi số ${ticket.number}.` : `Đã hủy số ${ticket.number}.`);
    } catch (error) { message.error(error instanceof Error ? error.message : "Không thể thực hiện thao tác."); }
    void load();
  }

  async function takeNumber() {
    if (!patientId) { setFormError("Chọn bệnh nhân."); return; }
    setSaving(true);
    setFormError("");
    try {
      const response = await fetch("/api/clinical/queue", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: JSON.stringify({ patientId }) });
      if (!response.ok) throw new Error(await readError(response, "Không thể lấy số."));
      const body = await response.json();
      message.success(`Đã cấp số ${body.item.number}.`);
      setModalOpen(false);
      void load();
    } catch (error) { setFormError(error instanceof Error ? error.message : "Không thể lấy số."); }
    finally { setSaving(false); }
  }

  const count = (status: DisplayStatus) => items.filter((item) => item.status === status).length;
  const columns: ColumnsType<Ticket> = [
    { title: "Số", dataIndex: "number", width: 80, render: (value: number) => <strong style={{ fontSize: 20, color: "var(--primary-dark)" }}>{value}</strong> },
    { title: "Bệnh nhân", dataIndex: "patient", render: (patient: PatientOption) => <span><strong>{patient.fullName}</strong><br /><span style={{ color: "var(--muted)", fontSize: 12 }}>{patient.patientCode}{patient.phoneRaw ? ` · ${patient.phoneRaw}` : ""}</span></span> },
    { title: "Nguồn", dataIndex: "appointmentCode", width: 160, render: (code: string | null) => code ?? <span style={{ color: "var(--muted)" }}>Vãng lai</span> },
    { title: "Trạng thái", dataIndex: "status", width: 130, render: (status: DisplayStatus) => <Tag style={{ color: STATUS_COLOR[status], borderColor: STATUS_COLOR[status], background: "transparent" }}>{STATUS_LABEL[status]}</Tag> },
    {
      title: "", key: "actions", width: 140, align: "right",
      render: (_value, ticket) => {
        const open = ticket.status === "WAITING" || ticket.status === "IN_PROGRESS";
        return (
          <span className="row-actions">
            {ticket.status === "WAITING" && <Tooltip title="Gọi số"><Button type="text" icon={<SoundOutlined />} disabled={subscriptionReadOnly} aria-label={`Gọi số ${ticket.number}`} onClick={() => void act(ticket, "call")} /></Tooltip>}
            <Tooltip title="Mở phiếu khám"><Link href={`/visits?visitId=${ticket.visitId}`} aria-label={`Mở phiếu khám của số ${ticket.number}`}><Button type="text" icon={<FileTextOutlined />} /></Link></Tooltip>
            {open && (
              <Popconfirm title={`Hủy số ${ticket.number}?`} okText="Hủy số" cancelText="Đóng" okButtonProps={{ danger: true }} onConfirm={() => act(ticket, "cancel")}>
                <Tooltip title="Hủy số"><Button type="text" danger icon={<CloseCircleOutlined />} disabled={subscriptionReadOnly} aria-label={`Hủy số ${ticket.number}`} /></Tooltip>
              </Popconfirm>
            )}
          </span>
        );
      },
    },
  ];

  return (
    <div>
      <div style={{ marginBottom: 12 }}><PageHeading title="Phòng chờ hôm nay" note="Số thứ tự cấp theo ngày; bấm Gọi số khi mời bệnh nhân vào khám." /></div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <span style={{ color: "var(--muted)" }}>Đang chờ <strong style={{ color: "var(--ink)" }}>{count("WAITING")}</strong> · Đang khám <strong style={{ color: "var(--ink)" }}>{count("IN_PROGRESS")}</strong> · Xong <strong style={{ color: "var(--ink)" }}>{count("DONE")}</strong></span>
        <Button type="primary" icon={<PlusOutlined />} disabled={subscriptionReadOnly} title={subscriptionReadOnly ? READ_ONLY_HINT : undefined} onClick={() => { setPatientId(undefined); setPatientOptions([]); setFormError(""); setModalOpen(true); }}>Lấy số</Button>
      </div>
      {loadError && <Alert type="error" showIcon message={loadError} style={{ marginBottom: 12 }} />}
      <ClinicTable<Ticket> className="list-table" rowKey="id" loading={loading} columns={columns} dataSource={items} pagination={false} locale={{ emptyText: "Chưa có ai trong phòng chờ hôm nay." }} />

      <Modal
        open={modalOpen} onCancel={() => setModalOpen(false)} destroyOnHidden width={480}
        title={<ModalTitle icon={<PlusOutlined />}>Lấy số thứ tự</ModalTitle>}
        okText="Cấp số" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void takeNumber()}
      >
        {formError && <Alert type="error" showIcon message={formError} style={{ marginBottom: 12 }} />}
        <Form layout="vertical" requiredMark={false}>
          <Form.Item label={<span>Bệnh nhân <span style={{ color: "var(--danger)" }}>*</span></span>}>
            <Select
              showSearch filterOption={false} value={patientId} onChange={setPatientId} onSearch={searchPatients} suffixIcon={<SearchOutlined />}
              placeholder="Gõ tên, mã hồ sơ hoặc SĐT" notFoundContent={null}
              options={patientOptions.map((patient) => ({ value: patient.id, label: `${patient.fullName} · ${patient.patientCode}${patient.phoneRaw ? ` · ${patient.phoneRaw}` : ""}` }))}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
