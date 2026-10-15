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

import { clinicToday as clinicTodayIso, formatDateOnlyVi } from "@/shared/clinic-date";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import {
  Alert, Button, DatePicker, Form, Input, Modal, Select, Space, Table, Tooltip, Typography, Flex,
  type TableColumnsType,
} from "antd";
import { EditOutlined, PlusOutlined, SearchOutlined, WarningOutlined, FileTextOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { apiErrorMessage, apiFetch, isUnauthorized } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { BodySiteHistory } from "@/app/components/body-site-history";
import { ModalTitle } from "@/app/components/modal-title";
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
  active: boolean; createdAt: string; updatedAt: string;
};
type Candidate = Pick<Patient, "id" | "patientCode" | "fullName" | "gender" | "birthDate" | "birthYear" | "phoneRaw">;
type VisitSummary = { id: string; visitDate: string; reasonForVisit: string; conclusion: string; serviceFee: number; totalAmount: number; prescription: { totalAmount: number } };
function totalFor(visit: VisitSummary) { return visit.totalAmount ?? visit.serviceFee + visit.prescription.totalAmount; }
type FormValues = {
  fullName: string; gender: Patient["gender"];
  birthDate?: Dayjs | null; birthYear?: string | null;
  phoneRaw?: string | null; address?: string | null; provinceId?: string | null; wardId?: string | null; notes?: string | null;
};

function formatBirth(patient: Pick<Patient, "birthDate" | "birthYear">) {
  if (patient.birthDate) return patient.birthDate.slice(0, 4);
  if (patient.birthYear) return String(patient.birthYear);
  return "—";
}

function formatMoney(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }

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
  };
}

