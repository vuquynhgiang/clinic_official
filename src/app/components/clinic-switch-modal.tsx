"use client";

import { useEffect, useState } from "react";
import { Modal, Spin, Typography } from "antd";
import { RightOutlined, SwapOutlined } from "@ant-design/icons";
import { ModalTitle } from "@/app/components/modal-title";
import { roleSummary } from "@/shared/ecosystem-roles";
import type { ClinicSwitchResult, SwitchableClinic } from "@/server/auth/application/clinic-switch";

const { Text } = Typography;
const STATUS_LABEL: Record<string, string> = { TRIAL: "Dùng thử", ACTIVE: "Đang hoạt động", GRACE_PERIOD: "Đang gia hạn", SUSPENDED: "Tạm ngưng" };
const MESSAGE: Record<Exclude<ClinicSwitchResult["kind"], "ok">, string> = {
  not_configured: "Phòng khám này chưa bật đăng nhập bằng tài khoản hệ thống.",
  local_account: "Bạn đang dùng tài khoản riêng của phòng khám này. Đăng nhập bằng tài khoản hệ thống (email) để đổi qua lại các phòng khám.",
  unavailable: "Không kết nối được hệ thống để lấy danh sách phòng khám. Thử lại sau.",
};

/**
 * Popup "Đổi phòng khám" (một tài khoản hệ thống cho nhiều phòng khám). Bấm phòng khám khác là đi qua đăng nhập một lần của phòng khám đó:
 * phiên tài khoản hệ thống còn hạn thì vào thẳng, không gõ lại mật khẩu; phiên ở phòng khám hiện tại vẫn giữ (mỗi phòng khám một tên miền).
 */
export function ClinicSwitchModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [result, setResult] = useState<ClinicSwitchResult | null>(null);
  const [going, setGoing] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => { setResult(null); setGoing(null); }, 0);
    fetch("/api/auth/clinics", { cache: "no-store" })
      .then(async (response) => (response.ok ? (await response.json()) as ClinicSwitchResult : { kind: "unavailable" as const }))
      .catch(() => ({ kind: "unavailable" as const }))
      .then((body) => { if (!cancelled) setResult(body); });
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [open]);

  function go(clinic: SwitchableClinic) {
    if (clinic.current) { onClose(); return; }
    setGoing(clinic.tenantId);
    window.location.assign(clinic.switchUrl);
  }

  return (
    <Modal open={open} onCancel={onClose} footer={null} centered width={480} destroyOnHidden title={<ModalTitle icon={<SwapOutlined />}>Đổi phòng khám</ModalTitle>}>
      {!result && <div style={{ display: "grid", placeItems: "center", padding: 32 }}><Spin /></div>}
      {result && result.kind !== "ok" && <Text type="secondary">{MESSAGE[result.kind]}</Text>}
      {result?.kind === "ok" && result.items.length === 0 && <Text type="secondary">Tài khoản chưa thuộc phòng khám nào khác.</Text>}
      {result?.kind === "ok" && result.items.length > 0 && (
        <div className="clinic-switch-list">
          {result.items.map((clinic) => (
            <button key={clinic.tenantId} type="button" className={`clinic-switch-item${clinic.current ? " is-current" : ""}`} onClick={() => go(clinic)} disabled={going !== null} aria-current={clinic.current ? "true" : undefined}>
              <span className="clinic-switch-avatar" aria-hidden>{clinic.name.replace(/^phòng khám\s+/i, "").trim().charAt(0).toUpperCase() || "P"}</span>
              <span className="cell-stack" style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                <Text strong ellipsis>{clinic.name}</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>{roleSummary(clinic.isOwner, clinic.roles)} · {STATUS_LABEL[clinic.status] ?? clinic.status}</Text>
              </span>
              {clinic.current
                ? <Text type="secondary" style={{ fontSize: 12 }}>Đang dùng</Text>
                : going === clinic.tenantId ? <Spin size="small" /> : <RightOutlined style={{ color: "var(--muted)" }} aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
