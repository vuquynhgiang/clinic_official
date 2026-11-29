"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Modal, Select, Space } from "antd";
import { CameraOutlined, DesktopOutlined } from "@ant-design/icons";
import { ModalTitle } from "@/app/components/modal-title";

type Device = { deviceId: string; label: string };

/** Camera tích hợp của máy tính (không phải cổng capture của máy siêu âm). */
const isBuiltInCamera = (label: string) => /facetime|macbook|desk ?view|built-?in|integrated|webcam|tích hợp|iphone|continuity/i.test(label);
/** Tên thường gặp của bộ chuyển hình máy siêu âm sang USB (vd "AV TO USB2.0", "USB Video", "HDMI Capture", "Cam Link"). */
const looksLikeCapture = (label: string) => /\bav\b|usb|capture|hdmi|composite|s-?video|cam ?link|elgato|uvc|grabber/i.test(label);
/** Chọn nguồn hình của máy siêu âm: ưu tiên tên giống bộ capture, sau đó mọi thiết bị không phải camera của máy tính. */
const pickCaptureDevice = (devices: MediaDeviceInfo[]) =>
  devices.find((item) => looksLikeCapture(item.label) && !isBuiltInCamera(item.label)) ?? devices.find((item) => !isBuiltInCamera(item.label));

function deviceErrorMessage(caught: unknown): string {
  const name = caught instanceof DOMException ? caught.name : "";
  if (name === "NotAllowedError") return "Chưa có quyền dùng camera. Bấm biểu tượng ổ khóa trên thanh địa chỉ để cho phép Camera; trên macOS còn cần bật trình duyệt trong Cài đặt hệ thống → Quyền riêng tư & Bảo mật → Camera.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "Không tìm thấy thiết bị video. Kiểm tra cáp capture đã cắm vào máy tính.";
  if (name === "NotReadableError" || name === "AbortError") return "Thiết bị video đang bị ứng dụng khác dùng (QuickTime, Zoom, OBS…). Đóng ứng dụng đó rồi thử lại.";
  return "Không mở được thiết bị video. Kiểm tra cáp capture và quyền camera của trình duyệt.";
}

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
  /** Đang chờ trình duyệt mở thiết bị; lâu thì thường là đang chờ người dùng bấm Cho phép ở hộp hỏi quyền camera. */
  const [opening, setOpening] = useState(false);
  const [slow, setSlow] = useState(false);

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
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Trình duyệt chặn camera ở địa chỉ này (cần HTTPS hoặc localhost). Hãy dùng Chrome hoặc Edge và mở bằng địa chỉ https:// của phòng khám.");
      return;
    }
    setOpening(true); setSlow(false);
    const slowTimer = window.setTimeout(() => setSlow(true), 3000);
    const request = (target: string | undefined) => navigator.mediaDevices.getUserMedia({ video: target ? { deviceId: { exact: target }, width: { ideal: 1920 }, height: { ideal: 1080 } } : true, audio: false });
    try {
      let next = await request(id);
      // Tên thiết bị chỉ đọc được sau khi đã cấp quyền camera, nên liệt kê sau lần mở đầu.
      const all = (await navigator.mediaDevices.enumerateDevices()).filter((item) => item.kind === "videoinput");
      let current = next.getVideoTracks()[0]?.getSettings().deviceId;
      // Bấm "Dùng cổng capture" mà không chọn thiết bị: ưu tiên bộ capture (máy siêu âm), không lấy camera tích hợp của laptop.
      const capture = !id ? pickCaptureDevice(all) : undefined;
      if (capture && capture.deviceId !== current) {
        next.getTracks().forEach((track) => track.stop());
        next = await request(capture.deviceId);
        current = capture.deviceId;
      }
      attach(next);
      setDevices(all.map((item, index) => ({ deviceId: item.deviceId, label: item.label || `Thiết bị video ${index + 1}` })));
      setDeviceId(current);
    } catch (caught) {
      setError(deviceErrorMessage(caught));
    } finally {
      window.clearTimeout(slowTimer);
      setOpening(false); setSlow(false);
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
          <Button loading={opening} onClick={() => void openDevice(undefined)}>Dùng cổng capture (thiết bị video)</Button>
          {devices.length > 0 && <Select style={{ minWidth: 220 }} value={deviceId} options={devices.map((item) => ({ value: item.deviceId, label: item.label }))} onChange={(value) => void openDevice(value)} />}
        </Space>
        <div style={{ background: "var(--media-bg)", borderRadius: 8, minHeight: 240, display: "grid", placeItems: "center", overflow: "hidden" }}>
          <video ref={video} muted playsInline style={{ width: "100%", maxHeight: "55vh", objectFit: "contain", display: live ? "block" : "none" }} />
          {!live && <span style={{ color: "var(--on-media-muted)", padding: 24, textAlign: "center" }}>{!opening ? "Chọn nguồn hình để bắt đầu" : slow ? "Trình duyệt đang chờ bạn cho phép dùng camera: bấm “Cho phép” ở hộp hỏi quyền cạnh thanh địa chỉ (hoặc biểu tượng camera trên thanh địa chỉ)." : "Đang mở thiết bị video…"}</span>}
        </div>
        {error && <span style={{ color: "var(--danger)", fontSize: 13 }}>{error}</span>}
        <Button type="primary" size="large" icon={<CameraOutlined />} disabled={!live} loading={busy} onClick={() => void snap()}>Chụp ảnh</Button>
        <span style={{ color: "var(--muted)", fontSize: 12 }}>Có thể chụp nhiều ảnh liên tiếp, ảnh được lưu vào kết quả ngay. Chọn ảnh nào đưa lên phiếu in ở cửa sổ kết quả.</span>
      </div>
    </Modal>
  );
}