export function PatientsWorkspace({
  initialItems, initialTotal, initialTotalPages, initialSelectedPatient,
}: {
  initialItems: Patient[]; initialTotal: number; initialTotalPages: number; initialSelectedPatient?: Patient | null;
}) {
  const router = useRouter();
  const [form] = Form.useForm<FormValues>();
  const [hydrated, setHydrated] = useState(false);
  const [items, setItems] = useState(initialItems);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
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
  const [wards, setWards] = useState<{ id: string; name: string }[]>([]);
  const [historyPatient, setHistoryPatient] = useState<Patient | null>(null);
  const [historyItems, setHistoryItems] = useState<VisitSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const requestRef = useRef(0);
  const PAGE_SIZE = 10;
  const patientColumns = useTableColumns("thclinic.patients", defaultPatientColumns, { patientCode: 160, fullName: 240, phoneRaw: 160, gender: 130, birth: 160, actions: 140 });

  useEffect(() => { setHydrated(true); }, []);

  useEffect(() => {
    void apiFetch<{ items?: { id: string; name: string }[] }>("/api/addresses/provinces").then((result) => {
      if (result.ok) setProvinces(result.data.items ?? []);
    });
  }, []);

  const selectedProvinceId = Form.useWatch("provinceId", form);
  useEffect(() => {
    if (!selectedProvinceId) { setWards([]); return; }
    void apiFetch<{ items?: { id: string; name: string }[] }>(`/api/addresses/provinces/${selectedProvinceId}/wards`).then((result) => {
      if (result.ok) setWards(result.data.items ?? []);
    });
  }, [selectedProvinceId]);

  const load = useCallback(async (targetPage = page, targetSearch = submittedSearch) => {
    const requestId = ++requestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(targetPage), pageSize: String(PAGE_SIZE) });
      if (targetSearch.trim()) params.set("search", targetSearch.trim());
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
  }, [page, router, submittedSearch]);

  // Suppress unused warning - totalPages used in pagination
  void totalPages;

  useEffect(() => {
    if (search === submittedSearch) return;
    const timer = window.setTimeout(() => { setSubmittedSearch(search); void load(1, search); }, 350);
    return () => window.clearTimeout(timer);
  }, [load, search, submittedSearch]);

  function openCreate() {
    setEditing(null);
    form.resetFields();
    setError(""); setCandidates([]); setConfirmDuplicate(false);
    setIdempotencyKey(generateUUID());
    setModalOpen(true);
  }

  function openEdit(patient: Patient) {
    setEditing(patient);
    form.setFieldsValue(patientToFormValues(patient));
    setError(""); setCandidates([]); setConfirmDuplicate(false);
    setIdempotencyKey("");
    setModalOpen(true);
  }

  function closeModal() {
    if (saving) return;
    setModalOpen(false);
    setError(""); setCandidates([]); setConfirmDuplicate(false);
  }

  async function openHistory(patient: Patient) {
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
        await load(page, submittedSearch);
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
      render: (name: string) => <Text strong>{name}</Text>,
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
  const columns: TableColumnsType<Patient> = patientColumns.columns.map((key) => {
    const definition = columnDefinitions[key];
    const label = typeof definition.title === "string" ? definition.title : String(key);
    return {
      ...definition,
      title: <span className="clinic-table-header-label">{label}<span className="clinic-table-column-resizer" role="separator" tabIndex={0} aria-label={`Điều chỉnh độ rộng cột ${String(key)}`} onPointerDown={(event) => patientColumns.startResize(event, key)} onKeyDown={(event) => patientColumns.handleResizeKeyDown(event, key)} /></span>,
      width: patientColumns.widths[key],
      onHeaderCell: () => ({ draggable: true, onDragStart: (event: DragEvent<HTMLTableCellElement>) => patientColumns.startDrag(event, key), onDragOver: (event: DragEvent<HTMLTableCellElement>) => event.preventDefault(), onDrop: () => patientColumns.moveColumn(key), onDragEnd: patientColumns.endDrag }),
    };
  });

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {error && !modalOpen && (
        <Alert type="error" title={error} showIcon closable onClose={() => setError("")} style={{ marginBottom: 0 }} />
      )}


      {/* Table card */}
      <div style={{ border: "1px solid var(--line)", borderRadius: 18, background: "var(--surface)", padding: 24 }}>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <div>
            <Typography.Title level={2} style={{ margin: 0, fontSize: 20 }}>Danh sách hồ sơ</Typography.Title>
            <Text type="secondary" style={{ fontSize: 13 }}>
              Tìm theo mã hồ sơ, tên hoặc số điện thoại để chọn đúng người trước khi khám.
            </Text>
          </div>
          <Space>
            <Input
              id="patient-search"
              value={search}
              maxLength={200}
              onChange={(e) => setSearch(e.target.value)}
              onPressEnter={() => { setSubmittedSearch(search); void load(1, search); }}
              placeholder="Mã hồ sơ, tên hoặc SĐT"
              prefix={<SearchOutlined style={{ color: "var(--muted)" }} />}
              style={{ width: 300 }}
              allowClear
            />
            <Button icon={<SearchOutlined />} onClick={() => { setSubmittedSearch(search); void load(1, search); }}>
              Tìm kiếm
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              Thêm mới
            </Button>
          </Space>
        </Flex>

        <ClinicTable<Patient>
          rowKey="id"
          columns={columns}
          dataSource={items}
          loading={loading}
          onRow={(record) => ({ onClick: () => openEdit(record), style: { cursor: "pointer" } })}
          scroll={{ x: 980 }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total,
            showTotal: (t, range) => `${range[0]}–${range[1]} / ${t} hồ sơ`,
            onChange: (p) => { setPage(p); void load(p, submittedSearch); },
            showSizeChanger: false,
          }}
          locale={{
            emptyText: submittedSearch ? (
              <div style={{ padding: "24px 0", textAlign: "center" }}>
                <Text strong>Không tìm thấy hồ sơ phù hợp</Text>
                <br />
                <Text type="secondary">Kiểm tra lại mã, tên hoặc số điện thoại.</Text>
              </div>
            ) : (
              <div style={{ padding: "24px 0", textAlign: "center" }}>
                <Text strong>Chưa có hồ sơ bệnh nhân</Text>
                <br />
                <Text type="secondary">Tạo hồ sơ đầu tiên để bắt đầu tiếp nhận.</Text>
                <br />
                <Button type="primary" style={{ marginTop: 12 }} onClick={openCreate}>Thêm hồ sơ mới</Button>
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
        width={920}
        title={<ModalTitle icon={editing ? <EditOutlined /> : <PlusOutlined />}>{editing ? "Sửa hồ sơ bệnh nhân" : "Tạo hồ sơ bệnh nhân"}</ModalTitle>}
        destroyOnHidden
        forceRender
      >
        {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}

        {/* Duplicate warning */}
        {candidates.length > 0 && (
          <Alert
            type="warning"
            icon={<WarningOutlined />}
            showIcon
            style={{ marginBottom: 16 }}
            title={editing ? "Thông tin cập nhật trùng hồ sơ khác" : "Phát hiện hồ sơ có khả năng trùng"}
            description={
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
                {!editing && (
                  <Button size="small" onClick={() => { setConfirmDuplicate(true); setCandidates([]); setError(""); }}>
                    Tôi xác nhận vẫn tạo hồ sơ mới
                  </Button>
                )}
              </div>
            }
          />
        )}

        <Form form={form} layout="vertical" onFinish={onFinish} disabled={saving}>
          <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "16px 18px", margin: "0 0 16px" }}>
            <legend style={{ padding: "0 8px", fontSize: 15, fontWeight: 700 }}>Thông tin bệnh nhân</legend>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "0 16px" }}>
              {/* Row 1: Mã hồ sơ, Họ tên, Giới tính */}
              <Form.Item label="Mã hồ sơ">
                <Input
                  value={editing?.patientCode ?? "Backend cấp khi lưu"}
                  readOnly
                  style={{ background: "var(--muted-surface)", fontFamily: '"Fira Code", monospace', color: "var(--muted)" }}
                />
              </Form.Item>
              <Form.Item
                label={<span>Họ tên <span style={{ color: "#ff4d4f" }}>*</span></span>}
                name="fullName"
                rules={[{ required: true, message: "Họ tên là bắt buộc." }, { max: 200, message: "Họ tên tối đa 200 ký tự." }]}
              >
                <Input autoFocus maxLength={200} />
              </Form.Item>
              <Form.Item label="Giới tính" name="gender" initialValue="Chưa xác định">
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
              <Form.Item label="Địa chỉ" name="address" style={{ gridColumn: "span 2" }}>
                <Input maxLength={2000} />
              </Form.Item>

              {/* Row 3: Ghi chú full-width */}
              <Form.Item label="Ghi chú" name="notes" style={{ gridColumn: "1 / -1" }}>
                <Input.TextArea rows={3} maxLength={4000} />
              </Form.Item>
            </div>
          </fieldset>

          <Flex justify="flex-end" gap={8}>
            <Button onClick={closeModal}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving}>
              {saving ? "Đang lưu…" : editing ? "Lưu thay đổi" : confirmDuplicate ? "Xác nhận tạo hồ sơ" : "Tạo hồ sơ"}
            </Button>
          </Flex>
        </Form>
      </Modal>}

      {hydrated && <Modal
        open={Boolean(historyPatient)} onCancel={closeHistory} footer={<Button onClick={closeHistory}>Đóng</Button>}
        title={<ModalTitle icon={<FileTextOutlined />}>{`Lịch sử khám - ${historyPatient?.fullName ?? ""}`}</ModalTitle>}
        width="min(900px, calc(100vw - 32px))" destroyOnHidden
      >
        {historyError && <Alert type="error" title={historyError} showIcon style={{ marginBottom: 16 }} />}
        <div style={{ marginBottom: 16 }}>
          <Text strong>Theo vị trí cơ thể</Text>
          <BodySiteHistory patientId={historyPatient?.id ?? null} />
        </div>
        <ClinicTable
          dataSource={historyItems} rowKey="id" size="small" loading={historyLoading} pagination={false}
          locale={{ emptyText: "Chưa có lượt khám nào." }}
          scroll={{ x: 700 }}
          columns={[
            { title: "Ngày khám", dataIndex: "visitDate", width: 110, render: (v: string) => formatDateOnlyVi(v) },
            { title: "Lý do", dataIndex: "reasonForVisit", render: (v: string) => v || <Text type="secondary">—</Text> },
            { title: "Kết luận", dataIndex: "conclusion", render: (v: string) => v ? <Text ellipsis={{ tooltip: v }}>{v}</Text> : <Text type="secondary">—</Text> },
            { title: "Tổng tiền", width: 120, align: "right" as const, render: (_: unknown, r: VisitSummary) => <Text strong>{formatMoney(totalFor(r))} ₫</Text> },
          ]}
        />
      </Modal>}
    </div>
  );
}
