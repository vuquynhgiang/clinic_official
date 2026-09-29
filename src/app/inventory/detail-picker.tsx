"use client";

import { useMemo } from "react";
import type { StockOption } from "./document-management";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { Button, Input, Modal, Typography, Space } from "antd";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { SearchOutlined } from "@ant-design/icons";

const { Text } = Typography;

function formatNumber(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }

export function DetailPicker({ route, stockOptions, selectedIds, search, onSearchChange, onToggle, onConfirm, onClose }: { route: string; stockOptions: StockOption[]; selectedIds: string[]; search: string; onSearchChange: (value: string) => void; onToggle: (id: string) => void; onConfirm: () => void; onClose: () => void }) {
  
  const visible = useMemo(() => stockOptions.filter((stock) => (route === "count" || stock.qtyOnHand > 0) && `${stock.medicine.name} ${stock.lot.lotNumber} ${stock.location.code} tầng ${stock.location.level}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())), [route, search, stockOptions]);
  
  const columns = [
    { title: "Thuốc", dataIndex: ["medicine", "name"], width: 220, render: (v: string) => <Text strong>{v}</Text> },
    { title: "Số lô", dataIndex: ["lot", "lotNumber"], width: 140 },
    { title: "Hạn dùng", width: 130, render: (_: unknown, r: StockOption) => formatDateOnlyVi(r.lot.expiredDate) },
    { title: "Vị trí", width: 180, render: (_: unknown, r: StockOption) => <Space orientation="vertical" size={0}><Text strong>Tầng {r.location.level}</Text><Text type="secondary" style={{ fontSize: 12 }}>{r.location.code}</Text></Space> },
    { title: "Đơn vị cơ sở", dataIndex: ["medicine", "unitBase"], width: 120 },
    { title: "Tồn hiện tại", dataIndex: "qtyOnHand", width: 120, align: "right" as const, render: (v: number) => <Text strong>{formatNumber(v)}</Text> }
  ];

  const rowSelection = {
    selectedRowKeys: selectedIds,
    onChange: (newSelectedRowKeys: React.Key[]) => {
      // Find diff between newSelectedRowKeys and selectedIds
      const keysStr = newSelectedRowKeys.map(String);
      const added = keysStr.filter(k => !selectedIds.includes(k));
      const removed = selectedIds.filter(k => !keysStr.includes(k));
      
      // We trigger onToggle for each added or removed
      added.forEach(id => onToggle(id));
      removed.forEach(id => onToggle(id));
    },
    preserveSelectedRowKeys: true,
  };

  return (
    <Modal
      open={true}
      title={<ModalTitle icon={<SearchOutlined />}>Chọn dòng tồn theo vị trí</ModalTitle>}
      onCancel={onClose}
      width={1000}
      footer={[
        <Text type="secondary" key="hint" style={{ float: "left", lineHeight: "32px" }}>
          Đã chọn {selectedIds.length} dòng
        </Text>,
        <Button key="cancel" onClick={onClose}>
          Hủy
        </Button>,
        <Button key="submit" type="primary" onClick={onConfirm} disabled={!selectedIds.length}>
          OK, thêm {selectedIds.length || ""} detail
        </Button>,
      ]}
      destroyOnClose
    >
      <div style={{ marginBottom: 16, marginTop: 8 }}>
        <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
          Chọn một hoặc nhiều dòng tồn, sau đó bấm OK để đưa vào phiếu.
        </Text>
        <Input
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Tìm theo tên thuốc, số lô, tầng"
          prefix={<SearchOutlined />}
          autoFocus
          allowClear
        />
      </div>
      
      <ClinicTable
        rowSelection={rowSelection}
        columns={columns}
        dataSource={visible}
        rowKey="id"
        size="small"
        pagination={false}
        scroll={{ y: 400 }}
      />
    </Modal>
  );
}
