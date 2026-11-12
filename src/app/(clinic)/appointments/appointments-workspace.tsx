"use client";

import FullCalendar, { type CalendarRef } from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/react/daygrid";
import timeGridPlugin from "@fullcalendar/react/timegrid";
import listPlugin from "@fullcalendar/react/list";
import interactionPlugin from "@fullcalendar/react/interaction";
import classicThemePlugin from "@fullcalendar/react/themes/classic";
import viLocale from "@fullcalendar/react/locales/vi";
import "@fullcalendar/react/skeleton.css";
import "@fullcalendar/react/themes/classic/theme.css";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert, App, Button, Calendar, DatePicker, Form, Input, InputNumber, Modal, Select, Space, Tag, Tooltip } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { CalendarOutlined, DownOutlined, MenuFoldOutlined, MenuUnfoldOutlined, CheckCircleOutlined, CloseCircleOutlined, LeftOutlined, RightOutlined, StopOutlined, EditOutlined, EyeOutlined, PlusOutlined, SearchOutlined } from "@ant-design/icons";
import { QuickPatientModal } from "@/app/components/quick-patient-modal";
import { STD_FORM_PROPS } from "@/app/components/std-form";
import { ModalTitle } from "@/app/components/modal-title";
import { usePageSearch, type SearchConfig } from "@/app/components/page-search/search-store";
import { useCan, useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { clinicWallClockToIso, ensureOffset, minutesBetween, toClinicWallClock } from "@/shared/appointment-time";

type Status = "BOOKED" | "ARRIVED" | "CANCELLED" | "NO_SHOW";
type PatientOption = { id: string; patientCode: string; fullName: string; phoneRaw: string | null };
type Appointment = { id: string; appointmentCode: string; patientId: string; patient: PatientOption; scheduledAt: string; durationMinutes: number; reason: string; status: Status; cancelReason: string | null };
type FormValues = { patientId?: string; when?: Dayjs; durationMinutes: number; reason?: string };
type Overlap = { appointmentCode: string };
type Revisit = { visitId: string; patientId: string; patientCode: string; patientName: string; phoneRaw: string | null; revisitDate: string };
type SectionKey = "calendar" | "status" | "revisits";

/** Khối thu gọn được ở cột trái (Lịch tháng, Trạng thái, Hẹn tái khám). */
function GcalSection({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="gcal-section">
      <button type="button" className="gcal-section-head" aria-expanded={open} onClick={onToggle}>
        <span>{title}</span>
        <DownOutlined className={`gcal-section-chevron${open ? "" : " gcal-section-chevron-closed"}`} aria-hidden />
      </button>
      {open && <div className="gcal-section-body">{children}</div>}
    </section>
  );
}

const STATUS_LABEL: Record<Status, string> = { BOOKED: "Đã đặt", ARRIVED: "Đã đến", CANCELLED: "Đã hủy", NO_SHOW: "Vắng" };
// Màu sự kiện đi qua token CSS (tự đổi theo giao diện sáng/tối), không hardcode mã màu.
const STATUS_COLOR: Record<Status, string> = { BOOKED: "var(--primary)", ARRIVED: "var(--accent)", CANCELLED: "var(--muted)", NO_SHOW: "var(--warning)" };
const VIEW_OPTIONS = [{ value: "timeGridDay", label: "Ngày" }, { value: "timeGridWeek", label: "Tuần" }, { value: "dayGridMonth", label: "Tháng" }, { value: "listWeek", label: "Lịch biểu" }];
const WALL_CLOCK_FORMAT = "YYYY-MM-DDTHH:mm";
const DEFAULT_MINUTES = 30;

async function readError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error?.message ?? fallback;
}

// Nhãn thứ cố định: weekdayText của FullCalendar dùng Intl nên Node ("Thứ 2") và trình duyệt ("Th 2") cho chữ khác nhau, gây lỗi hydration.
const WEEKDAY_SHORT = ["CN", "Th 2", "Th 3", "Th 4", "Th 5", "Th 6", "Th 7"];

