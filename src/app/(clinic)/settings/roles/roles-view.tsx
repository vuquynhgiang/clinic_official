"use client";

import { Alert, Button, Collapse, Tag, Typography } from "antd";
import { ExportOutlined } from "@ant-design/icons";
import type { EcosystemRead, EcosystemRoles } from "@/server/entitlement/staff-client";
import { roleLabel } from "@/shared/ecosystem-roles";

const { Text } = Typography;

export function RolesView({ portalHref, source, roles, holders }: { portalHref: string | null; source: EcosystemRead<unknown>["source"]; roles: EcosystemRoles | null; holders: Record<string, number> }) {
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <Alert type="info" showIcon title="Đây là bản chỉ xem danh mục vai trò của hệ sinh thái. TH Clinic chưa áp quyền theo vai trò: mọi tài khoản hiện đều đầy đủ quyền như chủ phòng khám. Việc phân quyền thật cần làm riêng và sẽ dùng chính danh mục này." action={portalHref ? <Button size="small" icon={<ExportOutlined />} href={portalHref} target="_blank" rel="noopener noreferrer">Mở quản trị hệ thống</Button> : undefined} />
      {source === "disabled" && <Alert type="warning" showIcon title="Chưa kết nối quản trị hệ thống nên chưa có danh mục vai trò." />}
      {source === "unavailable" && <Alert type="warning" showIcon title="Không kết nối được quản trị hệ thống. Thử tải lại sau." />}
      {roles && (
        <>
          <Text type="secondary">Mọi nhân viên đều có sẵn {roles.baseline.length} quyền cơ bản; vai trò cộng thêm quyền nghiệp vụ.</Text>
          <Collapse
            ghost items={roles.roles.map((role) => ({
              key: role.role,
              label: <span style={{ display: "flex", alignItems: "center", gap: 8 }}><strong>{roleLabel(role.role)}</strong><Text type="secondary" style={{ fontSize: 12 }}>{role.permissions.length} quyền · {holders[role.role] ?? 0} người</Text></span>,
              children: <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{role.permissions.map((permission) => <Tag key={permission} style={{ fontFamily: "ui-monospace, monospace", fontSize: 12 }}>{permission}</Tag>)}</div>,
            }))}
          />
        </>
      )}
    </div>
  );
}
