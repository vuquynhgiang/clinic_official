"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Checkbox, DatePicker, Dropdown, Empty, Flex, Form, Input, InputNumber, Modal, Select, Space, Spin, Tag, Tooltip, Typography, Upload } from "antd";
import { CheckOutlined, DownOutlined, FileImageOutlined, PlusOutlined, ReloadOutlined, SaveOutlined, UploadOutlined } from "@ant-design/icons";
import { Group, Panel, Separator } from "react-resizable-panels";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";
import dayjs from "dayjs";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { useConfirm } from "@/app/confirm";
import { generateUUID } from "@/app/uuid";
import { clinicToday } from "@/shared/clinic-date";
import { defaultSalePrice, guessPackSize, toBaseUnitLine } from "@/shared/ocr-receipt-line";

const { Text } = Typography;

type MedicineOption = { id: string; name: string; unitBase: "Hộp" | "Cái"; conversionUnit: number; purchasePrice: number; price: number };
type LocationOption = { id: string; code: string; level: number };
type MatchState = "high" | "review" | "confirmed" | "none";
type Warning = "AMOUNT_MISMATCH" | "LOT_QUANTITY_MISMATCH" | "MISSING_LOT" | "MISSING_EXPIRY" | "EXPIRED" | "NEEDS_REVIEW";

type ProposalLine = {
  key: string; rawProductName: string; lotNumber: string; expiryDate: string | null; quantity: number; purchasePrice: number; listPrice: number;
  included: boolean; skipReason: "NOT_DELIVERED" | "ZERO_PRICE" | null; warnings: Warning[];
  match: { medicineId: string; score: number; confidence: "high" | "review" } | null;
};
type Strategy = "auto" | "accurate" | "internal";
type Proposal = { engine: string; fallbacks: { engine: string; reason: string }[]; strategy: Strategy; providerName: string | null; invoiceDate: string | null; subtotal: number; voucherAmount: number; lines: ProposalLine[] };

type Row = {
  key: string; rawProductName: string; medicineId: string | null; matchState: MatchState; lotNumber: string; expiryDate: string;
  invoiceQuantity: number; invoicePrice: number; listPrice: number; included: boolean; skipReason: ProposalLine["skipReason"]; warnings: Warning[];
};

const warningText: Record<Warning, string> = {
  AMOUNT_MISMATCH: "Đơn giá × SL lệch thành tiền",
  LOT_QUANTITY_MISMATCH: "Tổng SL các lô lệch số đã giao",
  MISSING_LOT: "Thiếu số lô",
  MISSING_EXPIRY: "Thiếu/sai HSD",
  EXPIRED: "Đã hết hạn",
  NEEDS_REVIEW: "OCR chưa chắc chắn, kiểm tra lại với ảnh",
};
const skipText = { NOT_DELIVERED: "Chưa giao", ZERO_PRICE: "Giá 0 (không phải hàng nhập)" } as const;

const formatVnd = (value: number) => new Intl.NumberFormat("vi-VN").format(value);

function toRow(line: ProposalLine): Row {
  return {
    key: line.key, rawProductName: line.rawProductName, medicineId: line.match?.medicineId ?? null,
    matchState: line.match ? line.match.confidence : "none", lotNumber: line.lotNumber, expiryDate: line.expiryDate ?? "",
    invoiceQuantity: line.quantity, invoicePrice: line.purchasePrice, listPrice: line.listPrice || line.purchasePrice, included: line.included, skipReason: line.skipReason, warnings: line.warnings,
  };
}

