"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { generateUUID } from "@/app/uuid";
import { Alert, Button, Card, Col, Flex, Form, Input, InputNumber, Row, Select, Space, Tag, Typography } from "antd";
import { ClinicTable } from "@/app/components/clinic-table";

const { Text, Title } = Typography;
const { TextArea } = Input;
const { Option } = Select;

export type OperationStockOption = {
  id: string;
  locationId: string;
  medicineId: string;
  lotId: string;
  qtyOnHand: number;
  medicine: { id: string; name: string; unitBase: string; active: boolean };
  lot: { id: string; lotNumber: string; expiredDate: string | null };
  location: { id: string; code: string; warehouse: string; shelfCode: string; level: number };
};

type LocationOption = { id: string; code: string; warehouse: string; shelfCode: string; level: number };
type Action = "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN";
type Operation = { id: string; operationType: "TRANSFER" | "DISPOSE" | "SUPPLIER_RETURN" | "CORRECTION"; idempotencyKey: string; reason: string; performedBy: string; performedByName: string; correctsOperationId: string | null; createdAt: string; ledgerCount: number };
type Props = { stockOptions: OperationStockOption[]; locations: LocationOption[]; initialOperations: Operation[] };

const actionLabels: Record<Action | "CORRECTION", string> = { TRANSFER: "Chuyển vị trí", DISPOSE: "Hủy thuốc", SUPPLIER_RETURN: "Trả nhà cung cấp", CORRECTION: "Sửa sai" };
const operationTypeLabels: Record<Operation["operationType"], string> = actionLabels;

