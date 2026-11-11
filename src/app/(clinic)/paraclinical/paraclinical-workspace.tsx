"use client";

import { DEFAULT_PARACLINICAL_CONCLUSION } from "@/shared/paraclinical";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert, App, Button, Checkbox, Popover, Segmented, Tag, Tooltip, type TableColumnsType } from "antd";
import { AppstoreOutlined, ControlOutlined, EditOutlined, FileTextOutlined, PlayCircleOutlined, UnorderedListOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { ParaclinicalResultModal, type ResultTarget } from "@/app/components/paraclinical-result-modal";
import { usePageSearch, type SearchConfig } from "@/app/components/page-search/search-store";
import { useCan, useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { useTableColumns } from "@/app/table-preferences";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { formatClinicDateTime, formatClinicTime, formatDuration, minutesBetween, waitTone } from "@/shared/queue-timing";

type Status = "ORDERED" | "IN_PROGRESS" | "RESULTED" | "CANCELLED";
type Item = {
  orderId: string; visitId: string; visitCode: string | null; visitDate: string; visitStatus: "DRAFT" | "CONFIRMED" | "CANCELLED"; ticketNumber: number | null;
  patientCode: string; patientName: string; serviceName: string; serviceDescription: string | null; serviceDefaultConclusion: string | null;
  status: Status; orderedAt: string; startedAt: string | null; orderedByName: string | null; resultedByName: string | null; resultedAt: string | null; cancelledAt: string | null; cancelReason: string | null;
  resultDescription: string | null; resultText: string | null; clinicalNote: string | null; prepayOutstanding: number;
};

const POLL_MS = 15_000;
const CLOCK_MS = 30_000;
const TONE_COLOR = { normal: "var(--muted)", warn: "var(--warning)", danger: "var(--danger)" } as const;
const STATUS_LABEL: Record<Status, string> = { ORDERED: "Chờ thực hiện", IN_PROGRESS: "Đang thực hiện", RESULTED: "Có kết quả", CANCELLED: "Đã hủy" };
const STATUS_COLOR: Record<Status, string> = { ORDERED: "var(--warning)", IN_PROGRESS: "var(--primary)", RESULTED: "var(--accent)", CANCELLED: "var(--muted)" };
const BOARD_COLUMNS: Array<{ status: Status; title: string }> = [
  { status: "ORDERED", title: "Chờ thực hiện" }, { status: "IN_PROGRESS", title: "Đang thực hiện" }, { status: "RESULTED", title: "Có kết quả hôm nay" }, { status: "CANCELLED", title: "Đã hủy hôm nay" },
];

const COLUMN_ORDER = ["ticket", "patient", "patientCode", "visitCode", "visitDate", "service", "note", "orderedAt", "wait", "orderedBy", "status", "resultedBy", "resultedAt", "conclusion", "actions"] as const;
type ColumnKey = (typeof COLUMN_ORDER)[number];
const COLUMN_LABEL: Record<ColumnKey, string> = {
  ticket: "Số", patient: "Bệnh nhân", patientCode: "Mã hồ sơ", visitCode: "Mã phiếu khám", visitDate: "Ngày khám", service: "Dịch vụ", note: "Ghi chú chỉ định", orderedAt: "Giờ chỉ định", wait: "Đã chờ",
  orderedBy: "Bác sĩ chỉ định", status: "Trạng thái", resultedBy: "Bác sĩ chuyên khoa", resultedAt: "Cập nhật gần nhất", conclusion: "Kết luận", actions: "Thao tác",
};
const COLUMN_WIDTH: Record<ColumnKey, number> = { ticket: 90, patient: 180, patientCode: 130, visitCode: 140, visitDate: 120, service: 200, note: 200, orderedAt: 130, wait: 110, orderedBy: 150, status: 160, resultedBy: 160, resultedAt: 160, conclusion: 240, actions: 140 };
// Các cột ít dùng ẩn sẵn; bấm biểu tượng chọn cột để hiện.
const DEFAULT_HIDDEN: ColumnKey[] = ["patientCode", "note", "orderedBy", "resultedBy", "resultedAt", "conclusion"];

function StatusTag({ item }: { item: Item }) {
  if (item.status === "ORDERED" && item.prepayOutstanding > 0) return <Tag color="warning" style={{ marginInlineEnd: 0 }}>Chưa thu tiền</Tag>;
  const color = item.status === "IN_PROGRESS" ? "processing" : item.status === "RESULTED" ? "green" : "default";
  return <Tag color={color} style={{ marginInlineEnd: 0 }}>{STATUS_LABEL[item.status]}</Tag>;
}

/**
 * Màn làm việc của kỹ thuật viên: các chỉ định cận lâm sàng dạng Kanban (theo trạng thái) hoặc danh sách, cùng một bộ tìm kiếm và lọc của nút tìm kiếm chung.
 * Bắt đầu và ghi kết quả ngay tại đây; danh sách chọn được cột hiển thị và kéo đổi độ rộng cột.
 */
export function ParaclinicalWorkspace() {
  const { message } = App.useApp();
  const locked = useWriteLocked("paraclinical.perform", useSubscriptionReadOnly());
  const canOpenVisit = useCan()("visit.view");
  const [items, setItems] = useState<Item[]>([]);
  const [active, setActive] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState<"board" | "list">("board");
  const [search, setSearch] = useState<{ query: string; filters: Record<string, string[]> }>({ query: "", filters: { status: [], service: [], prepay: [] } });
  const [now, setNow] = useState<Date | null>(null);
  const [resultTarget, setResultTarget] = useState<ResultTarget | null>(null);
  const request = useRef(0);
  const prefs = useTableColumns("thclinic.paraclinical-list", COLUMN_ORDER, COLUMN_WIDTH, DEFAULT_HIDDEN);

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

  // Tìm kiếm và lọc dùng chung cho Kanban và danh sách; điều khiển bằng nút tìm kiếm cạnh chuông.
  const serviceOptions = useMemo(() => [...new Set(items.map((item) => item.serviceName))].sort((a, b) => a.localeCompare(b, "vi")).map((name) => ({ value: name, label: name })), [items]);
  const searchConfig = useMemo<SearchConfig>(() => ({
    placeholder: "Bệnh nhân, mã hồ sơ, mã phiếu khám hoặc dịch vụ",
    groups: [
      { key: "status", options: (Object.keys(STATUS_LABEL) as Status[]).map((status) => ({ value: status, label: STATUS_LABEL[status] })) },
      { key: "service", options: serviceOptions },
      { key: "prepay", options: [{ value: "unpaid", label: "Chưa thu tiền" }] },
    ],
    state: search,
    onChange: setSearch,
  }), [search, serviceOptions]);
  usePageSearch(searchConfig);

  const shown = useMemo(() => {
    const keyword = search.query.trim().toLowerCase();
    const { status, service, prepay } = search.filters;
    return items.filter((item) => {
      if (status?.length && !status.includes(item.status)) return false;
      if (service?.length && !service.includes(item.serviceName)) return false;
      if (prepay?.includes("unpaid") && item.prepayOutstanding <= 0) return false;
      if (!keyword) return true;
      return [item.patientName, item.patientCode, item.serviceName, item.visitCode ?? ""].some((value) => value.toLowerCase().includes(keyword));
    });
  }, [items, search]);

  async function start(item: Item) {
    const response = await fetchWithRefresh(`/api/clinical/visits/${item.visitId}/paraclinical-orders/${item.orderId}/start`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    if (!response.ok) message.error((await response.json().catch(() => null))?.error?.message ?? "Không thể bắt đầu.");
    void load();
  }
  function openResult(item: Item) {
    setResultTarget({
      visitId: item.visitId, orderId: item.orderId, title: `${item.serviceName} · ${item.patientName}`,
      initialDescription: item.status === "RESULTED" ? item.resultDescription ?? "" : item.resultDescription ?? item.serviceDescription ?? "",
      initialText: item.resultText ?? (item.serviceDefaultConclusion || DEFAULT_PARACLINICAL_CONCLUSION),
    });
  }

  const open = (item: Item) => item.status === "ORDERED" || item.status === "IN_PROGRESS";
  const editable = (item: Item) => item.status !== "CANCELLED" && item.visitStatus === "DRAFT";
  const blocked = (item: Item) => locked || item.prepayOutstanding > 0;
  const waitText = (item: Item): { text: string; tone: keyof typeof TONE_COLOR } => {
    if (!now || !open(item)) return { text: "", tone: "normal" };
    const minutes = minutesBetween(item.orderedAt, now);
    return { text: formatDuration(minutes), tone: waitTone(minutes) };
  };

  /** Các thao tác trên một chỉ định (dùng chung cho thẻ Kanban và dòng danh sách). */
  const actions = (item: Item): ReactNode => (
    <span className="row-actions">
      {item.status === "ORDERED" && editable(item) && <Tooltip title={locked ? READ_ONLY_HINT : item.prepayOutstanding > 0 ? "Chưa thu tiền cận lâm sàng" : "Bắt đầu thực hiện"}><Button type="text" size="small" icon={<PlayCircleOutlined />} disabled={blocked(item)} aria-label={`Bắt đầu ${item.serviceName} của ${item.patientName}`} onClick={() => void start(item)} /></Tooltip>}
      {editable(item) && <Tooltip title={locked ? READ_ONLY_HINT : item.prepayOutstanding > 0 ? "Chưa thu tiền cận lâm sàng" : item.status === "RESULTED" ? "Sửa kết quả" : "Ghi kết quả"}><Button type="text" size="small" icon={<EditOutlined />} disabled={blocked(item)} aria-label={`Ghi kết quả ${item.serviceName} của ${item.patientName}`} onClick={() => openResult(item)} /></Tooltip>}
      {canOpenVisit && <Tooltip title="Mở phiếu khám"><Link href={`/visits/${item.visitId}`} aria-label={`Mở phiếu khám của ${item.patientName}`}><Button type="text" size="small" icon={<FileTextOutlined />} /></Link></Tooltip>}
    </span>
  );

  const muted = <span style={{ color: "var(--muted)" }}>—</span>;
  const definitions: Record<ColumnKey, (item: Item) => ReactNode> = {
    ticket: (item) => item.ticketNumber === null ? muted : <strong style={{ fontSize: 18, color: "var(--primary-dark)" }}>{item.ticketNumber}</strong>,
    // Cột Mã hồ sơ đang hiện thì không lặp mã dưới tên.
    patient: (item) => prefs.hidden.includes("patientCode") ? <span><strong>{item.patientName}</strong><br /><span style={{ color: "var(--muted)", fontSize: 12 }}>{item.patientCode}</span></span> : <strong>{item.patientName}</strong>,
    patientCode: (item) => item.patientCode,
    visitCode: (item) => item.visitCode ?? muted,
    visitDate: (item) => formatDateOnlyVi(item.visitDate),
    service: (item) => <strong>{item.serviceName}</strong>,
    note: (item) => item.clinicalNote ? <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.clinicalNote}</div> : muted,
    orderedAt: (item) => formatClinicDateTime(item.orderedAt),
    wait: (item) => { const wait = waitText(item); return wait.text ? <span style={{ color: TONE_COLOR[wait.tone] }}>{wait.text}</span> : muted; },
    orderedBy: (item) => item.orderedByName ?? muted,
    status: (item) => <StatusTag item={item} />,
    resultedBy: (item) => item.status === "RESULTED" && item.resultedByName ? item.resultedByName : muted,
    resultedAt: (item) => item.status === "RESULTED" && item.resultedAt ? formatClinicDateTime(item.resultedAt) : muted,
    conclusion: (item) => item.status === "RESULTED" && item.resultText ? <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.resultText}</div> : muted,
    actions,
  };

  const toggleable = prefs.columns.filter((key) => key !== "actions");
  const columnPicker = (
    <Popover trigger="click" placement="bottomRight" content={(
      <div style={{ display: "grid", gap: 8, minWidth: 190 }}>
        {toggleable.map((key) => (
          <Checkbox key={key} checked={!prefs.hidden.includes(key)} disabled={!prefs.hidden.includes(key) && toggleable.length - prefs.hidden.length <= 1} onChange={() => prefs.toggleColumn(key)}>{COLUMN_LABEL[key]}</Checkbox>
        ))}
      </div>
    )}>
      <Tooltip title="Cột hiển thị"><button type="button" className="clinic-table-column-picker" aria-label="Chọn cột hiển thị" onClick={(event) => event.stopPropagation()}><ControlOutlined /></button></Tooltip>
    </Popover>
  );
  const columns: TableColumnsType<Item> = prefs.columns.filter((key) => key === "actions" || !prefs.hidden.includes(key)).map((key) => ({
    key, width: prefs.widths[key], align: key === "actions" ? "right" as const : undefined, render: (_value: unknown, item: Item) => definitions[key](item),
    title: <span className="clinic-table-header-label">{key === "actions" ? "" : COLUMN_LABEL[key]}{key === "actions" && columnPicker}{key !== "actions" && <span className="clinic-table-column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${COLUMN_LABEL[key]}`} onPointerDown={(event) => prefs.startResize(event, key)} onKeyDown={(event) => prefs.handleResizeKeyDown(event, key)} />}</span>,
  }));

  const counts = (status: Status) => shown.filter((item) => item.status === status).length;
  const filtered = search.query.trim() !== "" || Object.values(search.filters).some((values) => values.length > 0);

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <span style={{ color: "var(--muted)" }}>
          Chờ thực hiện <strong style={{ color: "var(--ink)" }}>{counts("ORDERED")}</strong> · Đang thực hiện <strong style={{ color: "var(--ink)" }}>{counts("IN_PROGRESS")}</strong> · Có kết quả hôm nay <strong style={{ color: "var(--ink)" }}>{counts("RESULTED")}</strong>
          {filtered && <> · <a onClick={() => setSearch({ query: "", filters: { status: [], service: [], prepay: [] } })}>Xóa bộ lọc</a></>}
        </span>
        <Segmented<"board" | "list"> value={view} onChange={setView} options={[{ value: "board", icon: <AppstoreOutlined />, label: "Bảng" }, { value: "list", icon: <UnorderedListOutlined />, label: "Danh sách" }]} />
      </div>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
      {!active && <Alert type="info" showIcon title="Chặng Cận lâm sàng chưa chạy." style={{ marginBottom: 12 }} />}

      {view === "board" ? (
        <div className="queue-board">
          {BOARD_COLUMNS.map((column) => {
            const list = shown.filter((item) => item.status === column.status);
            if (column.status === "RESULTED") list.sort((a, b) => (b.resultedAt ?? "").localeCompare(a.resultedAt ?? ""));
            return (
              <section key={column.status} className="queue-col" data-status={column.status}>
                <div className="queue-col-head"><span aria-hidden className="queue-status-ring" style={{ borderColor: STATUS_COLOR[column.status] }} /><strong>{column.title}</strong><span className="queue-col-count">{list.length}</span></div>
                <div className="queue-col-body">
                  {list.length === 0 ? <span className="queue-col-empty">{loading ? "Đang tải..." : "Không có chỉ định."}</span> : list.map((item) => {
                    const wait = waitText(item);
                    return (
                      <div key={item.orderId} className="queue-card" style={{ "--card-accent": STATUS_COLOR[item.status] } as React.CSSProperties}>
                        <div className="queue-card-top">
                          <span className="queue-avatar" aria-hidden>{item.patientName.slice(0, 1).toUpperCase()}</span>
                          <strong className="queue-card-name" title={`${item.patientName} · ${item.patientCode}`}>{item.ticketNumber !== null && <span className="queue-card-number">#{item.ticketNumber} </span>}{item.patientName}</strong>
                          {actions(item)}
                        </div>
                        <div className="queue-card-sub" title={item.serviceName} style={{ color: "var(--ink)", fontWeight: 600 }}>{item.serviceName}</div>
                        {item.clinicalNote && <div className="queue-card-sub" title={item.clinicalNote}>Ghi chú: {item.clinicalNote}</div>}
                        <div className="queue-card-sub">{[item.visitCode, formatDateOnlyVi(item.visitDate)].filter(Boolean).join(" · ")}</div>
                        <div className="queue-card-meta">
                          {wait.text && <span className="queue-card-note" style={{ color: TONE_COLOR[wait.tone] }}>Chờ {wait.text}</span>}
                          {item.status === "ORDERED" && item.prepayOutstanding > 0 && <span className="queue-chip" style={{ color: "var(--warning)", borderColor: "var(--warning)" }}>Chưa thu tiền</span>}
                          {item.status === "RESULTED" && item.resultedAt && <span className="queue-card-note">{formatClinicTime(item.resultedAt)}{item.resultedByName ? ` · ${item.resultedByName}` : ""}</span>}
                          {item.status === "CANCELLED" && item.cancelReason && <span className="queue-card-sub" title={item.cancelReason}>Hủy: {item.cancelReason}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <ClinicTable<Item> className="list-table" rowKey="orderId" loading={loading} columns={columns} dataSource={shown} pagination={false} locale={{ emptyText: filtered ? "Không có chỉ định phù hợp bộ lọc." : "Không có chỉ định nào." }} />
      )}
      <ParaclinicalResultModal target={resultTarget} onClose={() => setResultTarget(null)} onSaved={() => { setResultTarget(null); message.success("Đã lưu kết quả."); void load(); }} />
    </div>
  );
}