export default function OcrReceiptWorkspace({ locations, medicines: initialMedicines }: { locations: LocationOption[]; medicines: MedicineOption[] }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [medicines, setMedicines] = useState(initialMedicines);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [voucher, setVoucher] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [receiptDate, setReceiptDate] = useState(clinicToday());
  const [locationId, setLocationId] = useState(locations[0]?.id ?? "");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [creatingFor, setCreatingFor] = useState<Row | null>(null);
  const idempotencyKeyRef = useRef<string | null>(null);
  const imageFileRef = useRef<File | null>(null);

  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl); }, [imageUrl]);

  const medicineById = useMemo(() => new Map(medicines.map((medicine) => [medicine.id, medicine])), [medicines]);

  function updateRow(key: string, changes: Partial<Row>) {
    setDirty(true);
    setRows((current) => current.map((row) => row.key === key ? { ...row, ...changes } : row));
  }

  function chooseMedicine(key: string, medicineId: string) { updateRow(key, { medicineId, matchState: "confirmed" }); }

  /** Gửi ảnh đi đọc. `strategy`: auto (mặc định), accurate (đọc lại bằng model mạnh hơn), internal (qwen nội bộ). */
  async function readInvoice(file: File, strategy: Strategy) {
    setLoading(true); setError(""); setProposal(null); setRows([]); setDirty(false);
    idempotencyKeyRef.current = null;
    const body = new FormData();
    body.append("image", file);
    body.append("strategy", strategy);
    try {
      const response = await fetch("/api/inventory/receipts/ocr-parse", { method: "POST", body });
      const result = await response.json().catch(() => null) as { proposal?: Proposal; error?: { message?: string } } | null;
      if (!response.ok || !result?.proposal) { setError(result?.error?.message ?? "Không thể đọc hóa đơn từ ảnh."); return; }
      setProposal(result.proposal);
      setRows(result.proposal.lines.map(toRow));
      setVoucher(result.proposal.voucherAmount ?? 0);
      idempotencyKeyRef.current = generateUUID();
    } catch { setError("Không thể kết nối tới máy chủ."); } finally { setLoading(false); }
  }

  async function handleUpload(file: File) {
    imageFileRef.current = file;
    setImageUrl(URL.createObjectURL(file));
    await readInvoice(file, "auto");
    return false;
  }

  async function retry(strategy: Strategy) {
    const file = imageFileRef.current;
    if (!file || loading) return;
    if (dirty && !await confirm({ title: "Đọc lại hóa đơn?", content: "Kết quả mới sẽ thay thế các chỉnh sửa bạn đã nhập trên bảng.", okText: "Đọc lại", cancelText: "Giữ nguyên", danger: true })) return;
    await readInvoice(file, strategy);
  }

  // Dòng đã quy đổi từ đơn vị bán trên hóa đơn sang Cái, đúng đơn vị phiếu nhập.
  function resolved(row: Row) {
    const medicine = row.medicineId ? medicineById.get(row.medicineId) : undefined;
    if (!medicine) return null;
    const base = toBaseUnitLine(row.invoiceQuantity, row.invoicePrice, medicine.conversionUnit);
    return { medicine, ...base, salePrice: defaultSalePrice(medicine.price, base.purchasePrice) };
  }

  const included = useMemo(() => rows.filter((row) => row.included), [rows]);
  const problems = useMemo(() => {
    const result: string[] = [];
    const seen = new Set<string>();
    for (const row of included) {
      if (!row.medicineId) result.push(`"${row.rawProductName}" chưa chọn thuốc`);
      else if (row.matchState === "review") result.push(`"${row.rawProductName}" cần xác nhận thuốc khớp`);
      if (!row.lotNumber.trim()) result.push(`"${row.rawProductName}" thiếu số lô`);
      if (!row.expiryDate) result.push(`"${row.rawProductName}" thiếu hạn dùng`);
      else if (row.expiryDate < receiptDate) result.push(`"${row.rawProductName}" hạn dùng trước ngày nhập`);
      if (row.invoiceQuantity < 1) result.push(`"${row.rawProductName}" số lượng phải từ 1`);
      const dedupeKey = `${row.medicineId}:${row.lotNumber.trim()}:${row.expiryDate}`;
      if (row.medicineId && seen.has(dedupeKey)) result.push(`"${row.rawProductName}" trùng thuốc + lô + HSD với dòng khác`);
      seen.add(dedupeKey);
    }
    if (included.length === 0 && rows.length > 0) result.push("Chưa chọn dòng nào để nhập");
    return result;
  }, [included, rows.length, receiptDate]);

  // Đối chiếu tiền với hóa đơn giấy: thành tiền từng dòng = đơn giá in trên hóa đơn × số lượng (đúng cột "Thành tiền").
  const totals = useMemo(() => {
    const subtotal = included.reduce((sum, row) => sum + row.invoiceQuantity * row.listPrice, 0);
    const discounted = included.reduce((sum, row) => sum + row.invoiceQuantity * row.invoicePrice, 0);
    return { subtotal, discounted, payable: subtotal - voucher };
  }, [included, voucher]);

  // Gợi ý đọc lại khi kết quả lệch nhiều so với hóa đơn: tạm tính lệch quá 2% số OCR đọc trên hóa đơn,
  // hoặc từ 30% số dòng nhập (tối thiểu 2 dòng) bị cảnh báo số liệu.
  const retryHint = useMemo(() => {
    if (!proposal || rows.length === 0) return null;
    const reasons: string[] = [];
    if (proposal.subtotal > 0 && Math.abs(totals.subtotal - proposal.subtotal) / proposal.subtotal > 0.02) {
      reasons.push(`tạm tính hệ thống tính lệch ${formatVnd(Math.abs(totals.subtotal - proposal.subtotal))} ₫ so với tạm tính trên hóa đơn (bỏ qua nếu ảnh chỉ là một trang của hóa đơn nhiều trang)`);
    }
    const warned = included.filter((row) => row.warnings.some((warning) => warning === "AMOUNT_MISMATCH" || warning === "LOT_QUANTITY_MISMATCH" || warning === "NEEDS_REVIEW")).length;
    if (warned >= 2 && warned >= included.length * 0.3) reasons.push(`${warned}/${included.length} dòng bị cảnh báo lệch số liệu`);
    return reasons.length > 0 ? reasons : null;
  }, [proposal, rows.length, included, totals.subtotal]);

  async function submit() {
    if (submitting || problems.length > 0 || !proposal) return;
    setSubmitting(true); setError("");
    const lines = included.flatMap((row) => {
      const line = resolved(row);
      return line ? [{ medicineId: line.medicine.id, lotNumber: row.lotNumber.trim(), expiredDate: row.expiryDate, quantity: line.quantity, purchasePrice: line.purchasePrice, salePrice: line.salePrice }] : [];
    });
    const notes = `Nhập từ ảnh hóa đơn${proposal.providerName ? ` ${proposal.providerName}` : ""} (OCR). Tạm tính ${formatVnd(totals.subtotal)}đ, voucher ${formatVnd(voucher)}đ, thanh toán ${formatVnd(totals.payable)}đ.`;
    const result = await apiFetch("/api/inventory/receipts", { body: { receiptDate, locationId, notes, lines }, idempotencyKey: idempotencyKeyRef.current ?? undefined });
    if (!result.ok) { setSubmitting(false); setError(apiErrorMessage(result, "Không thể tạo phiếu nhập kho.")); return; }
    // Lưu ảnh gốc làm chứng từ. Nếu lỗi, bấm tạo lại sẽ replay cùng idempotency key (không tạo phiếu thứ hai) rồi thử tải ảnh lại.
    const receiptId = (result.data as { item?: { id?: string } }).item?.id;
    const image = imageFileRef.current;
    if (receiptId && image) {
      const body = new FormData();
      body.append("file", image);
      const upload = await fetch(`/api/inventory/receipts/${receiptId}/attachments`, { method: "POST", body }).catch(() => null);
      if (!upload?.ok) { setSubmitting(false); setError("Phiếu nhập nháp đã được tạo nhưng chưa lưu được ảnh chứng từ. Bấm \"Tạo phiếu nhập nháp\" lần nữa để thử lại ảnh."); return; }
    }
    router.push("/inventory/receipts");
  }

  const columns = [
    { title: "Nhập", width: 56, align: "center" as const, render: (_: unknown, row: Row) => <Checkbox checked={row.included} onChange={(event) => updateRow(row.key, { included: event.target.checked })} aria-label={`Nhập dòng ${row.rawProductName}`} /> },
    {
      title: "Thuốc (hóa đơn → hệ thống)", width: 320, render: (_: unknown, row: Row) => (
        <Flex vertical gap={4}>
          <Text type="secondary" style={{ fontSize: 12 }}>{row.rawProductName}</Text>
          <Flex gap={4}>
            <Select<string> showSearch={{ optionFilterProp: "label" }} value={row.medicineId ?? undefined} placeholder="Chọn thuốc" style={{ flex: 1, minWidth: 0 }} status={row.included && !row.medicineId ? "error" : undefined}
              options={medicines.map((medicine) => ({ value: medicine.id, label: medicine.name }))} onChange={(value) => chooseMedicine(row.key, value)} />
            {row.matchState === "review" && <Tooltip title="Khớp chưa chắc chắn — bấm để xác nhận"><Button icon={<CheckOutlined />} onClick={() => updateRow(row.key, { matchState: "confirmed" })} aria-label={`Xác nhận thuốc khớp cho ${row.rawProductName}`} /></Tooltip>}
            {!row.medicineId && <Tooltip title="Tạo thuốc mới"><Button icon={<PlusOutlined />} onClick={() => setCreatingFor(row)} aria-label={`Tạo thuốc mới cho ${row.rawProductName}`} /></Tooltip>}
          </Flex>
          <Flex gap={4} wrap>
            {row.skipReason && <Tag>{skipText[row.skipReason]}</Tag>}
            {row.matchState === "review" && <Tag color="warning">Cần kiểm tra khớp</Tag>}
            {row.warnings.map((warning) => <Tag key={warning} color={warning === "EXPIRED" || warning === "MISSING_EXPIRY" ? "error" : "warning"}>{warningText[warning]}</Tag>)}
          </Flex>
        </Flex>
      ),
    },
    { title: "Số lô", width: 120, render: (_: unknown, row: Row) => <Input value={row.lotNumber} status={row.included && !row.lotNumber.trim() ? "error" : undefined} onChange={(event) => updateRow(row.key, { lotNumber: event.target.value })} /> },
    { title: "Hạn dùng", width: 140, render: (_: unknown, row: Row) => <DatePicker value={row.expiryDate ? dayjs(row.expiryDate) : null} format="DD/MM/YYYY" status={row.included && !row.expiryDate ? "error" : undefined} onChange={(date) => updateRow(row.key, { expiryDate: date ? date.format("YYYY-MM-DD") : "" })} style={{ width: "100%" }} /> },
    { title: "SL (đơn vị bán)", width: 110, render: (_: unknown, row: Row) => <InputNumber min={0} value={row.invoiceQuantity} onChange={(value) => updateRow(row.key, { invoiceQuantity: value ?? 0 })} style={{ width: "100%" }} /> },
    { title: "Đơn giá HĐ", width: 130, render: (_: unknown, row: Row) => <InputNumber min={0} step={1000} value={row.listPrice} onChange={(value) => updateRow(row.key, { listPrice: value ?? 0 })} style={{ width: "100%" }} formatter={(value) => formatVnd(Number(value ?? 0))} parser={(value) => Number((value ?? "").replace(/\D/g, ""))} /> },
    { title: "Giá sau CK (giá mua)", width: 140, render: (_: unknown, row: Row) => <InputNumber min={0} step={1000} value={row.invoicePrice} onChange={(value) => updateRow(row.key, { invoicePrice: value ?? 0 })} style={{ width: "100%" }} formatter={(value) => formatVnd(Number(value ?? 0))} parser={(value) => Number((value ?? "").replace(/\D/g, ""))} /> },
    { title: "Thành tiền", width: 120, align: "right" as const, render: (_: unknown, row: Row) => <Text strong={row.included} type={row.included ? undefined : "secondary"}>{formatVnd(row.invoiceQuantity * row.listPrice)}</Text> },
    {
      title: "Nhập kho (Cái)", width: 150, render: (_: unknown, row: Row) => {
        const line = resolved(row);
        return line ? <Flex vertical><Text strong>{formatVnd(line.quantity)} Cái</Text><Text type="secondary" style={{ fontSize: 12 }}>{formatVnd(line.purchasePrice)} ₫/Cái · {line.medicine.unitBase} × {line.medicine.conversionUnit}</Text></Flex> : <Text type="secondary">—</Text>;
      },
    },
  ];

  // Màu chỉ đi qua token trong globals.css để giữ parity sáng/tối.
  function rowAccent(row: Row) {
    if (!row.included) return undefined;
    if (row.matchState === "none") return "inset 3px 0 0 var(--danger)";
    if (row.matchState === "review") return "inset 3px 0 0 var(--primary)";
    return undefined;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, height: "calc(100vh - 112px)", minHeight: 520 }}>
      <Flex align="center" justify="space-between" gap={12} wrap>
        <Space wrap>
          <Upload accept="image/jpeg,image/png,image/webp" showUploadList={false} beforeUpload={handleUpload} disabled={loading}>
            <Button icon={<UploadOutlined />} type={proposal ? "default" : "primary"} loading={loading}>{proposal ? "Đổi ảnh hóa đơn" : "Tải ảnh hóa đơn"}</Button>
          </Upload>
          {proposal && <>
            <DatePicker value={dayjs(receiptDate)} format="DD/MM/YYYY" allowClear={false} onChange={(date) => date && setReceiptDate(date.format("YYYY-MM-DD"))} aria-label="Ngày nhập kho" />
            <Select value={locationId} onChange={setLocationId} style={{ width: 130 }} options={locations.map((location) => ({ value: location.id, label: `Tầng ${location.level}` }))} aria-label="Vị trí kệ" />
            {proposal.providerName && <Tag>{proposal.providerName}</Tag>}
            <Tooltip title={proposal.fallbacks.length > 0 ? "Engine ưu tiên bị lỗi nên đã dùng engine dự phòng" : "Engine đã đọc hóa đơn này"}><Tag color={proposal.fallbacks.length > 0 ? "warning" : "default"}>{proposal.engine}</Tag></Tooltip>
            <Tag>{included.length}/{rows.length} dòng nhập</Tag>
          </>}
        </Space>
        <Space>
          {proposal && (
            <Dropdown disabled={loading} menu={{
              items: [
                { key: "accurate", label: "Gemini chính xác hơn (chậm hơn)" },
                { key: "internal", label: "Qwen nội bộ (Tesseract + qwen3)" },
              ],
              onClick: ({ key }) => void retry(key as Strategy),
            }}>
              <Button icon={<ReloadOutlined />}>Đọc lại <DownOutlined /></Button>
            </Dropdown>
          )}
          <Button onClick={() => router.push("/inventory/receipts")}>Quay lại</Button>
          <Tooltip title={problems.length > 0 ? <>{problems.slice(0, 5).map((problem) => <div key={problem}>{problem}</div>)}{problems.length > 5 && <div>… và {problems.length - 5} vấn đề khác</div>}</> : undefined}>
            <span><Button type="primary" icon={<SaveOutlined />} loading={submitting} disabled={!proposal || problems.length > 0 || !locationId} onClick={() => void submit()}>Tạo phiếu nhập nháp</Button></span>
          </Tooltip>
        </Space>
      </Flex>

      {error && <Alert type="error" showIcon title={error} closable={{ onClose: () => setError("") }} />}

      {proposal && proposal.fallbacks.length > 0 && (
        <Alert type="info" showIcon title={`${proposal.fallbacks.map((note) => `${note.engine}: ${note.reason}`).join("; ")}. Đã chuyển sang ${proposal.engine}; kết quả có thể kém chính xác hơn, hãy đối chiếu kỹ.`} />
      )}
      {retryHint && (
        <Alert type="warning" showIcon title="Kết quả có vẻ lệch nhiều so với hóa đơn"
          description={`${retryHint.join("; ")}. Bạn có thể đọc lại.`}
          action={<Space><Button size="small" type="primary" loading={loading} onClick={() => void retry("accurate")}>Đọc lại (Gemini chính xác hơn)</Button><Button size="small" loading={loading} onClick={() => void retry("internal")}>Dùng qwen</Button></Space>} />
      )}

      {proposal && (
        <Flex align="center" gap={20} wrap style={{ border: "1px solid var(--line)", borderRadius: 8, background: "var(--surface)", padding: "8px 14px" }}>
          <Flex vertical>
            <Text type="secondary" style={{ fontSize: 12 }}>Tạm tính ({included.length} dòng nhập)</Text>
            <Text strong>{formatVnd(totals.subtotal)} ₫</Text>
          </Flex>
          <Flex vertical>
            <Text type="secondary" style={{ fontSize: 12 }}>Voucher giảm giá</Text>
            <InputNumber min={0} value={voucher} onChange={(value) => { setDirty(true); setVoucher(value ?? 0); }} style={{ width: 150 }} formatter={(value) => formatVnd(Number(value ?? 0))} parser={(value) => Number((value ?? "").replace(/\D/g, ""))} aria-label="Voucher giảm giá" suffix="₫" />
          </Flex>
          <Flex vertical>
            <Text type="secondary" style={{ fontSize: 12 }}>Tổng thanh toán (tạm tính − voucher)</Text>
            <Text strong style={{ color: "var(--primary)" }}>{formatVnd(totals.payable)} ₫</Text>
          </Flex>
          <Flex vertical>
            <Text type="secondary" style={{ fontSize: 12 }}>Tổng theo giá sau CK (giá nhập vào phiếu)</Text>
            <Text>{formatVnd(totals.discounted)} ₫</Text>
          </Flex>
          {proposal.subtotal > 0 && (
            <Flex vertical>
              <Text type="secondary" style={{ fontSize: 12 }}>Tạm tính OCR đọc được trên hóa đơn</Text>
              <Space size={6}>
                <Text>{formatVnd(proposal.subtotal)} ₫</Text>
                {totals.subtotal === proposal.subtotal ? <Tag color="success">Khớp</Tag> : <Tag color="warning">Lệch {formatVnd(Math.abs(totals.subtotal - proposal.subtotal))} ₫</Tag>}
              </Space>
            </Flex>
          )}
          {Math.abs(totals.payable - totals.discounted) > 0 && (
            <Tooltip title="Tổng thanh toán (tạm tính − voucher) nên bằng tổng theo giá sau chiết khấu nếu voucher chính là phần chiết khấu đã trừ vào từng dòng. Lệch nghĩa là có dòng đọc sai hoặc voucher nhập chưa đúng.">
              <Tag color="warning">Thanh toán lệch giá sau CK {formatVnd(Math.abs(totals.payable - totals.discounted))} ₫</Tag>
            </Tooltip>
          )}
        </Flex>
      )}

      <div style={{ flex: 1, minHeight: 0, border: "1px solid var(--line)", borderRadius: 8, background: "var(--surface)", overflow: "hidden" }}>
        {loading && <Flex vertical align="center" justify="center" gap={12} style={{ height: "100%" }}><Spin size="large" /><Text type="secondary">Đang đọc hóa đơn… (model chạy trên máy nội bộ có thể mất vài phút)</Text></Flex>}
        {!loading && !imageUrl && <Flex align="center" justify="center" style={{ height: "100%" }}><Empty image={<FileImageOutlined style={{ fontSize: 40, color: "var(--muted)" }} />} description="Tải ảnh hóa đơn để hệ thống đề xuất phiếu nhập" /></Flex>}
        {!loading && imageUrl && (
          <Group orientation="horizontal">
            <Panel defaultSize={40} minSize={20}>
              <div style={{ height: "100%", background: "var(--muted-surface)" }}>
                <TransformWrapper minScale={0.5} maxScale={6} centerOnInit>
                  <TransformComponent wrapperStyle={{ width: "100%", height: "100%" }}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- blob URL cục bộ, không qua next/image */}
                    <img src={imageUrl} alt="Ảnh hóa đơn gốc" style={{ maxWidth: "100%", objectFit: "contain" }} />
                  </TransformComponent>
                </TransformWrapper>
              </div>
            </Panel>
            <Separator style={{ width: 6, background: "var(--line)", cursor: "col-resize" }} />
            <Panel defaultSize={60} minSize={30}>
              <div style={{ height: "100%", overflow: "auto" }}>
                <ClinicTable<Row> dataSource={rows} rowKey="key" pagination={false} columns={columns} scroll={{ x: 1150 }}
                  onRow={(row) => ({ style: { opacity: row.included ? 1 : 0.55, boxShadow: rowAccent(row) } })} />
              </div>
            </Panel>
          </Group>
        )}
      </div>

      <CreateMedicineModal row={creatingFor} onClose={() => setCreatingFor(null)} onCreated={(medicine, key) => { setMedicines((current) => [...current, medicine].sort((a, b) => a.name.localeCompare(b.name, "vi"))); chooseMedicine(key, medicine.id); setCreatingFor(null); }} />
    </div>
  );
}

