"use client";
/* eslint-disable @next/next/no-img-element -- xem trước logo tải từ API theo phòng khám */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, ColorPicker, Space, Tooltip, Typography, Upload } from "antd";
import { CheckOutlined, UploadOutlined } from "@ant-design/icons";
import { DEFAULT_BRAND_LOGO, useBrandLogo } from "@/app/components/brand";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { BRAND_PRESETS, DEFAULT_BRAND_COLOR } from "@/shared/brand-palette";

const { Text } = Typography;
const row = { display: "grid", gridTemplateColumns: "180px minmax(0, 1fr)", alignItems: "center", gap: 12, padding: "12px 0", borderBottom: "1px solid var(--line)" } as const;

/**
 * Nhận diện thương hiệu của phòng khám: logo (thanh bên, avatar Trợ lý) và màu chủ đạo của hệ thống. Lưu ngay khi đổi (không qua nút Lưu chung)
 * và áp dụng sau khi tải lại khung trang; "Mặc định" trả về logo và màu teal của TH Clinic.
 */
export function BrandSection({ initialColor }: { initialColor: string | null }) {
  const { message } = App.useApp();
  const router = useRouter();
  const logoUrl = useBrandLogo();
  const locked = useWriteLocked("org.manage", useSubscriptionReadOnly());
  const [color, setColor] = useState<string | null>(initialColor);
  const [busy, setBusy] = useState<"logo" | "color" | null>(null);

  async function call(kind: "logo" | "color", request: () => Promise<Response>, done: string) {
    setBusy(kind);
    try {
      const response = await request();
      const body = await response.json().catch(() => null) as { color?: string | null; error?: { message?: string } } | null;
      if (!response.ok) { message.error(body?.error?.message ?? "Không thể lưu."); return; }
      if (kind === "color") setColor(body?.color ?? null);
      message.success(done);
      router.refresh();
    } catch { message.error("Không kết nối được máy chủ."); }
    finally { setBusy(null); }
  }
  const saveColor = (next: string | null) => call("color", () => fetch("/api/settings/brand", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ color: next }) }), next ? "Đã đổi màu chủ đạo." : "Đã về màu mặc định.");
  const uploadLogo = (file: File) => { const form = new FormData(); form.append("logo", file); return call("logo", () => fetch("/api/settings/brand/logo", { method: "POST", body: form }), "Đã đổi logo."); };
  const removeLogo = () => call("logo", () => fetch("/api/settings/brand/logo", { method: "DELETE" }), "Đã về logo mặc định.");
  const current = color ?? DEFAULT_BRAND_COLOR;
  const lockHint = locked ? READ_ONLY_HINT : undefined;

  return (
    <section aria-labelledby="settings-brand">
      <h2 id="settings-brand" style={{ fontSize: 16, margin: "0 0 4px" }}>Nhận diện thương hiệu</h2>
      <div style={row}>
        <span>Logo</span>
        <Space wrap align="center" size={12}>
          <span style={{ display: "inline-grid", placeItems: "center", width: 56, height: 56, borderRadius: 12, border: "1px solid var(--line)", background: "var(--surface)" }}>
            <img src={logoUrl} alt="Logo phòng khám" width={44} height={44} style={{ objectFit: "contain" }} />
          </span>
          <Upload accept="image/png,image/jpeg,image/webp,image/svg+xml" showUploadList={false} disabled={locked || busy !== null} beforeUpload={(file) => { void uploadLogo(file as File); return false; }}>
            <Button icon={<UploadOutlined />} loading={busy === "logo"} disabled={locked} title={lockHint}>Tải logo lên</Button>
          </Upload>
          {logoUrl !== DEFAULT_BRAND_LOGO && <Button type="link" disabled={locked || busy !== null} onClick={() => void removeLogo()}>Dùng logo mặc định</Button>}
          <Text type="secondary" style={{ fontSize: 12 }}>PNG, JPG, WebP hoặc SVG, tối đa 2 MB; nên dùng ảnh vuông nền trong suốt. Hiện ở thanh bên và avatar Trợ lý.</Text>
        </Space>
      </div>
      <div style={row}>
        <span>Màu chủ đạo</span>
        <Space wrap align="center" size={10}>
          {BRAND_PRESETS.map((preset) => {
            const selected = current === preset.color;
            return (
              <Tooltip key={preset.color} title={preset.label}>
                <button type="button" aria-label={preset.label} aria-pressed={selected} disabled={locked || busy !== null} onClick={() => void saveColor(preset.color === DEFAULT_BRAND_COLOR ? null : preset.color)}
                  style={{ width: 28, height: 28, borderRadius: 999, border: selected ? "2px solid var(--ink)" : "2px solid transparent", outline: "1px solid var(--line)", background: preset.color, color: "var(--on-primary)", cursor: locked ? "not-allowed" : "pointer", display: "inline-grid", placeItems: "center", padding: 0 }}>
                  {selected && <CheckOutlined style={{ fontSize: 12 }} />}
                </button>
              </Tooltip>
            );
          })}
          <ColorPicker value={current} disabledAlpha disabled={locked || busy !== null} onChangeComplete={(value) => { const hex = value.toHexString().toLowerCase(); if (hex !== current) void saveColor(hex === DEFAULT_BRAND_COLOR ? null : hex); }} showText />
          {color && <Button type="link" disabled={locked || busy !== null} onClick={() => void saveColor(null)}>Về mặc định</Button>}
          <Text type="secondary" style={{ fontSize: 12 }}>Áp dụng cho nút, liên kết, trạng thái đang chọn ở cả giao diện sáng và tối.</Text>
        </Space>
      </div>
    </section>
  );
}
