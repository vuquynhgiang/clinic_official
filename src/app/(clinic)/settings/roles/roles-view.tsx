"use client";

import { useState } from "react";
import { Alert, App, Button, Checkbox, Collapse, Flex, Popconfirm, Tag, Typography } from "antd";
import { UndoOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import type { RoleView } from "@/server/authz/role-service";
import { roleLabel } from "@/shared/ecosystem-roles";
import { PERMISSION_GROUPS } from "@/shared/permission-labels";

const { Text } = Typography;

export function RolesView({ initial, holders }: { initial: RoleView[]; holders: Record<string, number> }) {
  const { message } = App.useApp();
  const locked = useWriteLocked("staff.manage", useSubscriptionReadOnly());
  const [roles, setRoles] = useState(initial);
  // Bản nháp đang sửa theo vai trò; chưa có khóa nghĩa là chưa sửa.
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const current = (role: RoleView) => drafts[role.role] ?? role.permissions;
  const dirty = (role: RoleView) => drafts[role.role] !== undefined && [...drafts[role.role]].sort().join() !== [...role.permissions].sort().join();

  const toggle = (role: RoleView, key: string, checked: boolean) => {
    const base = current(role);
    setDrafts((previous) => ({ ...previous, [role.role]: checked ? [...base, key] : base.filter((item) => item !== key) }));
  };

  async function apply(role: RoleView, request: { method: "PUT" | "DELETE"; body?: unknown }, done: string) {
    setBusy(role.role); setError("");
    const response = await apiFetch<RoleView>(`/api/settings/roles/${role.role}`, request);
    setBusy("");
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể lưu vai trò.")); return; }
    setRoles((previous) => previous.map((item) => item.role === role.role ? response.data : item));
    setDrafts((previous) => { const next = { ...previous }; delete next[role.role]; return next; });
    message.success(done);
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}
      <Collapse
        ghost items={roles.map((role) => ({
          key: role.role,
          label: (
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <strong>{roleLabel(role.role)}</strong>
              <Text type="secondary" style={{ fontSize: 12 }}>{current(role).length} quyền · {holders[role.role] ?? 0} người</Text>
              {role.customized && <Tag color="processing">Đã tùy chỉnh</Tag>}
              {dirty(role) && <Tag color="warning">Chưa lưu</Tag>}
            </span>
          ),
          children: (
            <div style={{ display: "grid", gap: 12 }}>
              {PERMISSION_GROUPS.map((group) => (
                <div key={group.label}>
                  <Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>{group.label}</Text>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: "4px 16px" }}>
                    {group.items.map((item) => (
                      <Checkbox key={item.key} disabled={locked} checked={current(role).includes(item.key)} onChange={(event) => toggle(role, item.key, event.target.checked)}>{item.label}</Checkbox>
                    ))}
                  </div>
                </div>
              ))}
              <Flex gap={8} justify="flex-end" align="center">
                {locked && <Text type="secondary" style={{ fontSize: 12 }}>{READ_ONLY_HINT}</Text>}
                <Popconfirm title="Khôi phục quyền mặc định của vai trò này?" okText="Khôi phục" cancelText="Hủy" disabled={locked || !role.customized} onConfirm={() => apply(role, { method: "DELETE" }, "Đã khôi phục mặc định.")}>
                  <Button icon={<UndoOutlined />} disabled={locked || !role.customized} loading={busy === role.role}>Khôi phục mặc định</Button>
                </Popconfirm>
                <Button type="primary" disabled={locked || !dirty(role)} loading={busy === role.role} onClick={() => apply(role, { method: "PUT", body: { permissions: current(role) } }, "Đã lưu quyền của vai trò.")}>Lưu</Button>
              </Flex>
            </div>
          ),
        }))}
      />
    </div>
  );
}
