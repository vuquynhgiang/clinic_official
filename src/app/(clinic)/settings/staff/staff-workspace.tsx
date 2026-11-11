"use client";

import { useState } from "react";
import { Alert, App, Button, Flex, Form, Input, Modal, Popconfirm, Select, Switch, Tag, Tooltip, Typography, type TableColumnsType } from "antd";
import { ExportOutlined, IdcardOutlined, KeyOutlined, LockOutlined, PlusOutlined, SafetyCertificateOutlined, UnlockOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { ASSIGNABLE_ROLES, roleLabel } from "@/shared/ecosystem-roles";

const { Text } = Typography;

type StaffInfo = { id: string; email: string; status: "INVITED" | "ACTIVE" | "DISABLED"; isOwner: boolean; roles: string[] };
type Profile = { practiceLicenseNo: string; nationalRxCode: string; specialty: string };
type Account = { id: string; username: string; displayName: string; active: boolean; isSelf: boolean; createdAt: string; roles: string[]; isOwner: boolean; profile: Profile; link: { email: string | null; status: StaffInfo["status"] | null; roles: string[]; branchIds: string[] } | null };
type View = { accounts: Account[]; unlinkedStaff: StaffInfo[]; ecosystem: "ok" | "disabled" | "unavailable"; quota: { maxUsers: number | null; activeUsers: number } };

const STAFF_STATUS: Record<string, string> = { INVITED: "Đã mời", ACTIVE: "Hoạt động", DISABLED: "Bị khóa" };
const required = (label: string) => <span>{label} <span style={{ color: "var(--danger)" }}>*</span></span>;

export function StaffWorkspace({ initial, branchNames, portalHref }: { initial: View; branchNames: Record<string, string>; portalHref: string | null }) {
  const { message } = App.useApp();
  const readOnly = useWriteLocked("staff.manage", useSubscriptionReadOnly());
  const [view, setView] = useState(initial);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createForm] = Form.useForm<{ username: string; displayName: string; password: string; externalSubject?: string; roles?: string[]; isOwner?: boolean }>();
  const linkedChoice = Form.useWatch("externalSubject", createForm);
  const [rolesTarget, setRolesTarget] = useState<Account | null>(null);
  const [rolesForm] = Form.useForm<{ roles: string[]; isOwner: boolean }>();
  const [profileTarget, setProfileTarget] = useState<Account | null>(null);
  const [profileForm] = Form.useForm<Profile>();
  const [resetTarget, setResetTarget] = useState<Account | null>(null);
  const [resetForm] = Form.useForm<{ password: string }>();

  async function reload() {
    const response = await apiFetch<View>("/api/accounts");
    if (response.ok) setView(response.data); else setError(apiErrorMessage(response, "Không thể tải danh sách tài khoản."));
  }

  function openCreate(member?: StaffInfo) {
    createForm.resetFields();
    if (member) createForm.setFieldsValue({ externalSubject: member.id, username: member.email.split("@")[0].toLowerCase() });
    setError(""); setCreateOpen(true);
  }

  async function submitCreate() {
    const values = await createForm.validateFields();
    setSaving(true);
    const response = await apiFetch("/api/accounts", { method: "POST", body: { ...values, externalSubject: values.externalSubject ?? null, roles: values.externalSubject ? undefined : values.roles ?? [], isOwner: values.externalSubject ? undefined : values.isOwner ?? false } });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể tạo tài khoản.")); return; }
    setCreateOpen(false); message.success("Đã tạo tài khoản."); await reload();
  }

  async function toggleActive(account: Account) {
    const response = await apiFetch(`/api/accounts/${account.id}`, { method: "PATCH", body: { active: !account.active } });
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể cập nhật tài khoản.")); return; }
    message.success(account.active ? "Đã khóa tài khoản." : "Đã mở khóa tài khoản."); await reload();
  }

  async function submitRoles() {
    if (!rolesTarget) return;
    const values = await rolesForm.validateFields();
    setSaving(true);
    const response = await apiFetch(`/api/accounts/${rolesTarget.id}`, { method: "PATCH", body: { roles: values.roles ?? [], isOwner: values.isOwner ?? false } });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể lưu vai trò.")); return; }
    setRolesTarget(null); message.success("Đã lưu vai trò."); await reload();
  }

  async function submitProfile() {
    if (!profileTarget) return;
    const values = await profileForm.validateFields();
    setSaving(true);
    const response = await apiFetch(`/api/accounts/${profileTarget.id}`, { method: "PATCH", body: { profile: { practiceLicenseNo: values.practiceLicenseNo ?? "", nationalRxCode: values.nationalRxCode ?? "", specialty: values.specialty ?? "" } } });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể lưu hồ sơ hành nghề.")); return; }
    setProfileTarget(null); message.success("Đã lưu hồ sơ hành nghề."); await reload();
  }

  async function submitReset() {
    if (!resetTarget) return;
    const { password } = await resetForm.validateFields();
    setSaving(true);
    const response = await apiFetch(`/api/accounts/${resetTarget.id}/reset-password`, { method: "POST", body: { password } });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể đặt lại mật khẩu.")); return; }
    setResetTarget(null); message.success("Đã đặt lại mật khẩu. Người dùng cần đăng nhập lại.");
  }

  const columns: TableColumnsType<Account> = [
    { title: "Tài khoản", key: "name", render: (_value, account) => <span className="cell-stack"><strong>{account.displayName}{account.isSelf ? " (bạn)" : ""}</strong><Text type="secondary" style={{ fontSize: 12 }}>{account.username}</Text></span> },
    { title: "Trạng thái", key: "active", width: 130, render: (_value, account) => <Tag color={account.active ? "success" : "default"}>{account.active ? "Hoạt động" : "Đã khóa"}</Tag> },
    { title: "Hành nghề", key: "profile", render: (_value, account) => {
      // Hồ sơ hành nghề chỉ dành cho tài khoản có vai trò Bác sĩ.
      if (!account.roles.includes("DOCTOR")) return <Text type="secondary">—</Text>;
      const { practiceLicenseNo, nationalRxCode, specialty } = account.profile;
      if (!practiceLicenseNo && !nationalRxCode && !specialty) return <Text type="warning" style={{ fontSize: 12 }}>Chưa nhập</Text>;
      return <span className="cell-stack"><strong>{specialty || "—"}</strong><Text type="secondary" style={{ fontSize: 12 }}>CCHN: {practiceLicenseNo || "—"} · Mã liên thông: {nationalRxCode || "—"}</Text></span>;
    } },
    { title: "Quản trị hệ thống", key: "link", render: (_value, account) => account.link
      ? <span className="cell-stack"><span>{account.link.email ?? "Đã liên kết"}</span>{account.link.status && <Text type="secondary" style={{ fontSize: 12 }}>{STAFF_STATUS[account.link.status]}</Text>}</span>
      : <Text type="secondary">Chỉ ở TH Clinic</Text> },
    { title: "Vai trò", key: "roles", render: (_value, account) => account.isOwner || account.roles.length > 0
      ? <span style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>{account.isOwner && <Tag color="processing">Chủ phòng khám</Tag>}{account.roles.map((role) => <Tag key={role}>{roleLabel(role)}</Tag>)}</span>
      : <Text type="secondary">Chưa gán</Text> },
    { title: "Chi nhánh", key: "branches", render: (_value, account) => account.link && account.link.branchIds.length > 0 ? <span style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>{account.link.branchIds.map((id) => <Tag key={id}>{branchNames[id] ?? "Chi nhánh"}</Tag>)}</span> : <Text type="secondary">—</Text> },
    { title: "Ngày tạo", dataIndex: "createdAt", width: 130, render: (value: string) => formatDateOnlyVi(value.slice(0, 10)) },
    { title: "", key: "actions", width: 190, align: "right", render: (_value, account) => (
      <span className="row-actions">
        {!account.link && <Tooltip title={readOnly ? READ_ONLY_HINT : "Sửa vai trò"}><Button type="text" icon={<SafetyCertificateOutlined />} disabled={readOnly} aria-label={`Sửa vai trò của ${account.username}`} onClick={() => { rolesForm.setFieldsValue({ roles: account.roles, isOwner: account.isOwner }); setError(""); setRolesTarget(account); }} /></Tooltip>}
        {account.roles.includes("DOCTOR") && <Tooltip title={readOnly ? READ_ONLY_HINT : "Hồ sơ hành nghề"}><Button type="text" icon={<IdcardOutlined />} disabled={readOnly} aria-label={`Hồ sơ hành nghề của ${account.username}`} onClick={() => { profileForm.setFieldsValue(account.profile); setError(""); setProfileTarget(account); }} /></Tooltip>}
        <Tooltip title={readOnly ? READ_ONLY_HINT : "Đặt lại mật khẩu"}><Button type="text" icon={<KeyOutlined />} disabled={readOnly} aria-label={`Đặt lại mật khẩu của ${account.username}`} onClick={() => { resetForm.resetFields(); setError(""); setResetTarget(account); }} /></Tooltip>
        <Popconfirm title={account.active ? `Khóa tài khoản ${account.username}?` : `Mở khóa tài khoản ${account.username}?`} description={account.active ? "Người này bị đăng xuất ngay và không đăng nhập được." : undefined} okText={account.active ? "Khóa" : "Mở khóa"} cancelText="Đóng" okButtonProps={{ danger: account.active }} onConfirm={() => toggleActive(account)}>
          <Tooltip title={readOnly ? READ_ONLY_HINT : account.isSelf ? "Không thể tự khóa chính bạn" : account.active ? "Khóa tài khoản" : "Mở khóa"}>
            <Button type="text" danger={account.active} icon={account.active ? <LockOutlined /> : <UnlockOutlined />} disabled={readOnly || (account.isSelf && account.active)} aria-label={account.active ? `Khóa ${account.username}` : `Mở khóa ${account.username}`} />
          </Tooltip>
        </Popconfirm>
      </span>
    ) },
  ];

  const { maxUsers, activeUsers } = view.quota;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <Flex align="center" justify="space-between" gap={16} wrap>
        <Text type="secondary">Người được đăng nhập vào phòng khám này. Mật khẩu do TH Clinic quản lý; vai trò và chi nhánh lấy từ quản trị hệ thống.</Text>
        <Flex align="center" gap={12}>
          <Text type="secondary">Đang hoạt động <strong style={{ color: "var(--ink)" }}>{activeUsers}</strong>{maxUsers !== null ? ` / ${maxUsers} theo gói` : ""}</Text>
          {portalHref && <Button icon={<ExportOutlined />} href={portalHref} target="_blank" rel="noopener noreferrer" title="Mời nhân viên, gán vai trò và chi nhánh ở quản trị hệ thống">Quản lý nhân sự</Button>}
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openCreate()} disabled={readOnly || (maxUsers !== null && activeUsers >= maxUsers)} title={readOnly ? READ_ONLY_HINT : maxUsers !== null && activeUsers >= maxUsers ? "Đã đủ hạn ngạch của gói. Khóa bớt tài khoản để thêm mới." : undefined}>Thêm nhân viên</Button>
        </Flex>
      </Flex>
      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}
      {view.ecosystem === "unavailable" && <Alert type="warning" showIcon title="Không kết nối được quản trị hệ thống nên chưa đối chiếu được danh sách nhân sự. Quản lý tài khoản tại đây vẫn dùng bình thường." />}
      {view.unlinkedStaff.length > 0 && (
        <Alert
          type="info" showIcon title={`${view.unlinkedStaff.length} nhân sự ở quản trị hệ thống chưa có tài khoản TH Clinic`}
          description={<div style={{ display: "grid", gap: 4, marginTop: 4 }}>{view.unlinkedStaff.map((member) => (
            <Flex key={member.id} align="center" gap={8}><span>{member.email}</span><Text type="secondary" style={{ fontSize: 12 }}>{STAFF_STATUS[member.status]}</Text><Button size="small" onClick={() => openCreate(member)} disabled={readOnly}>Tạo tài khoản</Button></Flex>
          ))}</div>}
        />
      )}
      <ClinicTable<Account> className="list-table" rowKey="id" columns={columns} dataSource={view.accounts} pagination={false} />

      <Modal open={createOpen} onCancel={() => setCreateOpen(false)} destroyOnHidden title={<ModalTitle icon={<PlusOutlined />}>Thêm nhân viên</ModalTitle>} okText="Tạo" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void submitCreate()}>
        <Form form={createForm} layout="vertical" requiredMark={false}>
          <Form.Item name="displayName" label={required("Họ tên")} rules={[{ required: true, message: "Nhập họ tên." }]}><Input maxLength={200} /></Form.Item>
          <Form.Item name="username" label={required("Tên đăng nhập")} rules={[{ required: true, message: "Nhập tên đăng nhập." }, { pattern: /^[a-z0-9][a-z0-9._@-]{2,99}$/, message: "3–100 ký tự: chữ thường, số và . _ @ -" }]}><Input maxLength={100} autoComplete="off" /></Form.Item>
          <Form.Item name="password" label={required("Mật khẩu ban đầu")} rules={[{ required: true, min: 12, message: "Tối thiểu 12 ký tự." }]}><Input.Password maxLength={128} autoComplete="new-password" /></Form.Item>
          {!linkedChoice && (
            <>
              <Form.Item name="isOwner" label="Chủ phòng khám" valuePropName="checked" extra="Có đầy đủ quyền, gồm quản lý nhân viên và cấu hình."><Switch /></Form.Item>
              <Form.Item name="roles" label="Vai trò" extra="Nhân sự liên kết với quản trị hệ thống lấy vai trò từ đó."><Select mode="multiple" allowClear placeholder="Chưa gán" options={ASSIGNABLE_ROLES.map((role) => ({ value: role, label: roleLabel(role) }))} /></Form.Item>
            </>
          )}
          {view.ecosystem === "ok" && <Form.Item name="externalSubject" label="Liên kết nhân sự quản trị hệ thống (tùy chọn)"><Select allowClear placeholder="Không liên kết" options={view.unlinkedStaff.map((member) => ({ value: member.id, label: member.email }))} /></Form.Item>}
        </Form>
      </Modal>
      <Modal open={rolesTarget !== null} onCancel={() => setRolesTarget(null)} destroyOnHidden title={<ModalTitle icon={<SafetyCertificateOutlined />}>Sửa vai trò</ModalTitle>} okText="Lưu" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void submitRoles()}>
        <Form form={rolesForm} layout="vertical" requiredMark={false}>
          <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>{rolesTarget?.displayName} ({rolesTarget?.username})</Text>
          <Form.Item name="isOwner" label="Chủ phòng khám" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="roles" label="Vai trò"><Select mode="multiple" allowClear placeholder="Chưa gán" options={ASSIGNABLE_ROLES.map((role) => ({ value: role, label: roleLabel(role) }))} /></Form.Item>
        </Form>
      </Modal>
      <Modal open={profileTarget !== null} onCancel={() => setProfileTarget(null)} destroyOnHidden title={<ModalTitle icon={<IdcardOutlined />}>Hồ sơ hành nghề</ModalTitle>} okText="Lưu" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void submitProfile()}>
        <Form form={profileForm} layout="vertical" requiredMark={false}>
          <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>{profileTarget?.displayName} ({profileTarget?.username}). Dùng khi kê đơn thuốc điện tử và liên thông Hệ thống đơn thuốc quốc gia.</Text>
          <Form.Item name="practiceLicenseNo" label="Số chứng chỉ hành nghề"><Input maxLength={50} /></Form.Item>
          <Form.Item name="nationalRxCode" label="Mã liên thông bác sĩ" extra="Do Hệ thống đơn thuốc quốc gia cấp; mỗi mã chỉ gán cho một tài khoản."><Input maxLength={50} /></Form.Item>
          <Form.Item name="specialty" label="Chuyên khoa" style={{ marginBottom: 0 }}><Input maxLength={200} /></Form.Item>
        </Form>
      </Modal>
      <Modal open={resetTarget !== null} onCancel={() => setResetTarget(null)} destroyOnHidden title={<ModalTitle icon={<KeyOutlined />}>Đặt lại mật khẩu</ModalTitle>} okText="Đặt lại" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void submitReset()}>
        <Form form={resetForm} layout="vertical" requiredMark={false}>
          <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>{resetTarget?.displayName} ({resetTarget?.username}) sẽ bị đăng xuất và phải dùng mật khẩu mới.</Text>
          <Form.Item name="password" label={required("Mật khẩu mới")} rules={[{ required: true, min: 12, message: "Tối thiểu 12 ký tự." }]}><Input.Password maxLength={128} autoComplete="new-password" /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
