"use client";

import { Alert, Button, Tag, Typography, type TableColumnsType } from "antd";
import { ExportOutlined } from "@ant-design/icons";
import { ClinicTable } from "@/app/components/clinic-table";
import type { EcosystemBranch, EcosystemRead } from "@/server/entitlement/staff-client";

const { Text } = Typography;

export function BranchesView({ portalHref, source, branches, maxBranches, multiBranchEnabled }: { portalHref: string | null; source: EcosystemRead<unknown>["source"]; branches: EcosystemBranch[]; maxBranches: number | null; multiBranchEnabled: boolean }) {
  const columns: TableColumnsType<EcosystemBranch> = [
    { title: "Chi nhánh", key: "name", render: (_value, branch) => <span className="cell-stack"><strong>{branch.name}{branch.isHeadquarters ? " " : ""}{branch.isHeadquarters && <Tag color="processing" style={{ marginInlineStart: 4 }}>Trụ sở</Tag>}</strong></span> },
    { title: "Địa chỉ", dataIndex: "address", render: (value: string | null) => value ?? <Text type="secondary">—</Text> },
    { title: "Điện thoại", dataIndex: "phone", width: 160, render: (value: string | null) => value ?? <Text type="secondary">—</Text> },
    { title: "Trạng thái", key: "active", width: 130, render: (_value, branch) => <Tag color={branch.isActive ? "success" : "default"}>{branch.isActive ? "Hoạt động" : "Ngưng"}</Tag> },
  ];
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <Alert type="info" showIcon title="Chi nhánh được khai báo và chỉnh sửa ở quản trị hệ thống; đây là bản chỉ xem. TH Clinic chưa tách dữ liệu theo chi nhánh: bệnh nhân, phiếu khám, kho và báo cáo vẫn dùng chung cho cả phòng khám." action={portalHref ? <Button size="small" icon={<ExportOutlined />} href={portalHref} target="_blank" rel="noopener noreferrer">Mở quản trị hệ thống</Button> : undefined} />
      {source === "disabled" && <Alert type="warning" showIcon title="Chưa kết nối quản trị hệ thống nên chưa có danh sách chi nhánh." />}
      {source === "unavailable" && <Alert type="warning" showIcon title="Không kết nối được quản trị hệ thống. Thử tải lại sau." />}
      {source === "ok" && (
        <Text type="secondary">
          {branches.length} chi nhánh{maxBranches !== null ? ` / tối đa ${maxBranches} theo gói` : ""}
          {!multiBranchEnabled && branches.length <= 1 ? ". Gói hiện tại không có tính năng nhiều chi nhánh." : ""}
        </Text>
      )}
      <ClinicTable<EcosystemBranch> className="list-table" rowKey="id" columns={columns} dataSource={branches} pagination={false} locale={{ emptyText: "Chưa có chi nhánh nào." }} />
    </div>
  );
}
