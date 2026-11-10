"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Input, Tooltip, type TableColumnsType } from "antd";
import { DollarOutlined, PrinterOutlined, SearchOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { CollectPaymentModal, money, type PayTarget } from "@/app/components/payment-dialogs";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { formatClinicTime } from "@/shared/queue-timing";
import { formatDateOnlyVi } from "@/shared/clinic-date";

type Debt = { visitId: string; visitCode: string | null; visitDate: string; patientCode: string; patientName: string; phone: string | null; due: number; paid: number; outstanding: number; lastPaidAt: string };
type DebtList = { items: Debt[]; total: number; totalOutstanding: number; page: number; pageSize: number };
const PAGE_SIZE = 20;

export function DebtsWorkspace() {
  const locked = useWriteLocked("payment.collect", useSubscriptionReadOnly());
  const [data, setData] = useState<DebtList | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [target, setTarget] = useState<PayTarget | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const id = ++request.current;
    const response = await apiFetch<DebtList>(`/api/clinical/debts?page=${page}&pageSize=${PAGE_SIZE}&search=${encodeURIComponent(query)}`);
    if (id !== request.current) return;
    if (response.ok) { setData(response.data); setError(""); } else setError(apiErrorMessage(response, "Không thể tải công nợ."));
    setLoading(false);
  }, [page, query]);

  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  // Gõ tìm kiếm có độ trễ ngắn để không gọi API từng phím.
  useEffect(() => { const timer = window.setTimeout(() => { setPage(1); setQuery(search.trim()); }, 300); return () => window.clearTimeout(timer); }, [search]);

  const columns: TableColumnsType<Debt> = [
    { title: "Bệnh nhân", key: "patient", render: (_value, row) => <span><strong>{row.patientName}</strong><br /><span style={{ color: "var(--muted)", fontSize: 12 }}>{row.patientCode}{row.phone ? ` · ${row.phone}` : ""}</span></span> },
    { title: "Phiếu khám", key: "visit", width: 170, render: (_value, row) => <span>{row.visitCode ?? "—"}<br /><span style={{ color: "var(--muted)", fontSize: 12 }}>{formatDateOnlyVi(row.visitDate)}</span></span> },
    { title: "Phải thu", dataIndex: "due", width: 130, align: "right", render: (value: number) => money(value) },
    { title: "Đã thu", dataIndex: "paid", width: 130, align: "right", render: (value: number) => money(value) },
    { title: "Còn nợ", dataIndex: "outstanding", width: 140, align: "right", render: (value: number) => <strong style={{ color: "var(--danger)" }}>{money(value)}</strong> },
    { title: "Thu gần nhất", dataIndex: "lastPaidAt", width: 140, render: (value: string) => formatClinicTime(value) + " " + formatDateOnlyVi(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value))) },
    {
      title: "", key: "actions", width: 110, align: "right",
      render: (_value, row) => (
        <span className="row-actions">
          <Tooltip title={locked ? READ_ONLY_HINT : "Thu nợ"}><Button type="text" icon={<DollarOutlined />} disabled={locked} aria-label={`Thu nợ ${row.patientName}`} onClick={() => setTarget({ visitId: row.visitId, label: row.patientName, patientCode: row.patientCode, due: row.due, paid: row.paid, paymentCount: 1 })} /></Tooltip>
          <Tooltip title="In phiếu thu gần nhất"><a href={`/visits/${row.visitId}/receipt`} target="_blank" rel="noopener noreferrer" aria-label={`In phiếu thu của ${row.patientName}`}><Button type="text" icon={<PrinterOutlined />} /></a></Tooltip>
        </span>
      ),
    },
  ];

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <span style={{ color: "var(--muted)" }}>Tổng còn nợ <strong style={{ color: "var(--danger)" }}>{money(data?.totalOutstanding ?? 0)}</strong> · {data?.total ?? 0} lượt khám</span>
        <Input allowClear prefix={<SearchOutlined />} placeholder="Tên, mã hồ sơ hoặc mã phiếu khám" value={search} onChange={(event) => setSearch(event.target.value)} style={{ width: 300, maxWidth: "100%" }} />
      </div>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
      <ClinicTable<Debt>
        className="list-table" rowKey="visitId" loading={loading} columns={columns} dataSource={data?.items ?? []} locale={{ emptyText: "Không có công nợ." }}
        pagination={{ current: page, pageSize: PAGE_SIZE, total: data?.total ?? 0, onChange: setPage }}
      />
      <CollectPaymentModal target={target} onClose={() => setTarget(null)} onDone={() => { setTarget(null); void load(); }} />
    </div>
  );
}
