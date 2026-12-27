"use client";

/** crypto.randomUUID() chỉ khả dụng trong Secure Context (HTTPS/localhost).
 * Fallback dùng crypto.getRandomValues() — có support rộng hơn. */
function generateUUID(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

import { HEALTH_ID_PATTERN, isValidInsuranceNumber, NATIONAL_ID_PATTERN, normalizeInsuranceNumber } from "@/shared/patient-identifiers";
import { Note } from "@/app/components/note";
import { useCan } from "@/app/components/permissions";
import { READ_ONLY_HINT } from "@/app/components/subscription-read-only";
import { PageHeading } from "@/app/components/page-heading";
import { clinicToday as clinicTodayIso, formatDateOnlyVi } from "@/shared/clinic-date";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { patientHistoryPath, visitLinkFrom } from "@/shared/visit-back";
import {
  Button, Checkbox, Popover, DatePicker, Form, Input, Modal, Select, Space, Tag, Tooltip, Typography, Flex,
  type TableColumnsType,
} from "antd";
import { EditOutlined, PlusOutlined, ControlOutlined, WarningOutlined, FileTextOutlined, UploadOutlined } from "@ant-design/icons";
import { RecordImportDialog } from "@/app/components/import-dialog";
import dayjs, { type Dayjs } from "dayjs";
import { apiErrorMessage, apiFetch, isUnauthorized } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { SectionAnchor, SectionScroll, SectionTabs, useSectionNav } from "@/app/components/std-form-nav";
import { PatientSuggestions } from "./patient-suggestions";
import { useHydrated } from "@/app/components/use-hydrated";
import { STD_FORM_PROPS } from "@/app/components/std-form";
import { ModalTitle } from "@/app/components/modal-title";
import { usePageSearch, type SearchConfig } from "@/app/components/page-search/search-store";
import { useTableColumns } from "@/app/table-preferences";
import { defaultPatientColumns, type PatientColumnKey } from "./patient-table-columns";

const { Text, Link: AntLink } = Typography;

type Patient = {
  id: string; patientCode: string; fullName: string;
  gender: "Nam" | "Nữ" | "Khác" | "Chưa xác định";
  birthDate: string | null; birthYear: number | null;
  phoneRaw: string | null; address: string | null; notes: string | null;
  provinceId: string | null; wardId: string | null;
  province: { id: string; name: string } | null; ward: { id: string; name: string } | null;
  nationalId: string | null; healthId: string | null; insuranceNumber: string | null; guardianName: string | null; guardianPhone: string | null; guardianAddress: string | null;
  active: boolean; inactiveReason?: string | null; inactivatedAt?: string | null; createdAt: string; updatedAt: string;
};
type Candidate = Pick<Patient, "id" | "patientCode" | "fullName" | "gender" | "birthDate" | "birthYear" | "phoneRaw">;
type VisitSummary = { id: string; visitCode: string | null; status: "DRAFT" | "CONFIRMED" | "CANCELLED"; visitDate: string; diagnosis: string; diagnoses: Array<{ icdCode: string; icdName: string }>; conclusion: string };
type FormValues = {
  fullName: string; gender: Patient["gender"];
  birthDate?: Dayjs | null; birthYear?: string | null;
  phoneRaw?: string | null; address?: string | null; provinceId?: string | null; wardId?: string | null; notes?: string | null;
  nationalId?: string | null; healthId?: string | null; insuranceNumber?: string | null; guardianName?: string | null; guardianPhone?: string | null; guardianAddress?: string | null;
};

function formatBirth(patient: Pick<Patient, "birthDate" | "birthYear">) {
  if (patient.birthDate) return patient.birthDate.slice(0, 4);
  if (patient.birthYear) return String(patient.birthYear);
  return "—";
}


function buildPayload(values: FormValues, confirmDuplicate: boolean) {
  return {
    fullName: values.fullName,
    gender: values.gender,
    birthDate: values.birthDate ? values.birthDate.format("YYYY-MM-DD") : null,
    birthYear: values.birthYear ? Number(values.birthYear) : null,
    phoneRaw: values.phoneRaw || null,
    address: values.address || null,
    provinceId: values.provinceId || null,
    wardId: values.wardId || null,
    notes: values.notes || null,
    nationalId: values.nationalId || null,
    healthId: values.healthId || null,
    insuranceNumber: values.insuranceNumber || null,
    guardianName: values.guardianName || null,
    guardianPhone: values.guardianPhone || null,
    guardianAddress: values.guardianAddress || null,
    ...(confirmDuplicate ? { confirmDuplicate: true } : {}),
  };
}

function patientToFormValues(patient: Patient): FormValues {
  return {
    fullName: patient.fullName,
    gender: patient.gender,
    birthDate: patient.birthDate ? dayjs(patient.birthDate.slice(0, 10)) : null,
    birthYear: patient.birthYear ? String(patient.birthYear) : null,
    phoneRaw: patient.phoneRaw ?? "",
    address: patient.address ?? "",
    provinceId: patient.provinceId ?? null,
    wardId: patient.wardId ?? null,
    notes: patient.notes ?? "",
    nationalId: patient.nationalId ?? "",
    healthId: patient.healthId ?? "",
    insuranceNumber: patient.insuranceNumber ?? "",
    guardianName: patient.guardianName ?? "",
    guardianPhone: patient.guardianPhone ?? "",
    guardianAddress: patient.guardianAddress ?? "",
  };
}

export function PatientsWorkspace({
  initialItems, initialTotal, initialTotalPages, initialSelectedPatient, initialHistoryPatient = null,
}: {
  initialItems: Patient[]; initialTotal: number; initialTotalPages: number; initialSelectedPatient?: Patient | null; initialHistoryPatient?: Patient | null;
}) {
  const nav = useSectionNav(["info", "ids", "guardian"]);
  const can = useCan();
  const [importOpen, setImportOpen] = useState(false);
  const router = useRouter();
  const [form] = Form.useForm<FormValues>();
  const hydrated = useHydrated();
  const [items, setItems] = useState(initialItems);
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [filters, setFilters] = useState<Record<string, string[]>>({ gender: [], phone: [], state: [] });
  const [sort, setSort] = useState<{ key: PatientColumnKey; dir: "asc" | "desc" } | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(initialTotal);
  const [totalPages, setTotalPages] = useState(initialTotalPages);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(Boolean(initialSelectedPatient));
  const [editing, setEditing] = useState<Patient | null>(initialSelectedPatient ?? null);
  const [error, setError] = useState("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [provinces, setProvinces] = useState<{ id: string; name: string }[]>([]);
  const [loadedWards, setLoadedWards] = useState<{ id: string; name: string }[]>([]);
  const [historyPatient, setHistoryPatient] = useState<Patient | null>(null);
  const [historyItems, setHistoryItems] = useState<VisitSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [deactivateReason, setDeactivateReason] = useState("");
  const [statusError, setStatusError] = useState("");
  const [statusSaving, setStatusSaving] = useState(false);
  const requestRef = useRef(0);
  const PAGE_SIZE = 10;
  const patientColumns = useTableColumns("thclinic.patients", defaultPatientColumns, { patientCode: 160, fullName: 240, phoneRaw: 160, gender: 130, birth: 160, actions: 140 });

  useEffect(() => {
    void apiFetch<{ items?: { id: string; name: string }[] }>("/api/addresses/provinces").then((result) => {
      if (result.ok) setProvinces(result.data.items ?? []);
    });
  }, []);

  const selectedProvinceId = Form.useWatch("provinceId", form);
  // Gợi ý hồ sơ gần giống khi tạo mới: theo dõi các ô dùng để nhận diện bệnh nhân.
  const watchedName = Form.useWatch("fullName", form) as string | undefined;
  const watchedBirth = Form.useWatch("birthDate", form) as Dayjs | null | undefined;
  const watchedPhone = Form.useWatch("phoneRaw", form) as string | null | undefined;
  const watchedNationalId = Form.useWatch("nationalId", form) as string | null | undefined;
  const watchedHealthId = Form.useWatch("healthId", form) as string | null | undefined;
  const watchedInsurance = Form.useWatch("insuranceNumber", form) as string | null | undefined;
  const [suggestDismissed, setSuggestDismissed] = useState(false);
  // Chưa chọn tỉnh thì không có xã/phường nào để chọn (suy ra, không setState trong effect).
  const wards = selectedProvinceId ? loadedWards : [];
  useEffect(() => {
    if (!selectedProvinceId) return;
    void apiFetch<{ items?: { id: string; name: string }[] }>(`/api/addresses/provinces/${selectedProvinceId}/wards`).then((result) => {
      if (result.ok) setLoadedWards(result.data.items ?? []);
    });
  }, [selectedProvinceId]);

  const load = useCallback(async (targetPage = page, targetSearch = submittedSearch, targetFilters = filters, targetSort = sort) => {
    const requestId = ++requestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(targetPage), pageSize: String(PAGE_SIZE) });
      if (targetSearch.trim()) params.set("search", targetSearch.trim());
      if (targetSort) { params.set("sort", targetSort.key); params.set("dir", targetSort.dir); }
      for (const key of ["gender", "phone", "state"]) if (targetFilters[key]?.length) params.set(key, targetFilters[key].join(","));
      const result = await apiFetch<{ items?: Patient[]; page?: number; total?: number; totalPages?: number }>(
        `/api/clinical/patients?${params}`
      );
      if (requestId !== requestRef.current) return;
      if (isUnauthorized(result)) { router.push("/login"); return; }
      if (!result.ok) setError(apiErrorMessage(result, "Không thể tải hồ sơ bệnh nhân."));
      else {
        const resolvedPages = Math.max(1, result.data.totalPages ?? 1);
        setItems(result.data.items ?? []);
        setPage(Math.min(result.data.page ?? targetPage, resolvedPages));
        setTotal(result.data.total ?? 0);
        setTotalPages(resolvedPages);
        setError("");
      }
    } finally { if (requestId === requestRef.current) setLoading(false); }
  }, [filters, page, router, sort, submittedSearch]);

  // Suppress unused warning - totalPages used in pagination
  void totalPages;

  // Thanh tìm kiếm chung (icon cạnh chuông) điều khiển danh sách này; đổi từ khóa hoặc bộ lọc thì về trang 1.
  const searchConfig = useMemo<SearchConfig>(() => ({
    placeholder: "Mã hồ sơ, tên hoặc SĐT",
    groups: [
      { key: "gender", options: [{ value: "Nam", label: "Nam" }, { value: "Nữ", label: "Nữ" }, { value: "Khác", label: "Khác" }] },
      { key: "phone", options: [{ value: "has", label: "Có SĐT" }, { value: "none", label: "Chưa có SĐT" }] },
      // D65: mặc định chỉ hồ sơ đang dùng; chọn "Đã ngừng" để tìm hồ sơ cần dùng lại.
      { key: "state", options: [{ value: "active", label: "Đang dùng" }, { value: "inactive", label: "Đã ngừng" }] },
    ],
    state: { query: submittedSearch, filters },
    onChange: (next) => { setSubmittedSearch(next.query); setFilters(next.filters); void load(1, next.query, next.filters); },
  }), [filters, load, submittedSearch]);
  usePageSearch(searchConfig);

  async function pickExistingPatient(id: string) {
    const response = await apiFetch<{ item: Patient }>(`/api/clinical/patients/${encodeURIComponent(id)}`);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể mở hồ sơ bệnh nhân.")); return; }
    openEdit(response.data.item);
  }

  function openCreate() {
    setSuggestDismissed(false);
    nav.setActive("info");
    setEditing(null);
    form.resetFields();
    setError(""); setCandidates([]); setConfirmDuplicate(false);
    setIdempotencyKey(generateUUID());
    setModalOpen(true);
  }

  function openEdit(patient: Patient) {
    nav.setActive("info");
    setEditing(patient);
    form.setFieldsValue(patientToFormValues(patient));
    setError(""); setCandidates([]); setConfirmDuplicate(false);
    setIdempotencyKey("");
    setModalOpen(true);
  }

  /** D65: ngừng hồ sơ (bắt buộc lý do) hoặc dùng lại. Lịch sử khám giữ nguyên. */
  async function changeStatus(active: boolean) {
    if (!editing) return;
    setStatusSaving(true); setStatusError("");
    try {
      const result = await apiFetch<{ item: Patient }>(`/api/clinical/patients/${editing.id}/status`, { body: active ? { active: true } : { active: false, reason: deactivateReason.trim() } });
      if (!result.ok) { setStatusError(apiErrorMessage(result, "Không thể đổi trạng thái hồ sơ.")); return; }
      setDeactivateOpen(false); setDeactivateReason(""); setModalOpen(false);
      await load(page, submittedSearch, filters);
    } finally { setStatusSaving(false); }
  }

  function closeModal() {
    if (saving) return;
    setModalOpen(false);
    setError(""); setCandidates([]); setConfirmDuplicate(false);
  }

  // Mở sẵn popup lịch sử khi quay lại từ một phiếu khám đã mở trong popup (/patients?history=<id>).
  useEffect(() => {
    if (!initialHistoryPatient) return;
    const timer = window.setTimeout(() => void openHistory(initialHistoryPatient), 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialHistoryPatient]);

  async function openHistory(patient: Patient) {
    // Ghi popup đang mở vào địa chỉ trang (không tải lại trang) để mở phiếu khám rồi bấm quay lại thì về đúng popup này.
    window.history.replaceState(window.history.state, "", patientHistoryPath(patient.id));
    setHistoryPatient(patient);
    setHistoryItems([]);
    setHistoryError("");
    setHistoryLoading(true);
    try {
      const result = await apiFetch<{ items?: VisitSummary[] }>(`/api/clinical/visits?patientId=${encodeURIComponent(patient.id)}&pageSize=50`);
      if (!result.ok) { if (isUnauthorized(result)) router.push("/login"); setHistoryError(apiErrorMessage(result, "Không thể tải lịch sử khám.")); return; }
      setHistoryItems(result.data.items ?? []);
    } finally {
      setHistoryLoading(false);
    }
  }

  function closeHistory() {
    if (window.location.search.includes("history=")) window.history.replaceState(window.history.state, "", "/patients");
    setHistoryPatient(null);
    setHistoryItems([]);
    setHistoryError("");
  }

  async function onFinish(values: FormValues) {
    setSaving(true); setError("");
    try {
      const result = await apiFetch(
        editing ? `/api/clinical/patients/${editing.id}` : "/api/clinical/patients",
        { method: editing ? "PATCH" : "POST", body: buildPayload(values, confirmDuplicate), idempotencyKey: idempotencyKey || undefined }
      );
      if (!result.ok) {
        const err = result.networkError ? undefined : result.data.error;
        const cands = (err?.candidates ?? []) as Candidate[];
        if (err?.code === "DUPLICATE_CANDIDATES" || (err?.code === "CONFLICT" && cands.length)) {
          setCandidates(cands); setConfirmDuplicate(false);
          setError(err.message ?? "Thông tin hồ sơ có xung đột.");
        } else if (err?.code === "VALIDATION_ERROR") {
          setError(err.message ?? "Dữ liệu chưa hợp lệ.");
        } else {
          setError(apiErrorMessage(result, "Không thể lưu hồ sơ bệnh nhân."));
        }
      } else {
        setModalOpen(false); setCandidates([]); setConfirmDuplicate(false);
        await load(page, submittedSearch, filters);
      }
    } finally { setSaving(false); }
  }

  const columnDefinitions: Record<PatientColumnKey, TableColumnsType<Patient>[number]> = {
    patientCode: {
      title: "Mã hồ sơ", dataIndex: "patientCode", key: "patientCode", width: 160,
      render: (code: string) => (
        <Text style={{ fontFamily: '"Fira Code", monospace', fontWeight: 600, color: "var(--primary-dark)" }}>{code}</Text>
      ),
    },
    fullName: {
      title: "Họ tên", dataIndex: "fullName", key: "fullName", width: 240,
      render: (name: string, record: Patient) => record.active ? <Text strong>{name}</Text> : <span className="cell-stack"><span><Text strong type="secondary">{name}</Text> <Tag>Đã ngừng</Tag></span>{record.inactiveReason && <Text type="secondary" style={{ fontSize: 12 }}>{record.inactiveReason}</Text>}</span>,
    },
    phoneRaw: { title: "Điện thoại", dataIndex: "phoneRaw", key: "phoneRaw", width: 160, render: (v: string | null) => v ?? "—" },
    gender: { title: "Giới tính", dataIndex: "gender", key: "gender", width: 130 },
    birth: {
      title: "Ngày sinh", key: "birth", width: 160,
      render: (_: unknown, record: Patient) => formatBirth(record),
    },
    actions: {
      title: "Thao tác", key: "actions", width: 140, fixed: "right" as const,
      render: (_: unknown, record: Patient) => (
        <Space size={4}>
          <Tooltip title="Chỉnh sửa">
            <Button
              type="text" icon={<EditOutlined />} size="small"
              aria-label={`Sửa hồ sơ ${record.fullName}`}
              onClick={(e) => { e.stopPropagation(); openEdit(record); }}
            />
          </Tooltip>
          <Tooltip title="Xem lịch sử">
            <Button
              type="text" icon={<FileTextOutlined />} size="small"
              aria-label={`Xem lịch sử khám của ${record.fullName}`}
              onClick={(e) => { e.stopPropagation(); void openHistory(record); }}
            />
          </Tooltip>
        </Space>
      ),
    },
  };
  const columnLabels: Record<PatientColumnKey, string> = { patientCode: "Mã hồ sơ", fullName: "Họ tên", phoneRaw: "Điện thoại", gender: "Giới tính", birth: "Ngày sinh", actions: "Thao tác" };
  const toggleableColumns = patientColumns.columns.filter((key) => key !== "actions");
  const columnPicker = (
    <Popover
      trigger="click" placement="bottomRight"
      content={(
        <div style={{ display: "grid", gap: 8, minWidth: 160 }}>
          {toggleableColumns.map((key) => (
            <Checkbox key={key} checked={!patientColumns.hidden.includes(key)} disabled={!patientColumns.hidden.includes(key) && toggleableColumns.length - patientColumns.hidden.length <= 1} onChange={() => patientColumns.toggleColumn(key)}>{columnLabels[key]}</Checkbox>
          ))}
        </div>
      )}
    >
      <Tooltip title="Cột hiển thị">
        <button type="button" className="clinic-table-column-picker" aria-label="Chọn cột hiển thị" onClick={(event) => event.stopPropagation()}><ControlOutlined /></button>
      </Tooltip>
    </Popover>
  );
  const columns: TableColumnsType<Patient> = patientColumns.columns.filter((key) => key === "actions" || !patientColumns.hidden.includes(key)).map((key) => {
    const definition = columnDefinitions[key];
    const label = typeof definition.title === "string" ? definition.title : String(key);
    return {
      ...definition,
      ...(key !== "actions" ? { sorter: true, sortOrder: sort?.key === key ? (sort.dir === "asc" ? "ascend" as const : "descend" as const) : null, showSorterTooltip: false } : {}),
      title: <span className="clinic-table-header-label">{label}{key === "actions" && columnPicker}<span className="clinic-table-column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${String(key)}`} onPointerDown={(event) => patientColumns.startResize(event, key)} onKeyDown={(event) => patientColumns.handleResizeKeyDown(event, key)} /></span>,
      width: patientColumns.widths[key],
      onHeaderCell: () => ({ draggable: true, onDragStart: (event: DragEvent<HTMLTableCellElement>) => patientColumns.startDrag(event, key), onDragOver: (event: DragEvent<HTMLTableCellElement>) => event.preventDefault(), onDrop: () => patientColumns.moveColumn(key), onDragEnd: patientColumns.endDrag }),
    };
  });

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {error && !modalOpen && (
        <Note tone="danger">{error}</Note>
      )}


      <RecordImportDialog kind="patients" title="Bệnh nhân" open={importOpen} onClose={() => setImportOpen(false)} onImported={() => void load(1)} />

      {/* Table card */}
      <div>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <PageHeading title="Danh sách hồ sơ" note="Dùng biểu tượng tìm kiếm cạnh chuông để tìm theo mã hồ sơ, tên hoặc số điện thoại." />
          <Space>
            <Button icon={<UploadOutlined />} onClick={() => setImportOpen(true)} disabled={!can("patient.manage")} title={can("patient.manage") ? "Nhập danh sách bệnh nhân từ file .xlsx hoặc .csv" : READ_ONLY_HINT}>Nhập Excel</Button>
            <button type="button" className="gcal-pill gcal-pill-primary gcal-create" onClick={openCreate} disabled={!can("patient.manage")} title={can("patient.manage") ? undefined : READ_ONLY_HINT}>
              <PlusOutlined /> Thêm mới
            </button>
          </Space>
        </Flex>

        <ClinicTable<Patient>
          className="list-table"
          rowKey="id"
          columns={columns}
          dataSource={items}
          loading={loading}
          onChange={(_pagination, _filters, sorter, extra) => {
            if (extra.action !== "sort") return;
            const single = Array.isArray(sorter) ? sorter[0] : sorter;
            const next = single?.order && single.columnKey ? { key: single.columnKey as PatientColumnKey, dir: single.order === "ascend" ? "asc" as const : "desc" as const } : null;
            setSort(next);
            void load(1, submittedSearch, filters, next);
          }}
          onRow={(record) => ({ onClick: () => openEdit(record), style: { cursor: "pointer" } })}
          scroll={{ x: 980 }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total,
            showTotal: (t, range) => `${range[0]}–${range[1]} / ${t} hồ sơ`,
            onChange: (p) => { setPage(p); void load(p, submittedSearch, filters); },
            showSizeChanger: false,
          }}
          locale={{
            emptyText: submittedSearch || filters.gender.length > 0 || filters.phone.length > 0 || (filters.state?.length ?? 0) > 0 ? (
              <div style={{ padding: "24px 0", textAlign: "center" }}>
                <Text strong>Không tìm thấy hồ sơ phù hợp</Text>
                <br />
                <Text type="secondary">Kiểm tra lại từ khóa hoặc bộ lọc.</Text>
              </div>
            ) : (
              <div style={{ padding: "24px 0", textAlign: "center" }}>
                <Text strong>Chưa có hồ sơ bệnh nhân</Text>
                <br />
                <Text type="secondary">Tạo hồ sơ đầu tiên để bắt đầu tiếp nhận.</Text>
                <br />
                <button type="button" className="gcal-pill gcal-pill-primary" style={{ marginTop: 12 }} onClick={openCreate} disabled={!can("patient.manage")} title={can("patient.manage") ? undefined : READ_ONLY_HINT}>Thêm hồ sơ mới</button>
              </div>
            ),
          }}
        />
      </div>

      {/* Create / Edit modal */}
      {hydrated && <Modal
        open={modalOpen}
        onCancel={closeModal}
        footer={null}
        width={720}
        centered
        title={<ModalTitle icon={editing ? <EditOutlined /> : <PlusOutlined />}>{editing ? "Sửa hồ sơ bệnh nhân" : "Tạo hồ sơ bệnh nhân"}</ModalTitle>}
        destroyOnHidden
        forceRender
      >
        {error && <Note tone="danger" style={{ marginBottom: 16 }}>{error}</Note>}

        {/* Duplicate warning */}
        {candidates.length > 0 && (
          <div role="alert" style={{ marginBottom: 16, display: "grid", gap: 2 }}>
            <Text strong style={{ color: "var(--warning)" }}><WarningOutlined /> {editing ? "Thông tin cập nhật trùng hồ sơ khác" : "Phát hiện hồ sơ có khả năng trùng"}</Text>
            <div>
                <Text type="secondary" style={{ fontSize: 13 }}>
                  Kiểm tra các hồ sơ dưới đây. Hệ thống không tự merge.
                </Text>
                <ul style={{ margin: "8px 0", paddingLeft: 20 }}>
                  {candidates.map((c) => (
                    <li key={c.id} style={{ marginBottom: 4, fontSize: 13 }}>
                      <span>{c.fullName} · {c.patientCode}{c.phoneRaw ? ` · ${c.phoneRaw}` : ""} · {c.gender} · {formatBirth(c)}</span>
                      {" "}
                      <AntLink href={`/patients?patientId=${encodeURIComponent(c.id)}`} target="_blank">Mở hồ sơ</AntLink>
                    </li>
                  ))}
                </ul>
                <button type="button" className="gcal-pill gcal-pill-filled" onClick={() => { setConfirmDuplicate(true); setCandidates([]); setError(""); }}>
                  {editing ? "Tôi xác nhận đây là người khác, vẫn lưu" : "Tôi xác nhận vẫn tạo hồ sơ mới"}
                </button>
              </div>
          </div>
        )}

        <SectionTabs nav={nav} items={[{ key: "info", label: "Thông tin bệnh nhân" }, { key: "ids", label: "Định danh và bảo hiểm" }, { key: "guardian", label: "Người giám hộ" }]} />
        <Form form={form} {...STD_FORM_PROPS} initialValues={editing ? patientToFormValues(editing) : { gender: "Chưa xác định" }} onFinish={onFinish} disabled={saving}>
          <SectionScroll nav={nav}>
          <SectionAnchor nav={nav} id="info" title="Thông tin bệnh nhân" first />
            <div>
              {/* Row 1: Mã hồ sơ, Họ tên, Giới tính */}
              <Form.Item label="Mã hồ sơ">
                <Input
                  value={editing?.patientCode ?? "Backend cấp khi lưu"}
                  readOnly
                  style={{ background: "var(--muted-surface)", fontFamily: '"Fira Code", monospace', color: "var(--muted)" }}
                />
              </Form.Item>
              <Form.Item
                label="Họ tên"
                name="fullName"
                rules={[{ required: true, message: "Họ tên là bắt buộc." }, { max: 200, message: "Họ tên tối đa 200 ký tự." }]}
              >
                <Input autoFocus maxLength={200} />
              </Form.Item>
              {!editing && !suggestDismissed && (
                <Form.Item label=" " colon={false} className="std-suggest-row">
                  <PatientSuggestions
                    query={{ name: watchedName ?? "", birthDate: watchedBirth ? watchedBirth.format("YYYY-MM-DD") : "", phone: watchedPhone ?? "", nationalId: watchedNationalId ?? "", healthId: watchedHealthId ?? "", insuranceNumber: watchedInsurance ?? "" }}
                    onPick={(id) => void pickExistingPatient(id)} onDismiss={() => setSuggestDismissed(true)}
                  />
                </Form.Item>
              )}
              <Form.Item label="Giới tính" name="gender">
                <Select options={[{ value: "Nam" }, { value: "Nữ" }, { value: "Khác" }, { value: "Chưa xác định" }]} />
              </Form.Item>

              {/* Row 2: SĐT, Ngày sinh, Địa chỉ */}
              <Form.Item label="Số điện thoại" name="phoneRaw">
                <Input maxLength={50} placeholder="Ví dụ: +84 912 345 678" />
              </Form.Item>
              <Form.Item
                label="Ngày sinh"
                name="birthDate"
                rules={[
                  {
                    validator: (_: unknown, value: Dayjs | null | undefined) => {
                      if (value && value.isAfter(dayjs(clinicTodayIso()))) return Promise.reject(new Error("Ngày sinh không được ở tương lai."));
                      const birthYearVal = form.getFieldValue("birthYear") as string | undefined;
                      if (value && birthYearVal) return Promise.reject(new Error("Chỉ nhập ngày sinh hoặc năm sinh."));
                      return Promise.resolve();
                    },
                  },
                ]}
              >
                <DatePicker style={{ width: "100%" }} format="DD/MM/YYYY" placeholder="Chọn ngày sinh" />
              </Form.Item>
              <Form.Item label="Tỉnh/Thành phố" name="provinceId">
                <Select allowClear showSearch optionFilterProp="label" options={provinces.map((item) => ({ value: item.id, label: item.name }))} onChange={() => form.setFieldValue("wardId", null)} placeholder="Chọn tỉnh/thành phố" />
              </Form.Item>
              <Form.Item label="Xã/Phường" name="wardId">
                <Select allowClear showSearch optionFilterProp="label" disabled={!selectedProvinceId} options={wards.map((item) => ({ value: item.id, label: item.name }))} placeholder="Chọn xã/phường" />
              </Form.Item>
              <Form.Item label="Địa chỉ" name="address">
                <Input maxLength={2000} />
              </Form.Item>

              {/* Row 3: Ghi chú full-width */}
              <Form.Item label="Ghi chú" name="notes">
                <Input.TextArea rows={3} maxLength={4000} />
              </Form.Item>
            </div>
          

          <SectionAnchor nav={nav} id="ids" title="Định danh và bảo hiểm" />
            <div>
              <Form.Item label="Số định danh cá nhân (CCCD)" name="nationalId" normalize={(value?: string) => value?.replace(/\D/g, "")} rules={[{ pattern: NATIONAL_ID_PATTERN, message: "Gồm đúng 12 chữ số." }]}>
                <Input maxLength={12} inputMode="numeric" />
              </Form.Item>
              <Form.Item label="Mã định danh y tế" name="healthId" rules={[{ pattern: HEALTH_ID_PATTERN, message: "Gồm đúng 10 ký tự chữ hoặc số." }]}>
                <Input maxLength={10} />
              </Form.Item>
              <Form.Item
                label="Số thẻ BHYT" name="insuranceNumber" normalize={(value?: string) => value ? normalizeInsuranceNumber(value) : value}
                extra="Thẻ mới: 10 chữ số. Thẻ cũ: 15 ký tự (vd HN4010123456789)."
                rules={[{ validator: (_: unknown, value?: string) => (!value || isValidInsuranceNumber(value) ? Promise.resolve() : Promise.reject(new Error("10 chữ số (thẻ mới) hoặc 15 ký tự (thẻ cũ: 2 chữ, 1 số từ 1 đến 5, 2 số, 10 số)."))) }]}
              >
                <Input maxLength={15} />
              </Form.Item>
            </div>
          

          <SectionAnchor nav={nav} id="guardian" title="Người giám hộ" />
            <div style={{ color: "var(--muted)", fontSize: 12, marginBottom: 4 }}>Bắt buộc khi bệnh nhân dưới 72 tháng tuổi và được kê đơn thuốc quốc gia.</div>
            <div>
              <Form.Item label="Họ tên" name="guardianName"><Input maxLength={200} /></Form.Item>
              <Form.Item label="Số điện thoại" name="guardianPhone"><Input maxLength={50} /></Form.Item>
              <Form.Item label="Địa chỉ" name="guardianAddress"><Input maxLength={500} /></Form.Item>
            </div>
          

          </SectionScroll>
          {editing && !editing.active && <Note style={{ marginTop: 12 }}>Hồ sơ đã ngừng{editing.inactiveReason ? `: ${editing.inactiveReason}` : ""}. Không tìm, đặt lịch hay lấy số được cho tới khi dùng lại.</Note>}
          {statusError && !deactivateOpen && <Note tone="danger" style={{ marginTop: 12 }}>{statusError}</Note>}
          <Flex justify="flex-end" gap={8} style={{ marginTop: 12 }}>
            {editing && (editing.active
              ? <button type="button" className="gcal-pill gcal-pill-filled" style={{ marginInlineEnd: "auto" }} disabled={!can("patient.manage") || statusSaving} onClick={() => { setStatusError(""); setDeactivateReason(""); setDeactivateOpen(true); }}>Ngừng hồ sơ</button>
              : <button type="button" className="gcal-pill gcal-pill-filled" style={{ marginInlineEnd: "auto" }} disabled={!can("patient.manage") || statusSaving} onClick={() => void changeStatus(true)}>Dùng lại hồ sơ</button>)}
            <button type="button" className="gcal-pill gcal-pill-filled" onClick={closeModal}>Hủy</button>
            <button type="submit" className="gcal-pill gcal-pill-primary" disabled={saving}>
              {saving ? "Đang lưu…" : editing ? (confirmDuplicate ? "Xác nhận lưu thay đổi" : "Lưu thay đổi") : confirmDuplicate ? "Xác nhận tạo hồ sơ" : "Tạo hồ sơ"}
            </button>
          </Flex>
        </Form>
      </Modal>}

      {hydrated && <Modal
        open={deactivateOpen} onCancel={() => setDeactivateOpen(false)} onOk={() => void changeStatus(false)} okText="Ngừng hồ sơ" cancelText="Giữ lại" centered destroyOnHidden
        okButtonProps={{ danger: true, loading: statusSaving, disabled: deactivateReason.trim().length < 3 }}
        title={<ModalTitle icon={<WarningOutlined />}>{`Ngừng hồ sơ ${editing?.patientCode ?? ""}?`}</ModalTitle>}
      >
        <Text type="secondary">Hồ sơ ngừng sẽ không hiện khi tìm, đặt lịch, lấy số; lịch sử khám giữ nguyên và dùng lại được bất cứ lúc nào. Dùng cho hồ sơ tạo trùng hoặc nhập nhầm.</Text>
        {statusError && <Note tone="danger" style={{ marginTop: 12 }}>{statusError}</Note>}
        <Form layout="vertical" style={{ marginTop: 12 }}><Form.Item label="Lý do" required><Input.TextArea rows={3} maxLength={500} value={deactivateReason} onChange={(event) => setDeactivateReason(event.target.value)} placeholder="Ví dụ: trùng hồ sơ BN261201-003" /></Form.Item></Form>
      </Modal>}

      {hydrated && <Modal
        open={Boolean(historyPatient)} onCancel={closeHistory} footer={<button type="button" className="gcal-pill gcal-pill-filled" onClick={closeHistory}>Đóng</button>}
        title={<ModalTitle icon={<FileTextOutlined />}>{`Lịch sử khám - ${historyPatient?.fullName ?? ""}`}</ModalTitle>}
        width="min(900px, calc(100vw - 32px))" destroyOnHidden
      >
        {historyError && <Note tone="danger" style={{ marginBottom: 16 }}>{historyError}</Note>}
        <ClinicTable<VisitSummary>
          dataSource={historyItems} rowKey="id" size="small" loading={historyLoading} pagination={false}
          locale={{ emptyText: "Chưa có lượt khám nào." }}
          scroll={{ x: 760 }}
          rowClassName={() => "is-clickable"}
          onRow={(visit) => ({ onClick: () => historyPatient && router.push(visitLinkFrom(visit.id, patientHistoryPath(historyPatient.id))), title: "Mở phiếu khám" })}
          columns={[
            { title: "Mã phiếu", dataIndex: "visitCode", width: 140, render: (code: string | null, visit: VisitSummary) => (
              <span className="cell-stack"><Text strong>{code ?? "—"}</Text>{visit.status !== "CONFIRMED" && <Text type="secondary" style={{ fontSize: 12 }}>{visit.status === "DRAFT" ? "Nháp" : "Đã hủy"}</Text>}</span>) },
            { title: "Ngày khám", dataIndex: "visitDate", width: 110, render: (v: string) => formatDateOnlyVi(v) },
            { title: "Chẩn đoán", render: (_: unknown, visit: VisitSummary) => {
              // Chẩn đoán ICD-10 (mã và tên); phiếu cũ chưa có ICD thì dùng chẩn đoán văn bản.
              const text = visit.diagnoses?.length ? visit.diagnoses.map((item) => `${item.icdCode} - ${item.icdName}`).join("; ") : visit.diagnosis;
              return text ? <Text ellipsis={{ tooltip: text }}>{text}</Text> : <Text type="secondary">—</Text>;
            } },
            { title: "Kết luận", dataIndex: "conclusion", render: (v: string) => v ? <Text ellipsis={{ tooltip: v }}>{v}</Text> : <Text type="secondary">—</Text> },
          ]}
        />
      </Modal>}
    </div>
  );
}
