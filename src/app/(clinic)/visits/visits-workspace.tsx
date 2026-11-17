"use client";


import { VisitStatusTags } from "./visit-status";
import { useVisitLifecycle } from "./visit-lifecycle";
import { useCan } from "@/app/components/permissions";
import { READ_ONLY_HINT } from "@/app/components/subscription-read-only";
import { PageHeading } from "@/app/components/page-heading";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import { Alert, Button, Tooltip, Space, Typography, Flex } from "antd";
import { ClinicTable } from "@/app/components/clinic-table";


import { usePageSearch, type SearchConfig } from "@/app/components/page-search/search-store";
import { type BodySiteValue } from "@/shared/body-regions";
import { CheckCircleOutlined, UndoOutlined, EditOutlined, PlusOutlined } from "@ant-design/icons";



const { Text } = Typography;

type VisitStatus = "DRAFT" | "CONFIRMED" | "CANCELLED";
type ClinicalFields = { reasonForVisit: string; symptoms: string; examFindings: string; diagnosis: string; conclusion: string; recommendation: string; serviceFee: number; revisitDate: string | null };
type Visit = { id: string; visitCode: string | null; patientId: string; visitDate: string; status: VisitStatus; patient: PatientOption; prescription: { id: string; status: "DRAFT" | "PENDING_DISPENSE" | "CONFIRMED" | "CANCELLED"; totalAmount: number } } & ClinicalFields & { totalAmount: number; bodySites?: BodySiteValue[]; cancelReason?: string | null; cancelledAt?: string | null; reopenReason?: string | null; reopenedAt?: string | null; paraclinicalAmount?: number; paraclinicalOpenOrders?: number; paraclinicalResultedOrders?: number; cashierEnabled?: boolean; due?: number; paid?: number; outstanding?: number; payments?: Array<{ id: string; amount: number; method: "CASH" | "TRANSFER" | "CARD" | null }> };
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
  const [completingRowId, setCompletingRowId] = useState<string | null>(null);
  

  
  const listRequestRef = useRef(0);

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




  /** Tạo và sửa phiếu khám nay làm trên trang phiếu khám (cùng bố cục với trang xem). */
  function openCreate() { router.push("/visits/new"); }
  function openEdit(item: Visit) { router.push(`/visits/${item.id}?edit=1`); }

  function openDetail(item: Visit) { router.push(`/visits/${item.id}`); }

  const lifecycle = useVisitLifecycle({ onDone: async (kind, visitId) => {
    if (kind === "reopen") { router.push(`/visits/${visitId}?edit=1`); return; } // phiếu về nháp: vào thẳng chế độ sửa
    await load(1, submittedSearch);
  } });
  const toLifecycle = (record: Visit) => ({ id: record.id, visitCode: record.visitCode, patientName: record.patient.fullName });

  /** Từ danh sách: hoàn thành phiếu nháp đã lưu, không cần mở form sửa. */
  async function completeFromList(record: Visit) {
    if (completingRowId || lifecycle.busy) return;
    setCompletingRowId(record.id); setError("");
    try {
      await lifecycle.openCompleteDialog(record.id, [record.visitCode, record.patient.fullName].filter(Boolean).join(" · "), setError);
    } finally { setCompletingRowId(null); }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {error && <Alert type="error" title={error} showIcon closable onClose={() => setError("")} style={{ marginBottom: 0 }} />}
      
      <div>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <PageHeading title="Danh sách lượt khám" note="Dùng biểu tượng tìm kiếm cạnh chuông để tìm theo mã hồ sơ, tên hoặc SĐT; lọc theo trạng thái, thời gian và tái khám." />
          <Space>
            <button type="button" className="gcal-pill gcal-pill-primary gcal-create" onClick={openCreate} disabled={!can("visit.write")} title={can("visit.write") ? undefined : READ_ONLY_HINT}><PlusOutlined /> Lượt khám mới</button>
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
            { title: "Thao tác", width: 100, align: "center", render: (_, r) => {
              // Mỗi nút theo đúng quyền của thao tác; không có quyền nào thì không hiện gì (server vẫn là nơi chặn thật).
              if (r.status === "DRAFT") {
                const canEdit = can("visit.write");
                const canComplete = can("visit.complete");
                if (!canEdit && !canComplete) return null;
                return (
                  <Space size={4}>
                    {canEdit && <Tooltip title="Sửa phiếu nháp"><Button type="text" icon={<EditOutlined />} aria-label={`Sửa phiếu ${r.visitCode ?? ""}`} onClick={(e) => { e.stopPropagation(); openEdit(r); }} /></Tooltip>}
                    {canComplete && <Tooltip title="Hoàn thành phiếu"><Button type="text" icon={<CheckCircleOutlined style={{ color: "var(--accent)" }} />} loading={completingRowId === r.id} aria-label={`Hoàn thành phiếu ${r.visitCode ?? ""}`} onClick={(e) => { e.stopPropagation(); void completeFromList(r); }} /></Tooltip>}
                  </Space>
                );
              }
              if (r.status === "CONFIRMED") return can("visit.reopen")
                ? <Tooltip title="Mở lại để chỉnh sửa (hoàn kho)"><Button type="text" icon={<UndoOutlined />} aria-label={`Mở lại phiếu ${r.visitCode ?? ""}`} onClick={(e) => { e.stopPropagation(); void lifecycle.openReopenDialog(toLifecycle(r)); }} /></Tooltip>
                : null;
              return <Text type="secondary" style={{ fontSize: 12 }}>Đã hủy</Text>;
            } },
          ]}
          scroll={{ x: 1070 }}
        />
      </div>

      {lifecycle.dialogs}
    </div>
  );
}