function formatNumber(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function formatDate(value: string) { return new Date(value).toLocaleString("vi-VN"); }
function stockLabel(stock: OperationStockOption) { return stock.medicine.name + " · lô " + stock.lot.lotNumber + " · Tầng " + stock.location.level + " (" + stock.location.code + ") · còn " + formatNumber(stock.qtyOnHand); }
function operationRef(stock: OperationStockOption) { return { locationId: stock.locationId, medicineId: stock.medicineId, lotId: stock.lotId }; }

export function OperationManagement({ stockOptions, locations, initialOperations }: Props) {
  const [action, setAction] = useState<Action>("TRANSFER");
  const [operations, setOperations] = useState(initialOperations);
  const [reviewing, setReviewing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  
  const [form] = Form.useForm();
  const router = useRouter();

  // Watch fields
  const sourceId = Form.useWatch("sourceId", form);
  const destinationId = Form.useWatch("destinationId", form);
  const quantity = Form.useWatch("quantity", form);
  const correctionTargetId = Form.useWatch("correctionTargetId", form);

  const source = stockOptions.find((item) => item.id === sourceId);
  const selectedTarget = operations.find((item) => item.id === correctionTargetId);
  const correctionCandidates = operations.filter((item) => item.operationType !== "CORRECTION" && !operations.some((correction) => correction.correctsOperationId === item.id));
  
  const availableQuantity = source?.qtyOnHand ?? 0;
  const parsedQuantity = Number(quantity);
  const destination = locations.find((location) => location.id === destinationId);
  const destinationConflict = action === "TRANSFER" && Boolean(source && destinationId === source.locationId);

  // Re-validate fields when source/destination changes
  useEffect(() => {
    if (sourceId) {
      form.validateFields(["quantity", "destinationId"]).catch(() => {});
    }
  }, [sourceId, destinationId, form]);

  function invalidateReview() {
    setReviewing(false); setIdempotencyKey("");
  }

  function resetForm() {
    form.resetFields();
    form.setFieldsValue({ quantity: 1, action: "TRANSFER" });
    setAction("TRANSFER");
    setIdempotencyKey(""); setReviewing(false);
  }

  function chooseAction(nextAction: Action) {
    setAction(nextAction); 
    form.setFieldValue("correctionTargetId", undefined);
    invalidateReview(); setError(""); setSuccess("");
  }

  async function review() {
    setError(""); setSuccess("");
    try {
      await form.validateFields();
      if (action === "TRANSFER" && destinationConflict) {
        throw new Error("Chọn vị trí đích khác vị trí nguồn.");
      }
      if (!source) throw new Error("Vui lòng chọn dòng tồn nguồn.");
      setIdempotencyKey((current) => current || generateUUID()); 
      setReviewing(true); 
    } catch (caught) { 
      if (caught instanceof Error) setError(caught.message);
    }
  }

  async function loadOperations() {
    const response = await fetch("/api/inventory/operations");
    const body = await response.json() as { items?: Operation[]; error?: { message?: string } };
    if (!response.ok) throw new Error(body.error?.message ?? "Không thể tải lịch sử xử lý kho.");
    setOperations(body.items ?? []);
  }

  async function confirm() {
    if (submitting) return;
    setSubmitting(true); setError(""); setSuccess("");
    try {
      const values = await form.validateFields();
      if (!source) return;
      
      const reason = (values.reason || "").trim();
      const qty = Number(values.quantity);
      const destId = values.destinationId;
      const targetId = values.correctionTargetId;

      const replacement = action === "TRANSFER"
        ? { action, source: operationRef(source), destination: { locationId: destId, medicineId: source.medicineId, lotId: source.lotId }, quantity: qty }
        : { action, source: operationRef(source), quantity: qty };
      
      const input = targetId
        ? { action: "CORRECTION", idempotencyKey, operationId: targetId, reason: reason, replacement }
        : { ...replacement, idempotencyKey, reason: reason };
        
      const response = await fetch("/api/inventory/operations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
      const body = await response.json() as { replayed?: boolean; ledgers?: Array<unknown>; error?: { message?: string } };
      
      if (!response.ok) { setError(body.error?.message ?? "Không thể xác nhận xử lý kho."); return; }
      
      setSuccess(body.replayed ? "Lệnh đã được xử lý trước đó; hệ thống đã replay kết quả." : "Đã ghi nhận " + (body.ledgers?.length ?? 0) + " bút toán kho trong cùng operation.");
      resetForm(); await loadOperations(); router.refresh();
    } catch (caught) { 
      if (caught instanceof Error) setError(caught.message);
    } finally { 
      setSubmitting(false); 
    }
  }

  const summaryText = useMemo(() => {
    if (!source) return "Chưa chọn dòng tồn nguồn.";
    const targetText = action === "TRANSFER" ? "sang tầng " + (destination?.level ?? "?") + " (" + (destination?.code ?? "?") + ")" : action === "DISPOSE" ? "ra khu vực hủy" : "cho nhà cung cấp";
    return actionLabels[action] + " " + formatNumber(parsedQuantity) + " " + source.medicine.unitBase + " của " + source.medicine.name + ", lô " + source.lot.lotNumber + ", tại tầng " + source.location.level + " " + targetText + ".";
  }, [action, destination, parsedQuantity, source]);

  const columns = [
    { title: "Thời gian", dataIndex: "createdAt", width: 170, render: (v: string) => formatDate(v) },
    { title: "Loại", dataIndex: "operationType", width: 140, render: (v: Operation["operationType"]) => <Tag color={v === "CORRECTION" ? "orange" : v === "DISPOSE" || v === "SUPPLIER_RETURN" ? "red" : "blue"}>{operationTypeLabels[v]}</Tag> },
    { title: "Lý do", dataIndex: "reason" },
    { title: "Người thực hiện", dataIndex: "performedByName", width: 160 },
    { title: "Số ledger", dataIndex: "ledgerCount", width: 100, align: "right" as const },
    { title: "Tham chiếu", width: 160, render: (_: unknown, r: Operation) => (
      <Space orientation="vertical" size={0}>
        <Text code>{r.id.slice(0, 8)}</Text>
        {r.correctsOperationId && <Text type="secondary" style={{ fontSize: 12 }}>Sửa {r.correctsOperationId.slice(0, 8)}</Text>}
      </Space>
    ) }
  ];

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div style={{ border: "1px solid #f0f0f0", borderRadius: 18, background: "#fff", padding: "16px 24px" }}>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <div>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: "#8c8c8c" }}>QUẢN LÝ KHO</p>
            <Title level={2} style={{ margin: 0, fontSize: 20 }}>Xử lý kho</Title>
          </div>
          <Tag color="cyan" style={{ margin: 0 }}>Append-only</Tag>
        </Flex>
        
        <div style={{ marginBottom: 20 }}>
          <Space>
            {(["TRANSFER", "DISPOSE", "SUPPLIER_RETURN"] as Action[]).map((item) => (
              <Button 
                key={item} 
                type={action === item ? "primary" : "default"} 
                onClick={() => chooseAction(item)}
              >
                {actionLabels[item]}
              </Button>
            ))}
          </Space>
        </div>

        {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}
        {success && <Alert type="success" title={success} showIcon style={{ marginBottom: 16 }} closable onClose={() => setSuccess("")} />}

        <Form form={form} layout="vertical" initialValues={{ quantity: 1, action: "TRANSFER" }}>
          <Row gutter={16}>
            <Col span={24}>
              <Form.Item name="correctionTargetId" label="Sửa sai operation đã post (tùy chọn)">
                <Select placeholder="Tạo operation mới" allowClear onChange={invalidateReview} optionFilterProp="children" showSearch>
                  {correctionCandidates.map((item) => (
                    <Option key={item.id} value={item.id}>{actionLabels[item.operationType]} · {formatDate(item.createdAt)} · {item.reason}</Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>
            
            <Col span={24}>
              <Form.Item name="sourceId" label="Thuốc · lô · vị trí nguồn" rules={[{ required: true, message: "Chọn dòng tồn nguồn" }]} extra={source ? `Hạn dùng: ${formatDateOnlyVi(source.lot.expiredDate)} · Tồn hiện tại: ${formatNumber(source.qtyOnHand)} ${source.medicine.unitBase}` : undefined}>
                <Select placeholder="Chọn dòng tồn" onChange={invalidateReview} optionFilterProp="children" showSearch>
                  {stockOptions.map((item) => (
                    <Option key={item.id} value={item.id}>{stockLabel(item)}</Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>

            {action === "TRANSFER" && (
              <Col span={12}>
                <Form.Item name="destinationId" label="Vị trí đích" rules={[{ required: true, message: "Chọn vị trí đích" }]} validateStatus={destinationConflict ? "error" : ""} help={destinationConflict ? "Vị trí đích phải khác vị trí nguồn" : ""}>
                  <Select placeholder="Chọn vị trí đích" onChange={invalidateReview} optionFilterProp="children" showSearch>
                    {locations.map((item) => (
                      <Option key={item.id} value={item.id}>Tầng {item.level} · {item.code}</Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
            )}
            
            <Col span={action === "TRANSFER" ? 12 : 24}>
              <Form.Item name="quantity" label="Số lượng (đơn vị cơ sở)" rules={[{ required: true, message: "Nhập số lượng" }, { type: "number", min: 1, message: "Lớn hơn 0" }, { validator: async (_, val) => { if (!correctionTargetId && val > availableQuantity) throw new Error(`Không vượt quá ${formatNumber(availableQuantity)}`); } }]}>
                <InputNumber min={1} step={1} style={{ width: "100%" }} onChange={invalidateReview} />
              </Form.Item>
            </Col>

            <Col span={24}>
              <Form.Item name="reason" label="Lý do bắt buộc" rules={[{ required: true, message: "Nhập lý do xử lý kho" }]}>
                <TextArea rows={3} maxLength={2000} placeholder="Ví dụ: Chuyển thuốc lên tầng 2 / thuốc hết hạn / trả theo biên bản nhà cung cấp" onChange={invalidateReview} />
              </Form.Item>
            </Col>
          </Row>

          {reviewing ? (
            <Card type="inner" title={<><Text type="secondary" style={{ fontSize: 12 }}>TÓM TẮT TRƯỚC XÁC NHẬN</Text></>} style={{ background: "#fafafa" }}>
              {selectedTarget && (
                <div style={{ marginBottom: 12 }}>
                  <Text strong>Operation gốc: {actionLabels[selectedTarget.operationType]} · {formatDate(selectedTarget.createdAt)}</Text>
                  <br />
                  <Text>Hệ thống sẽ reverse toàn bộ {selectedTarget.ledgerCount} ledger của operation gốc, sau đó ghi replacement:</Text>
                </div>
              )}
              <Title level={5} style={{ marginTop: 0 }}>{summaryText}</Title>
              <Text type="secondary" style={{ display: "block", marginBottom: 16 }}>Hệ thống sẽ ghi ledger và số dư trong cùng transaction. Ledger cũ không bị sửa hoặc xóa.</Text>
              
              <Space>
                <Button type="primary" onClick={() => void confirm()} loading={submitting}>Xác nhận xử lý kho</Button>
                <Button onClick={() => setReviewing(false)} disabled={submitting}>Quay lại chỉnh sửa</Button>
              </Space>
            </Card>
          ) : (
            <Button type="primary" onClick={() => void review()}>Xem tóm tắt</Button>
          )}
        </Form>
      </div>

      <div style={{ border: "1px solid #f0f0f0", borderRadius: 18, background: "#fff", padding: "16px 24px" }}>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <div>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: "#8c8c8c" }}>AUDIT TRAIL</p>
            <Title level={2} style={{ margin: 0, fontSize: 20 }}>Lịch sử xử lý kho</Title>
          </div>
          <Text type="secondary">Mỗi operation có tham chiếu chung cho các ledger</Text>
        </Flex>

          <ClinicTable
          dataSource={operations}
          rowKey="id"
          columns={columns}
          pagination={{ pageSize: 10, showSizeChanger: false, placement: ["bottomCenter"] }}
          scroll={{ x: 800 }}
          locale={{ emptyText: "Chưa có operation 2.7 nào." }}
        />
      </div>
    </div>
  );
}
