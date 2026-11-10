"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Input, Modal, Table } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";
import { ModalTitle } from "@/app/components/modal-title";

export type MedicineOption = { id: string; name: string; unitBase: string; price: number; conversionUnit: number };

/** Chọn thuốc đưa vào toa: tìm theo tên, xem tồn kho, chọn nhiều; thuốc đã có trong toa thì khóa. */
export function MedicinePickerModal({ open, existingIds, onClose, onConfirm }: { open: boolean; existingIds: string[]; onClose: () => void; onConfirm: (medicines: MedicineOption[]) => Promise<void> }) {
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<MedicineOption[]>([]);
  const [stock, setStock] = useState<Record<string, number>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => { setSelected([]); setSearch(""); setError(""); }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const id = ++request.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetchWithRefresh(`/api/medicines?active=active&page=1&pageSize=100&search=${encodeURIComponent(search.trim())}`);
        const body = await response.json();
        if (id === request.current && response.ok) setItems(body.items ?? []);
      } finally { if (id === request.current) setLoading(false); }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [open, search]);

  useEffect(() => {
    if (!open) return;
    void fetchWithRefresh("/api/inventory/stock?view=product&page=1&pageSize=100").then(async (response) => {
      if (!response.ok) return;
      const entries = ((await response.json()).items ?? []) as Array<{ medicineId: string; usableQtyOnHand: number }>;
      setStock(Object.fromEntries(entries.map((entry) => [entry.medicineId, entry.usableQtyOnHand])));
    }).catch(() => undefined);
  }, [open]);

  async function confirm() {
    setBusy(true); setError("");
    try { await onConfirm(items.filter((item) => selected.includes(item.id))); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể thêm thuốc."); setBusy(false); return; }
    setBusy(false);
  }

  return (
    <Modal open={open} onCancel={onClose} destroyOnHidden width={680} title={<ModalTitle icon={<SearchOutlined />}>Chọn thuốc</ModalTitle>} okText={`Thêm vào toa${selected.length ? ` (${selected.length})` : ""}`} cancelText="Đóng" okButtonProps={{ disabled: selected.length === 0, loading: busy }} onOk={() => void confirm()}>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
      <Input allowClear prefix={<SearchOutlined />} placeholder="Tìm theo tên thuốc" value={search} onChange={(event) => setSearch(event.target.value)} style={{ marginBottom: 12 }} />
      <Table<MedicineOption>
        size="small" rowKey="id" loading={loading} dataSource={items} pagination={false} scroll={{ y: 340 }} locale={{ emptyText: "Không có thuốc phù hợp." }}
        rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setSelected(keys as string[]), getCheckboxProps: (record) => ({ disabled: existingIds.includes(record.id) }) }}
        columns={[
          { title: "Thuốc", dataIndex: "name", render: (value: string, record) => <span>{value}{existingIds.includes(record.id) && <span style={{ color: "var(--muted)" }}> (đã có trong toa)</span>}</span> },
          { title: "Đơn vị", dataIndex: "unitBase", width: 90 },
          { title: "Tồn kho", key: "stock", width: 90, align: "right", render: (_value, record) => stock[record.id] ?? 0 },
          { title: "Giá", dataIndex: "price", width: 110, align: "right", render: (value: number) => `${value.toLocaleString("vi-VN")} đ` },
        ]}
      />
    </Modal>
  );
}
