"use client";

import { CONDITION_INFO, STORAGE_CONDITIONS } from "@/shared/storage-rules";
import { useCan } from "@/app/components/permissions";
import { READ_ONLY_HINT } from "@/app/components/subscription-read-only";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePageSearch, type SearchConfig } from "@/app/components/page-search/search-store";
import { useRouter } from "next/navigation";
import { calculateDefaultSalePrice } from "@/server/medicine/domain/medicine-command";
import { Alert, AutoComplete, Button, Card, Flex, Form, Image, Input, InputNumber, Modal, Select, Space, Tag, Tooltip, Typography, Upload } from "antd";
import { ClinicTable } from "@/app/components/clinic-table";
import { RecordImportDialog } from "@/app/components/import-dialog";
import { useHydrated } from "@/app/components/use-hydrated";
import { ModalTitle } from "@/app/components/modal-title";
import { PlusOutlined, EditOutlined, StopOutlined, CheckCircleOutlined, DeleteOutlined, StarOutlined, UploadOutlined } from "@ant-design/icons";
import { ADMINISTRATION_ROUTE_SUGGESTIONS, medicineNationalGaps, PRESCRIBING_UNIT_SUGGESTIONS, PRESCRIPTION_GROUP_LABEL, PRESCRIPTION_GROUPS, REGISTRATION_LOOKUP_URL, normalizeRegistrationNumber, isValidRegistrationNumber } from "@/shared/medicine-national";
import dayjs from "dayjs";
import { SectionAnchor, SectionScroll, SectionTabs, useSectionNav } from "@/app/components/std-form-nav";
import { MEDICINE_BASE_UNIT_LABELS, SINGLE_BASE_UNIT, type MedicineBaseUnitLabel } from "@/shared/medicine-units";
import { useConfirm } from "@/app/confirm";
import { NationalDrugInfo, NationalDrugSearch } from "./national-drug-picker";
import type { NationalDrugView } from "@/server/medicine/application/national-drug-service";

const { Text } = Typography;
const { TextArea } = Input;

type Medicine = { code: string; nationalDrugId?: string | null; registrationNumber?: string | null; activeIngredient?: string | null; strength?: string | null; dosageForm?: string | null; prescriptionGroup?: string; prescribingUnit?: string | null; administrationRoute?: string | null; storageCondition?: string; id: string; barcode: string | null; name: string; medicineType: "Thuốc uống" | "Thuốc tiêm" | "Dụng cụ y tế"; unitBase: MedicineBaseUnitLabel; description: string | null; imageKey?: string | null; price: number; purchasePrice: number; conversionUnit: number; reorderThreshold: number; active: boolean };
type MedicineSpecification = { id: string; medicineId: string; barcode: string | null; unitBase: Medicine["unitBase"]; conversionUnit: number; effectiveFrom: string; effectiveTo: string | null };
type MedicineImage = { id: string; isDefault: boolean; url: string; thumbnailUrl: string; size?: number };
type PendingImage = { file: File; previewUrl: string };

