"use client";

import { useState } from "react";
import { App, Button, Switch } from "antd";
import { SyncOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { Note } from "@/app/components/note";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { formatClinicDateTime } from "@/shared/queue-timing";

type Status = { configured: boolean; enabled: boolean; lastRunAt: string | null; lastError: string | null; linkedPatients: number };
type Outcome = { status: "DISABLED" | "BUSY" } | { status: "OK"; pushed: number; linksPulled: number; morePending: boolean } | { status: "ERROR"; code: string; message: string };

const row = { display: "grid", gridTemplateColumns: "200px minmax(0, 1fr)", alignItems: "center", gap: 12, padding: "12px 0", borderBottom: "1px solid var(--line)" } as const;

/** Kết nối app bệnh nhân: bật hoặc tắt, đồng bộ ngay, và trạng thái lần đồng bộ gần nhất. Chỉ chủ phòng khám (org.manage) đổi được. */
export function PatientAppView({ initial }: { initial: Status }) {
  const { message } = App.useApp();
  const locked = useWriteLocked("org.manage", useSubscriptionReadOnly());
  const [status, setStatus] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function act(action: "enable" | "disable" | "sync") {
    setBusy(true);
    const response = await apiFetch<Status & { outcome?: Outcome }>("/api/patient-app", { method: "POST", body: { action } });
    setBusy(false);
    if (!response.ok) { message.error(apiErrorMessage(response, "Không thực hiện được.")); return; }
    setStatus(response.data);
    const outcome = response.data.outcome;
    if (outcome?.status === "OK") message.success(`Đã đồng bộ: ${outcome.pushed} hồ sơ gửi đi, ${outcome.linksPulled} liên kết nhận về.`);
    else if (outcome?.status === "ERROR") message.error(outcome.message);
    else if (outcome?.status === "BUSY") message.info("Đang có một lượt đồng bộ khác chạy.");
  }

  return (
    <div style={{ display: "grid", gap: 4 }}>
      <div style={row}>
        <span>Kết nối app bệnh nhân</span>
        <span style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <Switch checked={status.enabled} loading={busy} disabled={locked || busy || (!status.configured && !status.enabled)} onChange={(checked) => void act(checked ? "enable" : "disable")} aria-label="Kết nối app bệnh nhân" title={locked ? READ_ONLY_HINT : undefined} />
          <Note>{status.enabled ? "Đang bật: số điện thoại của hồ sơ bệnh nhân được băm và gửi để bệnh nhân nhận ra hồ sơ của mình trên app." : "Đang tắt: không gửi gì ra ngoài."}</Note>
        </span>
      </div>
      {!status.configured && <Note>Chưa cấu hình dịch vụ app bệnh nhân (biến PATIENT_API_URL và khóa dịch vụ Ecosystem), nên chưa bật được.</Note>}
      <div style={row}>
        <span>Đồng bộ</span>
        <span style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <Button icon={<SyncOutlined />} loading={busy} disabled={locked || !status.enabled} onClick={() => void act("sync")}>Đồng bộ ngay</Button>
          <Note>{status.lastRunAt ? `Lần gần nhất: ${formatClinicDateTime(status.lastRunAt)}. ` : "Chưa đồng bộ lần nào. "}Tự đồng bộ nền sau khi thêm hoặc sửa hồ sơ bệnh nhân.</Note>
        </span>
      </div>
      {status.lastError && <Note tone="danger">Lần đồng bộ gần nhất lỗi: {status.lastError}</Note>}
      <div style={row}>
        <span>Hồ sơ đã liên kết</span>
        <span>{status.linkedPatients} <Note style={{ display: "inline" }}>hồ sơ bệnh nhân đã được xác nhận trên app.</Note></span>
      </div>
    </div>
  );
}
