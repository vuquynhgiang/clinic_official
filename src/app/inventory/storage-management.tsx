"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Card, Col, DatePicker, Flex, Form, Input, Row, Select, Space, Tag, Typography } from "antd";
import { PlusOutlined, DatabaseOutlined } from "@ant-design/icons";
import dayjs from "dayjs";

const { Text, Title } = Typography;

type Location = { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
type Medicine = { id: string; name: string; active: boolean };

export function StorageManagement() {
  const [locations, setLocations] = useState<Location[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [form] = Form.useForm();

  async function load() { 
    try {
      const [locationResponse, medicineResponse] = await Promise.all([fetch("/api/inventory/locations"), fetch("/api/medicines?active=active&page=1&pageSize=100")]); 
      const locationBody = await locationResponse.json() as { items?: Location[] }; 
      const medicineBody = await medicineResponse.json() as { items?: Medicine[] }; 
      setLocations(locationBody.items ?? []); 
      setMedicines(medicineBody.items ?? []);
    } catch {
      setError("Không thể tải dữ liệu.");
    }
  }
  
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, []);
  
  async function initialize() { 
    setLoading(true); setMessage(""); setError(""); 
    try {
      const response = await fetch("/api/inventory/locations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "initialize" }) }); 
      const body = await response.json() as { items?: Location[]; error?: { message?: string } }; 
      setLocations(body.items ?? locations); 
      if (response.ok) setMessage("Đã khởi tạo 4 tầng kho chính.");
      else setError(body.error?.message ?? "Không thể khởi tạo vị trí.");
    } catch { setError("Không thể khởi tạo vị trí."); }
    setLoading(false); 
  }
  
  async function createLot() { 
    setLoading(true); setMessage(""); setError("");
    try {
      const values = await form.validateFields();
      const payload = { medicineId: values.medicineId, lotNumber: values.lotNumber, expiredDate: values.expiredDate.format("YYYY-MM-DD") };
      const response = await fetch("/api/inventory/lots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }); 
      const body = await response.json() as { error?: { message?: string } }; 
      
      if (response.ok) {
        setMessage("Đã tạo lô thuốc thành công."); 
        form.resetFields(["lotNumber", "expiredDate"]);
      } else {
        setError(body.error?.message ?? "Không thể tạo lô thuốc.");
      }
    } catch (e) {
      if (e instanceof Error) setError(e.message);
    }
    setLoading(false); 
  }
  
  return (
    <div style={{ display: "grid", gap: 20 }}>
      {message && <Alert type="success" title={message} showIcon closable onClose={() => setMessage("")} />}
      {error && <Alert type="error" title={error} showIcon closable onClose={() => setError("")} />}

      <div style={{ border: "1px solid var(--line)", borderRadius: 18, background: "var(--surface)", padding: "16px 24px" }}>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <div>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: "var(--muted)" }}>KHO & LÔ</p>
            <Title level={2} style={{ margin: 0, fontSize: 20 }}>Vị trí và lô thuốc</Title>
          </div>
          <Button type="primary" icon={<DatabaseOutlined />} onClick={() => void initialize()} loading={loading}>Khởi tạo 4 tầng</Button>
        </Flex>

        <Row gutter={24}>
          <Col span={12}>
            <Card title="Kho chính · Kệ A" variant="borderless" size="small" style={{ background: "var(--muted-surface)" }}>
              {locations.length > 0 ? (
                <Space size={[8, 16]} wrap>
                  {locations.map((location) => (
                    <Tag key={location.id} color={location.active ? "blue" : "default"} style={{ padding: "4px 8px", fontSize: 14 }}>
                      {location.code}
                    </Tag>
                  ))}
                </Space>
              ) : <Text type="secondary">Chưa khởi tạo vị trí.</Text>}
            </Card>
          </Col>
          <Col span={12}>
            <Card title="Thêm lô thuốc mới" variant="borderless" size="small" style={{ background: "var(--muted-surface)" }}>
              <Form form={form} layout="vertical">
                <Form.Item name="medicineId" label="Thuốc" rules={[{ required: true, message: "Chọn thuốc" }]}>
                  <Select showSearch optionFilterProp="children">
                    {medicines.map((medicine) => <Select.Option key={medicine.id} value={medicine.id}>{medicine.name}</Select.Option>)}
                  </Select>
                </Form.Item>
                <Form.Item name="lotNumber" label="Số lô" rules={[{ required: true, message: "Nhập số lô" }]}>
                  <Input placeholder="Ví dụ: L123456" />
                </Form.Item>
                <Form.Item name="expiredDate" label="Hạn dùng" rules={[{ required: true, message: "Chọn hạn dùng" }]}>
                  <DatePicker format="DD/MM/YYYY" style={{ width: "100%" }} />
                </Form.Item>
                <Button type="primary" icon={<PlusOutlined />} onClick={() => void createLot()} loading={loading} block>Lưu lô mới</Button>
              </Form>
            </Card>
          </Col>
        </Row>
      </div>
    </div>
  );
}