export function MedicineCatalog({ initialItems, initialTotal }: { initialItems: Medicine[]; initialTotal: number; initialTotalPages?: number }) {
  const can = useCan();
  const [catalogImportOpen, setCatalogImportOpen] = useState(false);
  const router = useRouter();
  const [items, setItems] = useState<Medicine[]>(initialItems);
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [active, setActive] = useState("all");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(initialTotal);
  const [onlyGaps, setOnlyGaps] = useState(false);
  const [gapCount, setGapCount] = useState(0);
  const [importing, setImporting] = useState(false);
  const [importReport, setImportReport] = useState<{ updated: number; unchanged: number; notFound: string[]; errors: string[] } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const formNav = useSectionNav(["general", "national", "price"]);
  
  const [editingId, setEditingId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [listError, setListError] = useState("");
  const [specifications, setSpecifications] = useState<MedicineSpecification[]>([]);
  const [saleTouched, setSaleTouched] = useState(false);
  const [images, setImages] = useState<MedicineImage[]>([]);
  const [pendingFiles, setPendingFiles] = useState<PendingImage[]>([]);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const [pendingDefaultId, setPendingDefaultId] = useState<string | null>(null);
  
  const latestRequestRef = useRef(0);
  const latestSpecificationRequestRef = useRef(0);
  const [form] = Form.useForm();
  /** Liên kết danh mục quốc gia của thuốc đang sửa/tạo (id gửi lên server) và thông tin để hiển thị. */
  const [nationalDrugId, setNationalDrugId] = useState<string | null>(null);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [nationalDrug, setNationalDrug] = useState<NationalDrugView | null>(null);
  const hydrated = useHydrated();
  const confirm = useConfirm();

  const unitBaseValue = Form.useWatch("unitBase", form);
  const medicineTypeValue = Form.useWatch("medicineType", form);

  async function load(targetPage = page) {
    const requestId = ++latestRequestRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ active, page: String(targetPage), pageSize: "10" });
      if (submittedSearch.trim()) params.set("search", submittedSearch.trim());
      if (onlyGaps) params.set("nationalGaps", "1");
      const response = await fetch(`/api/medicines?${params}`);
      if (requestId !== latestRequestRef.current) return;
      if (response.status === 401) { router.push("/login"); return; }
      const body = await response.json() as { items?: Medicine[]; page?: number; total?: number; totalPages?: number; nationalGapCount?: number; error?: { message?: string } };
      if (!response.ok) setListError(body.error?.message ?? "Không thể tải danh mục thuốc.");
      else {
        const resolvedTotalPages = Math.max(1, body.totalPages ?? 1);
        if (targetPage > resolvedTotalPages) { await load(resolvedTotalPages); return; }
        setItems(body.items ?? []); setPage(Math.min(body.page ?? targetPage, resolvedTotalPages)); setTotal(body.total ?? 0); setGapCount(body.nationalGapCount ?? 0); setListError("");
      }
    } catch { setListError("Không thể kết nối để tải danh mục thuốc."); }
    finally { if (requestId === latestRequestRef.current) setLoading(false); }
  }

  // Thanh tìm kiếm chung (icon cạnh chuông): từ khóa theo tên thuốc, bộ lọc trạng thái dùng; chọn cả hai trạng thái = tất cả.
  const searchConfig = useMemo<SearchConfig>(() => ({
    placeholder: "Tên, mã thuốc hoặc barcode",
    groups: [{ key: "active", options: [{ value: "active", label: "Đang dùng" }, { value: "inactive", label: "Ngừng dùng" }] }],
    state: { query: submittedSearch, filters: { active: active === "all" ? [] : [active] } },
    onChange: (next) => {
      const picked = next.filters.active ?? [];
      setSubmittedSearch(next.query);
      setActive(picked.length === 1 ? picked[0] : "all");
    },
  }), [active, submittedSearch]);
  usePageSearch(searchConfig);

  // Trigger load when search/active changes
  useEffect(() => { load(1); }, [submittedSearch, active, onlyGaps]); // eslint-disable-line react-hooks/exhaustive-deps

  function openCreate() { 
    setEditingId(null); 
    setImages([]); setPendingFiles([]); setPendingDeleteIds([]); setPendingDefaultId(null);
    setSpecifications([]); 
    setNationalDrugId(null); setNationalDrug(null); setEditingCode(null);
    form.resetFields();
    form.setFieldsValue({ medicineType: "Thuốc uống", unitBase: "Hộp", conversionUnit: 1, purchasePrice: 0, price: 0, reorderThreshold: 0, prescriptionGroup: "c", storageCondition: "NORMAL" });
    setSaleTouched(false); 
    setError(""); 
    formNav.setActive("general"); setModalOpen(true);
  }

  async function loadSpecifications(id: string) { 
    const requestId = ++latestSpecificationRequestRef.current; 
    try { 
      const response = await fetch(`/api/medicines/specifications?medicineId=${encodeURIComponent(id)}`); 
      const body = await response.json() as { items?: MedicineSpecification[] }; 
      if (requestId === latestSpecificationRequestRef.current && response.ok) setSpecifications(body.items ?? []); 
    } catch { if (requestId === latestSpecificationRequestRef.current) setSpecifications([]); } 
  }

  function edit(item: Medicine) { 
    setEditingId(item.id); 
    setPendingFiles([]); setPendingDeleteIds([]); setPendingDefaultId(null);
    void loadImages(item.id);
    void loadSpecifications(item.id); 
    setNationalDrugId(item.nationalDrugId ?? null); setNationalDrug(null); setEditingCode(item.code);
    if (item.nationalDrugId) void loadNationalDrug(item.nationalDrugId);
    form.setFieldsValue({ 
      barcode: item.barcode ?? "", 
      name: item.name, 
      medicineType: item.medicineType, 
      unitBase: item.unitBase, 
      description: item.description ?? "", 
      price: item.price, 
      purchasePrice: item.purchasePrice, 
      conversionUnit: item.conversionUnit, 
      reorderThreshold: item.reorderThreshold,
      registrationNumber: item.registrationNumber ?? "", activeIngredient: item.activeIngredient ?? "", strength: item.strength ?? "", dosageForm: item.dosageForm ?? "",
      prescriptionGroup: item.prescriptionGroup ?? "c", prescribingUnit: item.prescribingUnit ?? "", administrationRoute: item.administrationRoute ?? "", storageCondition: item.storageCondition ?? "NORMAL",
    }); 
    setSaleTouched(true); 
    setError(""); 
    formNav.setActive("general"); setModalOpen(true);
  }

  async function loadNationalDrug(id: string) {
    try {
      const response = await fetch(`/api/catalogs/national-drugs/${id}`);
      if (response.ok) setNationalDrug((await response.json() as { drug: NationalDrugView }).drug);
    } catch { /* chỉ là thông tin tham khảo */ }
  }

  /** Điền sẵn từ thuốc chuẩn. Quy cách (đơn vị, quy đổi) chỉ gợi ý khi tạo mới: đổi quy cách thuốc đã có sinh lịch sử quy cách. */
  function pickNationalDrug(drug: NationalDrugView) {
    setNationalDrugId(drug.id); setNationalDrug(drug);
    form.setFieldsValue({
      name: drug.name, registrationNumber: drug.registrationNumber ?? "", activeIngredient: drug.activeIngredient ?? "",
      strength: drug.strength ?? "", dosageForm: drug.dosageForm ?? "",
      ...(!editingId && drug.suggestion ? { unitBase: drug.suggestion.unitBase, conversionUnit: drug.suggestion.conversionUnit } : {}),
    });
    if (!editingId && drug.suggestion) handlePurchasePriceChange(form.getFieldValue("purchasePrice"));
  }

  function clearPendingPreviews() { pendingFiles.forEach((pending) => URL.revokeObjectURL(pending.previewUrl)); }
  function resetForm() { clearPendingPreviews(); setEditingId(null); setImages([]); setPendingFiles([]); setPendingDeleteIds([]); setPendingDefaultId(null); form.resetFields(); setSaleTouched(false); setModalOpen(false); }

  async function loadImages(id: string) {
    const response = await fetch(`/api/medicines/${id}/images`);
    if (response.ok) setImages((await response.json() as { items?: MedicineImage[] }).items ?? []);
  }

  function handlePurchasePriceChange(value: number | null) {
    if (!value) value = 0;
    if (!saleTouched) {
      const conversionUnit = Number(form.getFieldValue("conversionUnit")) || 1;
      form.setFieldValue("price", calculateDefaultSalePrice(value, conversionUnit));
    }
  }

  async function submit() {
    try {
      const values = await form.validateFields();
      const price = Number(values.price);
      const purchasePrice = Number(values.purchasePrice);
      const conversionUnit = Number(values.conversionUnit);
      if (price < purchasePrice / conversionUnit) { setError("Giá bán không được thấp hơn giá mua."); return; }
      setSaving(true); setError("");
      const payload = {
        barcode: values.barcode || null,
        name: values.name,
        medicineType: values.medicineType,
        unitBase: values.unitBase,
        description: values.description || null,
        price,
        purchasePrice,
        conversionUnit,
        reorderThreshold: Number(values.reorderThreshold),
        nationalDrugId,
        registrationNumber: values.registrationNumber ? normalizeRegistrationNumber(values.registrationNumber) : null,
        activeIngredient: values.activeIngredient || null, strength: values.strength || null, dosageForm: values.dosageForm || null,
        prescriptionGroup: values.prescriptionGroup ?? "c", prescribingUnit: values.prescribingUnit || null, administrationRoute: values.administrationRoute || null, storageCondition: values.storageCondition ?? "NORMAL",
      };
      
      const response = await fetch("/api/medicines", { method: editingId ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(editingId ? { ...payload, id: editingId } : payload) });
      const body = await response.json() as { item?: { id?: string }; error?: { message?: string } };
      if (!response.ok) setError(body.error?.message ?? "Không thể lưu thuốc.");
      else {
        const savedId = editingId ?? body.item?.id;
        if (savedId) {
          for (const pending of pendingFiles) { const data = new FormData(); data.append("image", pending.file); const upload = await fetch(`/api/medicines/${savedId}/images`, { method: "POST", body: data }); if (!upload.ok) throw new Error("Không thể lưu một hoặc nhiều ảnh thuốc."); }
          for (const imageId of pendingDeleteIds) await fetch(`/api/medicines/${savedId}/images/${imageId}`, { method: "DELETE" });
          if (pendingDefaultId) await fetch(`/api/medicines/${savedId}/images/${pendingDefaultId}`, { method: "PATCH" });
        }
        resetForm(); await load();
      }
    } catch (e) {
      if (e instanceof Error) setError(e.message);
    } finally { setSaving(false); }
  }

  async function deactivate(item: Medicine) {
    if (!await confirm({ title: "Ngừng sử dụng thuốc?", content: `Thuốc "${item.name}" sẽ được giữ trong lịch sử nhưng không còn dùng cho nghiệp vụ mới.`, okText: "Ngừng sử dụng", cancelText: "Hủy", danger: true })) return;
    try {
      const response = await fetch("/api/medicines", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: item.id, active: false }) });
      if (!response.ok) { const body = await response.json() as { error?: { message?: string } }; setListError(body.error?.message ?? "Không thể ngừng sử dụng thuốc."); return; }
      await load();
    } catch { setListError("Không thể kết nối để ngừng sử dụng thuốc."); }
  }

  async function activate(item: Medicine) {
    try {
      const response = await fetch("/api/medicines", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: item.id, active: true }) });
      if (!response.ok) { const body = await response.json() as { error?: { message?: string } }; setListError(body.error?.message ?? "Không thể kích hoạt lại thuốc."); return; }
      await load();
    } catch { setListError("Không thể kết nối để kích hoạt lại thuốc."); }
  }

  async function assignTempRegistration() {
    if (!await confirm({ title: "Gán mã đăng ký tạm?", content: "Thuốc chưa có số đăng ký sẽ nhận mã TAM-xxxxxxxx để chạy thử. Phải thay bằng số thật trước khi gửi lên hệ thống quốc gia.", okText: "Gán mã tạm", cancelText: "Hủy" })) return;
    setListError("");
    const response = await fetch("/api/medicines/national-data/temp-registration", { method: "POST" }).catch(() => null);
    const body = await response?.json().catch(() => null) as { item?: { assigned: number }; error?: { message?: string } } | null;
    if (!response?.ok || !body?.item) { setListError(body?.error?.message ?? "Không thể gán mã tạm."); return; }
    setImportReport({ updated: body.item.assigned, unchanged: 0, notFound: [], errors: [] });
    await load(1);
  }

  async function importNationalData(file: File) {
    setImporting(true); setListError(""); setImportReport(null);
    const data = new FormData();
    data.append("file", file);
    const response = await fetch("/api/medicines/national-data/import", { method: "POST", body: data }).catch(() => null);
    setImporting(false);
    if (importInput.current) importInput.current.value = "";
    const body = await response?.json().catch(() => null) as { item?: { updated: number; unchanged: number; notFound: string[]; errors: string[] }; error?: { message?: string } } | null;
    if (!response?.ok || !body?.item) { setListError(body?.error?.message ?? "Không thể nhập dữ liệu thuốc."); return; }
    setImportReport(body.item);
    await load(1);
  }

  async function uploadImage(file: File) { if (!editingId) return; if (pendingFiles.length + images.length - pendingDeleteIds.length >= 4) throw new Error("Mỗi thuốc chỉ được tối đa 4 ảnh."); setPendingFiles((current) => [...current, { file, previewUrl: URL.createObjectURL(file) }]); }

  async function deleteImage(imageId: string) { if (!await confirm({ title: "Xóa ảnh thuốc?", content: "Ảnh sẽ được xóa khi bạn bấm Lưu thuốc.", okText: "Xóa", cancelText: "Hủy", danger: true })) return; setPendingDeleteIds((current) => [...current, imageId]); }
  function setDefaultImage(imageId: string) { setPendingDefaultId(imageId); }

  const columns = [
    { title: "Ảnh", width: 64, render: (_: unknown, r: Medicine) => r.imageKey ? <Image width={36} height={36} style={{ objectFit: "cover", borderRadius: 6 }} src={`/api/medicines/${r.id}/image?size=thumb`} preview={{ src: `/api/medicines/${r.id}/image` }} alt={`Ảnh ${r.name}`} /> : <Text type="secondary">—</Text> },
    { title: "Mã thuốc", width: 140, render: (_: unknown, r: Medicine) => <span className="cell-stack"><Text strong>{r.code}</Text>{r.barcode && <Text type="secondary" style={{ fontSize: 12 }}>{r.barcode}</Text>}</span> },
    { title: "Tên thuốc", width: 220, render: (_: unknown, r: Medicine) => <div className="medicine-name-cell"><Text strong>{r.name}</Text>{r.description && <Text type="secondary" className="medicine-description">{r.description}</Text>}</div> },
    { title: "Loại", dataIndex: "medicineType", width: 130 },
    { title: "Đơn thuốc quốc gia", width: 160, render: (_: unknown, r: Medicine) => {
      if (r.medicineType === "Dụng cụ y tế") return <Text type="secondary">Không áp dụng</Text>;
      const gaps = medicineNationalGaps({ medicineType: r.medicineType, registrationNumber: r.registrationNumber ?? null, activeIngredient: r.activeIngredient ?? null, prescribingUnit: r.prescribingUnit ?? null });
      return gaps.length === 0
        ? <span className="cell-stack"><Tag color="green" style={{ width: "fit-content", marginInlineEnd: 0 }}>Đủ dữ liệu</Tag><Text type="secondary" style={{ fontSize: 12 }}>SĐK {r.registrationNumber}</Text></span>
        : <Tooltip title={`Thiếu: ${gaps.join(", ")}`}><Tag color="warning" style={{ marginInlineEnd: 0 }}>Thiếu {gaps.length} mục</Tag></Tooltip>;
    } },
    { title: "Đơn vị", dataIndex: "unitBase", width: 100 },
    { title: "Ngưỡng tồn", dataIndex: "reorderThreshold", width: 110, align: "right" as const },
    { title: "Trạng thái", dataIndex: "active", width: 90, align: "center" as const, render: (active: boolean) => (
      <Tooltip title={active ? "Đang dùng" : "Ngừng dùng"}>
        {active ? <CheckCircleOutlined style={{ color: "var(--accent)", fontSize: 16 }} /> : <StopOutlined style={{ color: "var(--danger)", fontSize: 16 }} />}
      </Tooltip>
    ) },
    { title: "Thao tác", width: 120, align: "center" as const, render: (_: unknown, r: Medicine) => (
      <Space>
        <Tooltip title="Sửa thuốc">
          <Button type="text" icon={<EditOutlined />} onClick={() => edit(r)} aria-label={`Sửa thuốc ${r.name}`} />
        </Tooltip>
        {r.active
          ? <Tooltip title="Ngừng dùng thuốc">
              <Button type="text" danger icon={<StopOutlined />} onClick={() => void deactivate(r)} aria-label={`Ngừng dùng thuốc ${r.name}`} />
            </Tooltip>
          : <Tooltip title="Kích hoạt lại thuốc">
              <Button type="text" icon={<CheckCircleOutlined style={{ color: "var(--accent)" }} />} onClick={() => void activate(r)} aria-label={`Kích hoạt lại thuốc ${r.name}`} />
            </Tooltip>}
      </Space>
    ) }
  ];

  const specColumns = [
    { title: "Barcode", dataIndex: "barcode", render: (v: string) => v || <Text type="secondary">Không có</Text> },
    { title: "Quy cách", render: (_: unknown, r: MedicineSpecification) => `${r.unitBase} × ${r.conversionUnit}` },
    { title: "Hiệu lực", render: (_: unknown, r: MedicineSpecification) => `${dayjs(r.effectiveFrom).format("DD/MM/YYYY")} – ${r.effectiveTo ? dayjs(r.effectiveTo).format("DD/MM/YYYY") : "Đang hiệu lực"}` }
  ];

  return (
    <div className="medicine-catalog-page">
      {listError && <Alert type="error" title={listError} showIcon closable onClose={() => setListError("")} style={{ marginBottom: 0 }} />}
      
      {importReport && (
        <Alert
          type={importReport.errors.length > 0 || importReport.notFound.length > 0 ? "warning" : "success"} showIcon closable onClose={() => setImportReport(null)}
          title={`Đã cập nhật ${importReport.updated} thuốc, ${importReport.unchanged} thuốc không đổi, ${importReport.notFound.length} dòng không tìm thấy thuốc, ${importReport.errors.length} dòng lỗi.`}
          description={[...importReport.errors, ...importReport.notFound.map((line) => `Không tìm thấy: ${line}`)].length > 0 ? <div>{[...importReport.errors, ...importReport.notFound.map((line) => `Không tìm thấy thuốc - ${line}`)].map((line) => <div key={line}>{line}</div>)}</div> : undefined}
        />
      )}

      <div className="medicine-catalog-panel">
        <Flex align="center" justify="space-between" gap={16} style={{ marginBottom: 12 }} wrap>
          <span style={{ color: "var(--muted)" }}>
            <strong style={{ color: "var(--ink)" }}>{total}</strong> thuốc
            {gapCount > 0 && <> · <a onClick={() => setOnlyGaps((value) => !value)}>{onlyGaps ? "Hiện tất cả" : `${gapCount} thuốc còn thiếu dữ liệu đơn thuốc quốc gia`}</a></>}
          </span>
          <Space>
            <input ref={importInput} type="file" accept=".csv,text/csv" hidden style={{ display: "none" }} onChange={(event) => { const file = event.target.files?.[0]; if (file) void importNationalData(file); }} />
            <Tooltip title="CSV UTF-8 có cột Mã vạch hoặc Tên thuốc kèm Số đăng ký, Hoạt chất, Hàm lượng, Dạng bào chế, Nhóm kê đơn, Đơn vị kê đơn, Đường dùng"><Button icon={<UploadOutlined />} loading={importing} disabled={!can("catalog.manage")} onClick={() => importInput.current?.click()}>Nhập dữ liệu đơn thuốc quốc gia</Button></Tooltip>
            <Tooltip title="Chỉ để chạy thử luồng"><Button disabled={!can("catalog.manage")} onClick={() => void assignTempRegistration()}>Gán mã tạm</Button></Tooltip>
            <Button icon={<UploadOutlined />} onClick={() => setCatalogImportOpen(true)} disabled={!can("catalog.manage") || !can("stock.cost.view")} title={can("catalog.manage") && can("stock.cost.view") ? "Thêm hoặc cập nhật thuốc từ file .xlsx hoặc .csv" : READ_ONLY_HINT}>Nhập Excel</Button>
            <button type="button" className="gcal-pill gcal-pill-primary gcal-create" onClick={openCreate} disabled={!can("catalog.manage")} title={can("catalog.manage") ? undefined : READ_ONLY_HINT}><PlusOutlined /> Thêm mới</button>
          </Space>
        </Flex>

        <ClinicTable
          dataSource={items}
          rowKey="id"
          loading={loading}
          size="small"
          className="medicine-catalog-table list-table"
          pagination={{ current: page, pageSize: 10, total, onChange: (p) => load(p), showSizeChanger: false, placement: ["bottomCenter"] }}
          columns={columns}
          scroll={{ x: 1220 }}
        />
      </div>

      <RecordImportDialog kind="medicines" title="Danh mục thuốc" open={catalogImportOpen} onClose={() => setCatalogImportOpen(false)} onImported={() => void load(1)} />
      {hydrated && <Modal open={modalOpen} title={<ModalTitle icon={editingId ? <EditOutlined /> : <PlusOutlined />}>{editingId ? "Sửa thông tin thuốc" : "Thêm thuốc vào danh mục"}</ModalTitle>} onCancel={resetForm} onOk={submit} confirmLoading={saving} okText={editingId ? "Lưu thay đổi" : "Thêm thuốc"} width="min(720px, calc(100vw - 32px))" centered destroyOnHidden forceRender>
        {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}
        
        <SectionTabs nav={formNav} items={[{ key: "general", label: "Thông tin chung" }, ...(medicineTypeValue !== "Dụng cụ y tế" ? [{ key: "national", label: "Đơn thuốc quốc gia" }] : []), { key: "price", label: "Giá và kho" }]} />
        <SectionScroll nav={formNav}>
        <Form form={form} layout="horizontal" variant="underlined" labelCol={{ flex: "190px" }} labelAlign="left" colon={false} className="std-form">
          <SectionAnchor nav={formNav} id="general" title="Thông tin chung" first />
          <Form.Item label="Tra danh mục quốc gia" extra={nationalDrug ? <NationalDrugInfo drug={nationalDrug} onUnlink={() => { setNationalDrugId(null); setNationalDrug(null); }} /> : nationalDrugId ? <Text type="secondary" style={{ fontSize: 12 }}>Đã liên kết danh mục quốc gia.</Text> : "Chọn để điền sẵn tên, số đăng ký, hoạt chất, hàm lượng, dạng bào chế và gợi ý quy cách."}>
            <NationalDrugSearch onPick={pickNationalDrug} />
          </Form.Item>
          <Form.Item label="Mã thuốc" extra={editingId ? undefined : "Hệ thống tự cấp khi lưu, không sửa được sau đó."}><Text strong={Boolean(editingCode)} type={editingCode ? undefined : "secondary"}>{editingCode ?? "Tự cấp (T00001…)"}</Text></Form.Item>
          <Form.Item name="barcode" label="Barcode"><Input placeholder="Quét barcode hoặc nhập tay" maxLength={100} /></Form.Item>
          <Form.Item name="name" label="Tên thuốc" rules={[{ required: true, message: "Nhập tên thuốc" }]}><Input maxLength={200} /></Form.Item>
          <Form.Item name="medicineType" label="Loại" rules={[{ required: true }]}>
            <Select>
              <Select.Option value="Thuốc uống">Thuốc uống</Select.Option>
              <Select.Option value="Thuốc tiêm">Thuốc tiêm</Select.Option>
              <Select.Option value="Dụng cụ y tế">Dụng cụ y tế</Select.Option>
            </Select>
          </Form.Item>
          <Form.Item
            name="unitBase" label="Đơn vị cơ sở"
            rules={[{ required: true, message: "Chọn đơn vị cơ sở" }, { validator: (_: unknown, value?: string) => (!value || (MEDICINE_BASE_UNIT_LABELS as readonly string[]).includes(value) ? Promise.resolve() : Promise.reject(new Error("Chọn một đơn vị trong danh sách gợi ý."))) }]}
          >
            <AutoComplete options={MEDICINE_BASE_UNIT_LABELS.map((unit) => ({ value: unit }))} maxLength={20} onChange={(val) => { if (val === SINGLE_BASE_UNIT) form.setFieldValue("conversionUnit", 1); }} />
          </Form.Item>
          <Form.Item name="conversionUnit" label="Đơn vị quy đổi" rules={[{ required: true }]}>
            <InputNumber min={1} step={1} disabled={unitBaseValue === SINGLE_BASE_UNIT} style={{ width: "100%" }} onChange={() => handlePurchasePriceChange(form.getFieldValue("purchasePrice"))} />
          </Form.Item>
          <Form.Item name="description" label="Hoạt chất / Mô tả"><TextArea rows={2} maxLength={2000} /></Form.Item>

          {medicineTypeValue !== "Dụng cụ y tế" && (
            <>
              <SectionAnchor nav={formNav} id="national" title="Đơn thuốc quốc gia" />
              <Form.Item
                name="registrationNumber" label="Số đăng ký lưu hành" normalize={(value?: string) => value ? normalizeRegistrationNumber(value) : value}
                extra={<a href={REGISTRATION_LOOKUP_URL} target="_blank" rel="noopener noreferrer">Tra cứu tại Cục Quản lý Dược</a>}
                rules={[{ validator: (_: unknown, value?: string) => (!value || isValidRegistrationNumber(value) ? Promise.resolve() : Promise.reject(new Error("3 đến 20 ký tự chữ, số hoặc dấu gạch."))) }]}
              ><Input maxLength={20} /></Form.Item>
              <Form.Item name="activeIngredient" label="Hoạt chất"><Input maxLength={500} /></Form.Item>
              <Form.Item name="strength" label="Hàm lượng"><Input maxLength={100} placeholder="Ví dụ: 500mg" /></Form.Item>
              <Form.Item name="dosageForm" label="Dạng bào chế"><Input maxLength={100} placeholder="Ví dụ: Viên nén" /></Form.Item>
              <Form.Item name="prescriptionGroup" label="Nhóm kê đơn" initialValue="c"><Select options={PRESCRIPTION_GROUPS.map((group) => ({ value: group, label: `${group} - ${PRESCRIPTION_GROUP_LABEL[group]}` }))} /></Form.Item>
              <Form.Item name="prescribingUnit" label="Đơn vị kê đơn"><AutoComplete options={PRESCRIBING_UNIT_SUGGESTIONS.map((unit) => ({ value: unit }))} maxLength={50} /></Form.Item>
              <Form.Item name="administrationRoute" label="Đường dùng"><AutoComplete options={ADMINISTRATION_ROUTE_SUGGESTIONS.map((route) => ({ value: route }))} maxLength={100} /></Form.Item>
            </>
          )}

          <SectionAnchor nav={formNav} id="price" title="Giá và kho" />
          <Form.Item name="purchasePrice" label={`Giá mua theo ${unitBaseValue || "Hộp"} (VND)`} rules={[{ required: true }]}>
            <InputNumber min={0} step={1000} style={{ width: "100%" }} onChange={(val) => handlePurchasePriceChange(val)} />
          </Form.Item>
          <Form.Item name="price" label="Giá bán theo Cái (VND)" rules={[{ required: true }]}>
            <InputNumber min={0} step={1000} style={{ width: "100%" }} onChange={() => setSaleTouched(true)} />
          </Form.Item>
          <Form.Item name="reorderThreshold" label="Ngưỡng tồn" rules={[{ required: true }]}>
            <InputNumber min={0} step={1} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="storageCondition" label="Điều kiện bảo quản" extra="Quyết định thuốc được nhập vào khu kho nào (GPP).">
            <Select options={STORAGE_CONDITIONS.map((condition) => ({ value: condition, label: CONDITION_INFO[condition].label }))} />
          </Form.Item>
            {editingId && <Form.Item label={`Hình ảnh thuốc (${images.length - pendingDeleteIds.length + pendingFiles.length}/4)`}><Space wrap align="start">{images.filter((image) => !pendingDeleteIds.includes(image.id)).map((image) => <Card key={image.id} size="small" style={{ width: 120 }} styles={{ body: { padding: 8 } }}><Image width={102} height={80} style={{ objectFit: "cover", borderRadius: 6 }} src={image.thumbnailUrl} preview={{ src: image.url }} alt="Ảnh thuốc" /><Flex justify="space-between" align="center" style={{ marginTop: 6 }}><Tooltip title="Đặt làm ảnh mặc định"><Button size="small" type={(pendingDefaultId === image.id || (!pendingDefaultId && image.isDefault)) ? "primary" : "text"} icon={<StarOutlined />} onClick={() => setDefaultImage(image.id)} aria-label="Đặt ảnh mặc định" /></Tooltip><Tooltip title="Xóa ảnh khi lưu"><Button size="small" danger type="text" icon={<DeleteOutlined />} onClick={() => void deleteImage(image.id)} aria-label="Xóa ảnh" /></Tooltip></Flex></Card>)}{pendingFiles.map((pending, index) => <Card key={`${pending.file.name}-${index}`} size="small" style={{ width: 120 }} styles={{ body: { padding: 8 } }}><Image width={102} height={80} style={{ objectFit: "cover", borderRadius: 6 }} preview src={pending.previewUrl} alt={`Ảnh mới ${pending.file.name}`} /><Text ellipsis style={{ display: "block", marginTop: 4 }}>{pending.file.name}</Text><Text type="secondary" style={{ fontSize: 11 }}>Chờ lưu</Text></Card>)}{images.length - pendingDeleteIds.length + pendingFiles.length < 4 && <Upload accept="image/jpeg,image/png,image/webp" showUploadList={false} beforeUpload={(file) => { void uploadImage(file as File).catch((uploadError: Error) => setError(uploadError.message)); return false; }}><Button icon={<PlusOutlined />}>Thêm ảnh</Button></Upload>}</Space><Text type="secondary" style={{ display: "block", marginTop: 6 }}>Thay đổi ảnh chỉ được lưu khi bấm “Lưu thuốc”. Tối đa 4 ảnh · JPG, PNG, WebP · mỗi ảnh tối đa 5 MB</Text></Form.Item>}

          {editingId && specifications.length > 0 && (
            <><h3 className="std-section">Lịch sử quy cách</h3>
              <ClinicTable dataSource={specifications} rowKey="id" size="small" columns={specColumns} pagination={false} scroll={{ x: 520 }} />
            </>
          )}
        </Form>
        </SectionScroll>
      </Modal>}
    </div>
  );
}