export function AppointmentsWorkspace() {
  const { message } = App.useApp();
  const subscriptionReadOnly = useWriteLocked("appointment.manage", useSubscriptionReadOnly());
  const [form] = Form.useForm<FormValues>();
  const [items, setItems] = useState<Appointment[]>([]);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [loadError, setLoadError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [patientOptions, setPatientOptions] = useState<PatientOption[]>([]);
  const can = useCan();
  const [searchText, setSearchText] = useState("");
  const [quickOpen, setQuickOpen] = useState(false);
  // Đóng danh sách thả xuống của ô chọn bệnh nhân trước khi mở form tạo nhanh để nó không nằm đè lên popup.
  const [selectOpen, setSelectOpen] = useState(false);
  const [quickName, setQuickName] = useState("");
  const openQuick = () => { setQuickName(searchText); setSelectOpen(false); setQuickOpen(true); };
  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const calendarRef = useRef<CalendarRef>(null);
  const [viewTitle, setViewTitle] = useState("");
  const [viewType, setViewType] = useState("timeGridWeek");
  const [viewDate, setViewDate] = useState("");
  const [visibleStatuses, setVisibleStatuses] = useState<Record<Status, boolean>>({ BOOKED: true, ARRIVED: true, CANCELLED: true, NO_SHOW: true });
  const [sections, setSections] = useState<Record<SectionKey, boolean>>({ calendar: true, status: true, revisits: true });
  const [sideOpen, setSideOpen] = useState(true);
  const [revisits, setRevisits] = useState<Revisit[]>([]);
  const patientSearchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const patientSearchRequest = useRef(0);

  const load = useCallback(async (next: { from: string; to: string }, searchText = query, statuses = statusFilter) => {
    try {
      const params = new URLSearchParams({ from: next.from, to: next.to });
      if (searchText.trim()) params.set("search", searchText.trim());
      if (statuses.length > 0) params.set("status", statuses.join(","));
      const response = await fetch(`/api/clinical/appointments?${params}`);
      if (!response.ok) throw new Error(await readError(response, "Không thể tải lịch hẹn."));
      setItems((await response.json()).items as Appointment[]);
      setLoadError("");
    } catch (error) { setLoadError(error instanceof Error ? error.message : "Không thể tải lịch hẹn."); }
  }, [query, statusFilter]);

  // Thanh tìm kiếm chung (icon cạnh chuông): từ khóa theo bệnh nhân/mã lịch hẹn, lọc theo trạng thái; áp trên khoảng thời gian đang xem.
  const searchConfig = useMemo<SearchConfig>(() => ({
    placeholder: "Tên, mã hồ sơ, SĐT hoặc mã lịch hẹn",
    groups: [{ key: "status", options: (Object.keys(STATUS_LABEL) as Status[]).map((status) => ({ value: status, label: STATUS_LABEL[status] })) }],
    state: { query, filters: { status: statusFilter } },
    onChange: (next) => { setQuery(next.query); setStatusFilter(next.filters.status ?? []); if (range) void load(range, next.query, next.filters.status ?? []); },
  }), [load, query, range, statusFilter]);
  usePageSearch(searchConfig);

  function reload() { if (range) void load(range); void loadRevisits(); }
  function toggleSection(key: SectionKey) { setSections((previous) => ({ ...previous, [key]: !previous[key] })); }

  const loadRevisits = useCallback(async () => {
    try {
      const response = await fetch("/api/reminders/revisits/upcoming", { cache: "no-store" });
      if (response.ok) setRevisits((await response.json()).items as Revisit[]);
    } catch { /* danh sách phụ: lỗi thì để trống, không chặn lịch chính */ }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => void loadRevisits(), 0); return () => window.clearTimeout(timer); }, [loadRevisits]);

  /** Từ ngày tái khám ghi trên phiếu → mở form đặt lịch hẹn thật (08:00 ngày đó), điền sẵn bệnh nhân. */
  function openCreateFromRevisit(item: Revisit) {
    openCreate(`${item.revisitDate}T08:00`);
    setPatientOptions([{ id: item.patientId, patientCode: item.patientCode, fullName: item.patientName, phoneRaw: item.phoneRaw }]);
    form.setFieldsValue({ patientId: item.patientId, reason: "Tái khám" });
  }

  function openCreate(startWallClock?: string) {
    setEditing(null);
    setFormError("");
    setPatientOptions([]);
    form.resetFields();
    form.setFieldsValue({ durationMinutes: DEFAULT_MINUTES, when: startWallClock ? dayjs(startWallClock, WALL_CLOCK_FORMAT) : undefined });
    setModalOpen(true);
  }

  function openExisting(item: Appointment) {
    setEditing(item);
    setFormError("");
    setPatientOptions([item.patient]);
    form.setFieldsValue({ patientId: item.patientId, when: dayjs(toClinicWallClock(item.scheduledAt), WALL_CLOCK_FORMAT), durationMinutes: item.durationMinutes, reason: item.reason });
    setModalOpen(true);
  }

  function searchPatients(value: string) {
    clearTimeout(patientSearchTimer.current);
    patientSearchRequest.current += 1;
    const requestId = patientSearchRequest.current;
    if (!value.trim()) { setPatientOptions([]); return; }
    patientSearchTimer.current = setTimeout(() => {
      void fetch(`/api/clinical/patients?search=${encodeURIComponent(value)}&page=1&pageSize=10`).then((r) => r.json()).then((body) => { if (requestId === patientSearchRequest.current) setPatientOptions(body.items ?? []); }).catch(() => { if (requestId === patientSearchRequest.current) setPatientOptions([]); });
    }, 250);
  }

  function warnOverlaps(overlaps: Overlap[] | undefined) {
    if (overlaps?.length) message.warning(`Bệnh nhân còn lịch hẹn trùng giờ: ${overlaps.map((o) => o.appointmentCode).join(", ")}.`);
  }

  async function submit(values: FormValues) {
    if (!values.when || !values.patientId) return;
    setSaving(true);
    setFormError("");
    try {
      const scheduledAt = clinicWallClockToIso(values.when.format(WALL_CLOCK_FORMAT));
      const payload = { scheduledAt, durationMinutes: values.durationMinutes, reason: values.reason ?? "" };
      const response = editing
        ? await fetch(`/api/clinical/appointments/${editing.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) })
        : await fetch("/api/clinical/appointments", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: JSON.stringify({ patientId: values.patientId, ...payload }) });
      if (!response.ok) throw new Error(await readError(response, "Không thể lưu lịch hẹn."));
      const body = await response.json();
      message.success(editing ? "Đã cập nhật lịch hẹn." : "Đã đặt lịch hẹn.");
      warnOverlaps(body.overlaps);
      setModalOpen(false);
      reload();
    } catch (error) { setFormError(error instanceof Error ? error.message : "Không thể lưu lịch hẹn."); }
    finally { setSaving(false); }
  }

  async function confirmCancel() {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      const response = await fetch(`/api/clinical/appointments/${cancelTarget.id}/cancel`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: cancelReason }) });
      if (!response.ok) throw new Error(await readError(response, "Không thể hủy lịch hẹn."));
      message.success("Đã hủy lịch hẹn.");
      setCancelTarget(null);
      setCancelReason("");
      setModalOpen(false);
      reload();
    } catch (error) { message.error(error instanceof Error ? error.message : "Không thể hủy lịch hẹn."); }
    finally { setCancelling(false); }
  }

  /** Bệnh nhân đến: cấp số thứ tự và sinh lượt khám nháp; backend chỉ nhận lịch của hôm nay (theo giờ phòng khám). */
  async function arrive(item: Appointment) {
    setSaving(true);
    try {
      const response = await fetch(`/api/clinical/appointments/${item.id}/arrive`, { method: "POST" });
      if (!response.ok) throw new Error(await readError(response, "Không thể ghi nhận bệnh nhân đến."));
      message.success(`Đã cấp số ${(await response.json()).item.number}. Xem tại Phòng chờ.`);
      setModalOpen(false);
      reload();
    } catch (error) { message.error(error instanceof Error ? error.message : "Không thể ghi nhận bệnh nhân đến."); }
    finally { setSaving(false); }
  }

  async function markNoShow(item: Appointment) {
    setSaving(true);
    try {
      const response = await fetch(`/api/clinical/appointments/${item.id}/no-show`, { method: "POST" });
      if (!response.ok) throw new Error(await readError(response, "Không thể đánh dấu vắng."));
      message.success("Đã đánh dấu vắng.");
      setModalOpen(false);
      reload();
    } catch (error) { message.error(error instanceof Error ? error.message : "Không thể đánh dấu vắng."); }
    finally { setSaving(false); }
  }

  /** Kéo thả/đổi độ dài sự kiện: gọi API đổi giờ, lỗi thì hoàn tác trên lịch. */
  async function reschedule(info: { event: { id: string; startStr: string; endStr: string }; revert: () => void }) {
    const start = ensureOffset(info.event.startStr);
    const end = ensureOffset(info.event.endStr);
    try {
      const response = await fetch(`/api/clinical/appointments/${info.event.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ scheduledAt: start, durationMinutes: minutesBetween(start, end) }) });
      if (!response.ok) throw new Error(await readError(response, "Không thể đổi giờ lịch hẹn."));
      const body = await response.json();
      warnOverlaps(body.overlaps);
      reload();
    } catch (error) {
      info.revert();
      message.error(error instanceof Error ? error.message : "Không thể đổi giờ lịch hẹn.");
    }
  }

  const readOnly = subscriptionReadOnly || Boolean(editing && editing.status !== "BOOKED");
  const visibleEvents = items.filter((item) => visibleStatuses[item.status]).map((item) => ({
    id: item.id,
    title: `${item.patient.fullName}${item.reason ? ` · ${item.reason}` : ""}`,
    start: item.scheduledAt,
    end: new Date(Date.parse(item.scheduledAt) + item.durationMinutes * 60_000).toISOString(),
    // FullCalendar 7 nhận màu qua `color` và `contrastColor` (không còn backgroundColor/borderColor/textColor): màu nền theo trạng thái, chữ tương phản.
    color: STATUS_COLOR[item.status],
    contrastColor: "var(--surface)",
    classNames: item.status === "CANCELLED" ? ["appointment-cancelled"] : [],
    editable: !subscriptionReadOnly && item.status === "BOOKED",
  }));
  const api = () => calendarRef.current?.getApi();

  return (
    <div className={`gcal${sideOpen ? "" : " gcal-side-closed"}`}>
      <aside className="gcal-side">
        <GcalSection title="Lịch tháng" open={sections.calendar} onToggle={() => toggleSection("calendar")}>
        <div className="gcal-mini">
          {viewDate && <Calendar
            fullscreen={false}
            value={dayjs(viewDate)}
            onSelect={(date, info) => { if (info.source === "date") api()?.gotoDate(date.format("YYYY-MM-DD")); }}
            headerRender={({ value }) => (
              <div className="gcal-mini-head">
                <span>{`Tháng ${value.month() + 1}, ${value.year()}`}</span>
                <span>
                  <Button type="text" size="small" shape="circle" icon={<LeftOutlined />} aria-label="Tháng trước" onClick={() => api()?.gotoDate(dayjs(viewDate).subtract(1, "month").format("YYYY-MM-DD"))} />
                  <Button type="text" size="small" shape="circle" icon={<RightOutlined />} aria-label="Tháng sau" onClick={() => api()?.gotoDate(dayjs(viewDate).add(1, "month").format("YYYY-MM-DD"))} />
                </span>
              </div>
            )}
          />}
        </div>
        </GcalSection>
        <GcalSection title="Trạng thái" open={sections.status} onToggle={() => toggleSection("status")}>
        <div className="gcal-legend">
          {(Object.keys(STATUS_LABEL) as Status[]).map((status) => (
            <label key={status} className="gcal-legend-item">
              <input type="checkbox" checked={visibleStatuses[status]} onChange={(event) => setVisibleStatuses((previous) => ({ ...previous, [status]: event.target.checked }))} style={{ accentColor: STATUS_COLOR[status] }} />
              <span>{STATUS_LABEL[status]}</span>
              <span className="gcal-legend-count">{items.filter((item) => item.status === status).length}</span>
            </label>
          ))}
        </div>
        </GcalSection>
        <GcalSection title={`Hẹn tái khám sắp tới${revisits.length ? ` (${revisits.length})` : ""}`} open={sections.revisits} onToggle={() => toggleSection("revisits")}>
          {revisits.length === 0 ? <div className="gcal-empty">Không có lịch tái khám trong 30 ngày tới.</div> : (
            <ul className="gcal-revisits">
              {revisits.map((item) => (
                <li key={`${item.visitId}-${item.revisitDate}`} className="gcal-revisit">
                  <button type="button" className="gcal-revisit-main" onClick={() => api()?.gotoDate(item.revisitDate)} title="Xem ngày này trên lịch">
                    <span className="gcal-revisit-date">{formatDateOnlyVi(item.revisitDate).slice(0, 5)}</span>
                    <span className="gcal-revisit-name">{item.patientName}</span>
                  </button>
                  <Tooltip title="Đặt lịch hẹn">
                    <Button type="text" size="small" shape="circle" icon={<PlusOutlined />} disabled={subscriptionReadOnly} aria-label={`Đặt lịch hẹn cho ${item.patientName}`} onClick={() => openCreateFromRevisit(item)} />
                  </Tooltip>
                </li>
              ))}
            </ul>
          )}
        </GcalSection>
      </aside>

      <section className="gcal-main">
        <div className="gcal-toolbar">
          <Tooltip title={sideOpen ? "Thu gọn cột trái" : "Mở cột trái"}>
            <Button type="text" shape="circle" icon={sideOpen ? <MenuFoldOutlined /> : <MenuUnfoldOutlined />} aria-label={sideOpen ? "Thu gọn cột trái" : "Mở cột trái"} aria-expanded={sideOpen} onClick={() => setSideOpen((open) => !open)} />
          </Tooltip>
          <button type="button" className="gcal-pill gcal-pill-filled" onClick={() => api()?.today()}>Hôm nay</button>
          <Button type="text" shape="circle" icon={<LeftOutlined />} aria-label="Trước" onClick={() => api()?.prev()} />
          <Button type="text" shape="circle" icon={<RightOutlined />} aria-label="Sau" onClick={() => api()?.next()} />
          <h2 className="gcal-title">{viewTitle}</h2>
          <div className="gcal-views" role="tablist" aria-label="Chế độ xem">
            {VIEW_OPTIONS.map((option) => (
              <button key={option.value} type="button" role="tab" aria-selected={viewType === option.value} className={`gcal-pill${viewType === option.value ? " gcal-pill-active" : ""}`} onClick={() => api()?.changeView(option.value)}>{option.label}</button>
            ))}
          </div>
          <button type="button" className="gcal-pill gcal-pill-primary gcal-create" disabled={subscriptionReadOnly} title={subscriptionReadOnly ? READ_ONLY_HINT : undefined} onClick={() => openCreate()}><PlusOutlined aria-hidden /> Tạo</button>
        </div>
        {loadError && <Alert type="error" showIcon message={loadError} style={{ marginBottom: 12 }} />}
        <FullCalendar
          ref={calendarRef}
          plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin, classicThemePlugin]}
          locale={viLocale}
          timeZone="Asia/Ho_Chi_Minh"
          initialView="timeGridWeek"
          headerToolbar={false}
          borderless
          class="gcal-fc"
          allDaySlot={false}
          height="auto"
          nowIndicator
          selectable={!subscriptionReadOnly}
          editable={!subscriptionReadOnly}
          slotMinTime="00:00:00"
          slotMaxTime="24:00:00"
          slotDuration="01:00:00"
          slotMinHeight={90}
          snapDuration="00:05:00"
          events={visibleEvents}
          slotHeaderContent={(info) => {
            if (!info.isTime || !info.time) return undefined;
            const hour = Math.floor(info.time.milliseconds / 3_600_000) % 24;
            // Ô đầu tiên hiểu là 12 AM – 1 AM nên không ghi nhãn; mỗi nhãn nằm giữa vạch giờ tương ứng (xem .gcal-slot-label).
            return hour === 0 ? "" : `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;
          }}
          slotHeaderClass="gcal-slot-head"
          slotHeaderInnerClass="gcal-slot-label"
          dayHeaderInnerClass={(info) => (info.isToday ? "gcal-dh gcal-dh-today" : "gcal-dh")}
          dayHeaderContent={(info) => (info.dayNumberText ? <span className="gcal-dh-stack"><span className="gcal-dh-week">{WEEKDAY_SHORT[info.dow]}</span><span className="gcal-dh-num">{info.dayNumberText}</span></span> : undefined)}
          dayCellTopInnerClass={(info) => (info.isToday ? "gcal-daynum gcal-daynum-today" : "gcal-daynum")}
          eventClass="gcal-event"
          datesSet={(info) => {
            const next = { from: ensureOffset(info.startStr), to: ensureOffset(info.endStr) };
            setRange(next);
            setViewTitle(info.view.title);
            setViewType(info.view.type);
            setViewDate(toClinicWallClock(info.view.currentStart).slice(0, 10));
            void load(next);
          }}
          select={(info) => openCreate(toClinicWallClock(ensureOffset(info.startStr.length === 10 ? `${info.startStr}T08:00` : info.startStr)))}
          eventClick={(info) => { const item = items.find((candidate) => candidate.id === info.event.id); if (item) openExisting(item); }}
          eventDrop={reschedule}
          eventResize={reschedule}
        />
      </section>

      <Modal
        open={modalOpen} onCancel={() => setModalOpen(false)} destroyOnHidden centered width={620}
        title={<ModalTitle icon={editing ? (readOnly ? <EyeOutlined /> : <EditOutlined />) : <PlusOutlined />}>{editing ? (readOnly ? `Lịch hẹn ${editing.appointmentCode}` : `Sửa lịch hẹn ${editing.appointmentCode}`) : "Đặt lịch hẹn"}</ModalTitle>}
        footer={(
          <Space wrap style={{ justifyContent: "flex-end" }}>
            {editing && !readOnly && <Button type="primary" ghost icon={<CheckCircleOutlined />} loading={saving} onClick={() => void arrive(editing)}>Bệnh nhân đến</Button>}
            {editing && !readOnly && <Button icon={<StopOutlined />} loading={saving} onClick={() => void markNoShow(editing)}>Vắng</Button>}
            {editing && !readOnly && <Button danger icon={<CloseCircleOutlined />} onClick={() => { setCancelReason(""); setCancelTarget(editing); }}>Hủy lịch hẹn</Button>}
            <Button onClick={() => setModalOpen(false)}>Đóng</Button>
            {!readOnly && <Button type="primary" loading={saving} onClick={() => form.submit()}>{editing ? "Lưu" : "Đặt lịch"}</Button>}
          </Space>
        )}
      >
        {editing && <div style={{ marginBottom: 12 }}><Tag color={undefined} style={{ color: STATUS_COLOR[editing.status], borderColor: STATUS_COLOR[editing.status], background: "transparent" }}>{STATUS_LABEL[editing.status]}</Tag>{editing.cancelReason && <span style={{ color: "var(--muted)" }}>Lý do hủy: {editing.cancelReason}</span>}</div>}
        {formError && <Alert type="error" showIcon message={formError} style={{ marginBottom: 12 }} />}
        <Form form={form} {...STD_FORM_PROPS} onFinish={submit} disabled={readOnly}>
          <Form.Item name="patientId" label="Bệnh nhân" rules={[{ required: true, message: "Chọn bệnh nhân." }]}>
            <Select
              showSearch filterOption={false} disabled={Boolean(editing)} open={selectOpen} onOpenChange={setSelectOpen} onSearch={(value) => { setSearchText(value); searchPatients(value); }} suffixIcon={<SearchOutlined />}
              placeholder="Gõ tên, mã hồ sơ hoặc SĐT"
              notFoundContent={searchText.trim() && can("patient.manage") ? <div style={{ padding: "6px 12px" }}><span style={{ color: "var(--muted)" }}>Không thấy hồ sơ. </span><a role="button" onClick={openQuick}>+ Thêm mới</a></div> : null}
              popupRender={(menu) => (<>{menu}{patientOptions.length > 0 && can("patient.manage") && <div style={{ borderTop: "1px solid var(--line)", padding: "6px 12px" }}><a role="button" onClick={openQuick}>+ Thêm mới</a></div>}</>)}
              options={patientOptions.map((patient) => ({ value: patient.id, label: `${patient.fullName} · ${patient.patientCode}${patient.phoneRaw ? ` · ${patient.phoneRaw}` : ""}` }))}
            />
          </Form.Item>
          <>
            <Form.Item name="when" label="Thời gian" rules={[{ required: true, message: "Chọn thời gian hẹn." }]}>
              <DatePicker showTime={{ format: "HH:mm", minuteStep: 5 }} format="DD/MM/YYYY HH:mm" style={{ width: "100%" }} />
            </Form.Item>
            <Form.Item name="durationMinutes" label="Thời lượng" rules={[{ required: true, message: "Nhập thời lượng." }]}>
              <InputNumber min={5} max={480} step={5} precision={0} suffix="phút" style={{ width: "100%" }} />
            </Form.Item>
          </>
          <Form.Item name="reason" label="Lý do hẹn"><Input.TextArea rows={3} maxLength={1000} showCount /></Form.Item>
        </Form>
      </Modal>

      <QuickPatientModal
        open={quickOpen} initialName={quickName} onClose={() => setQuickOpen(false)}
        onDone={(patient) => { setPatientOptions([{ id: patient.id, patientCode: patient.patientCode, fullName: patient.fullName, phoneRaw: patient.phoneRaw }]); form.setFieldsValue({ patientId: patient.id }); setQuickOpen(false); message.success(`Đã chọn hồ sơ ${patient.fullName} (${patient.patientCode}).`); }}
      />

      <Modal
        open={Boolean(cancelTarget)} onCancel={() => setCancelTarget(null)} destroyOnHidden centered width={560}
        title={<ModalTitle icon={<CloseCircleOutlined />}>Hủy lịch hẹn</ModalTitle>}
        okText="Xác nhận hủy" cancelText="Đóng" okButtonProps={{ danger: true, loading: cancelling, disabled: cancelReason.trim().length < 3 }} onOk={confirmCancel}
      >
        <Form {...STD_FORM_PROPS}>
          <Form.Item label="Lý do hủy" required>
            <Input.TextArea rows={3} maxLength={500} showCount value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}

export const APPOINTMENT_ICON = <CalendarOutlined />;
