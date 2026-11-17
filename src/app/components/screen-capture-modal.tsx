"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Modal, Select, Space } from "antd";
import { CameraOutlined, DesktopOutlined } from "@ant-design/icons";
import { ModalTitle } from "@/app/components/modal-title";

type Device = { deviceId: string; label: string };

/**
 * Chụp ảnh từ màn hình/cửa sổ (máy siêu âm hiển thị trên máy tính) hoặc từ thiết bị video (cổng capture HDMI/USB).
 * Luồng hình giữ mở để chụp liên tiếp nhiều ảnh; mỗi lần bấm Chụp gọi `onCapture` với tệp JPEG.
 */
export function ScreenCaptureModal({ open, onClose, onCapture, captured }: { open: boolean; onClose: () => void; onCapture: (file: File) => Promise<void>; captured: number }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [devices, setDevices] = useState<Device[]>([]);
  const [deviceId, setDeviceId] = useState<string | undefined>();

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setLive(false);
  }, []);

  const attach = useCallback((next: MediaStream) => {
    stop();
    stream.current = next;
    next.getVideoTracks()[0]?.addEventListener("ended", () => { stream.current = null; setLive(false); });
    if (video.current) { video.current.srcObject = next; void video.current.play().catch(() => undefined); }
    setLive(true);
  }, [stop]);

  useEffect(() => { if (!open) { const timer = window.setTimeout(stop, 0); return () => window.clearTimeout(timer); } }, [open, stop]);
  useEffect(() => stop, [stop]);

  async function shareScreen() {
    setError("");
    try {
      attach(await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }));
    } catch (caught) {
      if (!(caught instanceof DOMException && caught.name === "NotAllowedError")) setError("Không thể chia sẻ màn hình. Hãy dùng Chrome hoặc Edge và cho phép trình duyệt.");
    }
  }

  async function openDevice(id: string | undefined) {
    setError("");
    try {
      const next = await navigator.mediaDevices.getUserMedia({ video: id ? { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      attach(next);
      const all = (await navigator.mediaDevices.enumerateDevices()).filter((item) => item.kind === "videoinput");
      setDevices(all.map((item, index) => ({ deviceId: item.deviceId, label: item.label || `Thiết bị video ${index + 1}` })));
      setDeviceId(id ?? next.getVideoTracks()[0]?.getSettings().deviceId);
    } catch {
      setError("Không mở được thiết bị video. Kiểm tra cáp capture và quyền camera của trình duyệt.");
    }
  }

  async function snap() {
    const element = video.current;
    if (!element || !element.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = element.videoWidth; canvas.height = element.videoHeight;
    canvas.getContext("2d")?.drawImage(element, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!blob) { setError("Không chụp được ảnh."); return; }
    setBusy(true); setError("");
    try { await onCapture(new File([blob], `sieu-am-${Date.now()}.jpg`, { type: "image/jpeg" })); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể lưu ảnh."); }
    finally { setBusy(false); }
  }

  return (
    <Modal
      centered open={open} onCancel={onClose} width={860} destroyOnHidden footer={<Button onClick={onClose}>Xong{captured > 0 ? ` (${captured} ảnh)` : ""}</Button>}
      title={<ModalTitle icon={<CameraOutlined />}>Chụp ảnh từ máy</ModalTitle>}
    >
      <div style={{ display: "grid", gap: 12 }}>
        <Space wrap>
          <Button icon={<DesktopOutlined />} onClick={() => void shareScreen()}>Chia sẻ màn hình / cửa sổ</Button>
          <Button onClick={() => void openDevice(undefined)}>Dùng cổng capture (thiết bị video)</Button>
          {devices.length > 1 && <Select style={{ minWidth: 220 }} value={deviceId} options={devices.map((item) => ({ value: item.deviceId, label: item.label }))} onChange={(value) => void openDevice(value)} />}
        </Space>
        <div style={{ background: "#000", borderRadius: 8, minHeight: 240, display: "grid", placeItems: "center", overflow: "hidden" }}>
          <video ref={video} muted playsInline style={{ width: "100%", maxHeight: "55vh", objectFit: "contain", display: live ? "block" : "none" }} />
          {!live && <span style={{ color: "#9aa", padding: 24 }}>Chọn nguồn hình để bắt đầu</span>}
        </div>
        {error && <span style={{ color: "var(--danger)", fontSize: 13 }}>{error}</span>}
        <Button type="primary" size="large" icon={<CameraOutlined />} disabled={!live} loading={busy} onClick={() => void snap()}>Chụp ảnh</Button>
        <span style={{ color: "var(--muted)", fontSize: 12 }}>Có thể chụp nhiều ảnh liên tiếp, ảnh được lưu vào kết quả ngay. Chọn ảnh nào đưa lên phiếu in ở cửa sổ kết quả.</span>
      </div>
    </Modal>
  );
}
