"use client";

import { DEFAULT_PARACLINICAL_CONCLUSION } from "@/shared/paraclinical";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, App, Button, Input, Tag, Tooltip, type TableColumnsType } from "antd";
import { EditOutlined, FileTextOutlined, PlayCircleOutlined, SearchOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { ParaclinicalResultModal, type ResultTarget } from "@/app/components/paraclinical-result-modal";
import { useCan, useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { formatDuration, minutesBetween, waitTone } from "@/shared/queue-timing";

type Item = { orderId: string; visitId: string; visitCode: string | null; ticketNumber: number | null; patientCode: string; patientName: string; serviceName: string; serviceDescription: string | null; serviceDefaultConclusion: string | null; resultDescription: string | null; status: "ORDERED" | "IN_PROGRESS"; orderedAt: string; startedAt: string | null; resultText: string | null; clinicalNote: string | null; prepayOutstanding: number };
const POLL_MS = 15_000;
const CLOCK_MS = 30_000;
const TONE_COLOR = { normal: "var(--muted)", warn: "var(--warning)", danger: "var(--danger)" } as const;

/** Màn làm việc của kỹ thuật viên: các chỉ định đang chờ hoặc đang thực hiện, cũ trước. Bắt đầu và ghi kết quả ngay tại đây. */
export function ParaclinicalWorkspace() {
  const { message } = App.useApp();
  const locked = useWriteLocked("paraclinical.perform", useSubscriptionReadOnly());
  const canOpenVisit = useCan()("visit.view");
  const [items, setItems] = useState<Item[]>([]);
  const [active, setActive] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [now, setNow] = useState<Date | null>(null);
  const [resultTarget, setResultTarget] = useState<ResultTarget | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const id = ++request.current;
    try {
      const response = await fetchWithRefresh("/api/clinical/paraclinical/queue", { cache: "no-store" });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error?.message ?? "Không thể tải danh sách chỉ định.");
      const body = await response.json() as { active: boolean; items: Item[] };
      if (id !== request.current) return;
      setItems(body.items); setActive(body.active); setError("");
    } catch (caught) { if (id === request.current) setError(caught instanceof Error ? caught.message : "Không thể tải danh sách chỉ định."); }
    finally { if (id === request.current) setLoading(false); }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);
  useEffect(() => {
    const first = window.setTimeout(() => setNow(new Date()), 0);
    const timer = window.setInterval(() => setNow(new Date()), CLOCK_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, []);

  async function start(item: Item) {
    const response = await fetchWithRefresh(`/api/clinical/visits/${item.visitId}/paraclinical-orders/${item.orderId}/start`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (!response.ok) message.error((await response.json().catch(() => null))?.error?.message ?? "Không thể bắt đầu.");
    void load();
  }

  const keyword = search.trim().toLowerCase();
  const shown = keyword ? items.filter((item) => [item.patientName, item.patientCode, item.serviceName, item.visitCode ?? ""].some((value) => value.toLowerCase().includes(keyword))) : items;

  const columns: TableColumnsType<Item> = [
    { title: "Số", dataIndex: "ticketNumber", width: 70, render: (value: number | null) => value === null ? "—" : <strong style={{ fontSize: 18, color: "var(--primary-dark)" }}>{value}</strong> },
    { title: "Bệnh nhân", key: "patient", render: (_value, item) => <span><strong>{item.patientName}</strong><br /><span style={{ color: "var(--muted)", fontSize: 12 }}>{item.patientCode}</span></span> },
    { title: "Dịch vụ", key: "service", render: (_value, item) => <span><strong>{item.serviceName}</strong>{item.clinicalNote && <><br /><span style={{ color: "var(--muted)", fontSize: 12 }}>Ghi chú: {item.clinicalNote}</span></>}</span> },
    {
      title: "Đã chờ", key: "wait", width: 130,
      render: (_value, item) => { if (!now) return ""; const minutes = minutesBetween(item.orderedAt, now); return <span style={{ color: TONE_COLOR[waitTone(minutes)] }}>{formatDuration(minutes)}</span>; },
    },
    { title: "Trạng thái", key: "status", width: 160, render: (_value, item) => item.prepayOutstanding > 0 ? <Tag color="warning" style={{ marginInlineEnd: 0 }}>Chưa thu tiền</Tag> : item.status === "IN_PROGRESS" ? <Tag color="processing" style={{ marginInlineEnd: 0 }}>Đang thực hiện</Tag> : <Tag style={{ marginInlineEnd: 0 }}>Chờ thực hiện</Tag> },
    {
      title: "", key: "actions", width: 140, align: "right",
      render: (_value, item) => (
        <span className="row-actions">
          {item.status === "ORDERED" && <Tooltip title={locked ? READ_ONLY_HINT : item.prepayOutstanding > 0 ? "Chưa thu tiền cận lâm sàng" : "Bắt đầu thực hiện"}><Button type="text" icon={<PlayCircleOutlined />} disabled={locked || item.prepayOutstanding > 0} aria-label={`Bắt đầu ${item.serviceName} của ${item.patientName}`} onClick={() => void start(item)} /></Tooltip>}
          <Tooltip title={locked ? READ_ONLY_HINT : item.prepayOutstanding > 0 ? "Chưa thu tiền cận lâm sàng" : "Ghi kết quả"}><Button type="text" icon={<EditOutlined />} disabled={locked || item.prepayOutstanding > 0} aria-label={`Ghi kết quả ${item.serviceName} của ${item.patientName}`} onClick={() => setResultTarget({ visitId: item.visitId, orderId: item.orderId, title: `${item.serviceName} · ${item.patientName}`, initialDescription: item.resultDescription ?? item.serviceDescription ?? "", initialText: item.resultText ?? (item.serviceDefaultConclusion || DEFAULT_PARACLINICAL_CONCLUSION) })} /></Tooltip>
          {canOpenVisit && <Tooltip title="Mở phiếu khám"><Link href={`/visits/${item.visitId}`} aria-label={`Mở phiếu khám của ${item.patientName}`}><Button type="text" icon={<FileTextOutlined />} /></Link></Tooltip>}
        </span>
      ),
    },
  ];

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <span style={{ color: "var(--muted)" }}>Chờ thực hiện <strong style={{ color: "var(--ink)" }}>{items.filter((item) => item.status === "ORDERED").length}</strong> · Đang thực hiện <strong style={{ color: "var(--ink)" }}>{items.filter((item) => item.status === "IN_PROGRESS").length}</strong></span>
        <Input allowClear prefix={<SearchOutlined />} placeholder="Bệnh nhân, mã hồ sơ hoặc dịch vụ" value={search} onChange={(event) => setSearch(event.target.value)} style={{ width: 300, maxWidth: "100%" }} />
      </div>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
      {!active && <Alert type="info" showIcon title="Chặng Cận lâm sàng chưa chạy." style={{ marginBottom: 12 }} />}
      <ClinicTable<Item> className="list-table" rowKey="orderId" loading={loading} columns={columns} dataSource={shown} pagination={false} locale={{ emptyText: "Không có chỉ định nào đang chờ." }} />
      <ParaclinicalResultModal target={resultTarget} onClose={() => setResultTarget(null)} onSaved={() => { setResultTarget(null); message.success("Đã lưu kết quả."); void load(); }} />
    </div>
  );
}