type NewMedicineValues = { name: string; medicineType: "Thuốc uống" | "Thuốc tiêm" | "Dụng cụ y tế"; unitBase: "Hộp" | "Cái"; conversionUnit: number; purchasePrice: number };

/** Tạo thuốc ghi ngay vào danh mục (không ảnh hưởng tồn kho/ledger) để dòng OCR có medicineId. */
function CreateMedicineModal({ row, onClose, onCreated }: { row: Row | null; onClose: () => void; onCreated: (medicine: MedicineOption, rowKey: string) => void }) {
  const [form] = Form.useForm<NewMedicineValues>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!row || saving) return;
    const values = await form.validateFields();
    setSaving(true); setError("");
    const conversionUnit = values.unitBase === "Cái" ? 1 : values.conversionUnit;
    const price = Math.round((values.purchasePrice / conversionUnit) * 1.2);
    const result = await apiFetch<{ item: MedicineOption }>("/api/medicines", { body: { name: values.name.trim(), medicineType: values.medicineType, unitBase: values.unitBase, conversionUnit, purchasePrice: values.purchasePrice, price, reorderThreshold: 0 } });
    setSaving(false);
    if (!result.ok) { setError(apiErrorMessage(result, "Không thể tạo thuốc mới.")); return; }
    onCreated(result.data.item, row.key);
  }

  return (
    <Modal open={row !== null} title={<ModalTitle icon={<PlusOutlined />}>Tạo thuốc mới</ModalTitle>} onCancel={onClose} onOk={() => void save()} okText="Tạo thuốc" confirmLoading={saving} destroyOnHidden mask={{ closable: false }} afterOpenChange={(open) => {
      if (!open || !row) return;
      setError("");
      form.setFieldsValue({ name: row.rawProductName.replace(/\([^)]*\)/g, "").trim(), medicineType: "Thuốc uống", unitBase: "Hộp", conversionUnit: guessPackSize(row.rawProductName) ?? 1, purchasePrice: row.invoicePrice });
    }}>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
      <Form form={form} layout="vertical">
        <Form.Item name="name" label="Tên thuốc" rules={[{ required: true, message: "Nhập tên thuốc" }]}><Input maxLength={200} /></Form.Item>
        <Flex gap={12}>
          <Form.Item name="medicineType" label="Loại" style={{ flex: 1 }}><Select options={["Thuốc uống", "Thuốc tiêm", "Dụng cụ y tế"].map((value) => ({ value }))} /></Form.Item>
          <Form.Item name="unitBase" label="Đơn vị bán" style={{ flex: 1 }}><Select options={[{ value: "Hộp" }, { value: "Cái" }]} /></Form.Item>
        </Flex>
        <Flex gap={12}>
          <Form.Item noStyle shouldUpdate={(prev, next) => prev.unitBase !== next.unitBase}>{({ getFieldValue }) => (
            <Form.Item name="conversionUnit" label="Số Cái mỗi đơn vị bán" style={{ flex: 1 }} rules={[{ required: true }]} extra={guessPackSize(row?.rawProductName ?? "") ? "Gợi ý từ tên trên hóa đơn" : undefined}>
              <InputNumber min={1} precision={0} disabled={getFieldValue("unitBase") === "Cái"} style={{ width: "100%" }} />
            </Form.Item>
          )}</Form.Item>
          <Form.Item name="purchasePrice" label="Giá mua / đơn vị bán" style={{ flex: 1 }} rules={[{ required: true }]}><InputNumber min={0} precision={0} style={{ width: "100%" }} /></Form.Item>
        </Flex>
        <Text type="secondary" style={{ fontSize: 12 }}>Giá bán mặc định = giá mua theo Cái + 20%, chỉnh lại ở danh mục thuốc nếu cần.</Text>
      </Form>
    </Modal>
  );
}
