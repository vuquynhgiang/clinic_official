"use client";

import { useEffect, useState } from "react";
import { FilePdfOutlined, PrinterOutlined } from "@ant-design/icons";

/** Tên file PDF gợi ý lấy từ tiêu đề trang (tên bệnh nhân, ngày hoặc dịch vụ), bỏ ký tự không hợp lệ. */
const pdfFileName = () => `${document.title.replace(/[/\\:*?"<>|]/g, " ").replace(/\s+/g, " ").trim() || "phieu-in"}.pdf`;

/**
 * Dựng phiếu thành PDF ngay trên trình duyệt (chữ được chụp thành ảnh nên không chọn được), cắt trang theo khổ giấy của mẫu. Hai thư viện chỉ tải khi bấm
 * nút để các trang khác không nặng thêm.
 */
async function downloadPdf() {
  const sheet = document.querySelector<HTMLElement>(".print-sheet");
  if (!sheet) return;
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas-pro"), import("jspdf")]);
  const canvas = await html2canvas(sheet, { scale: 2, backgroundColor: "#ffffff", useCORS: true, ignoreElements: (element) => element.classList.contains("no-print") });
  const format = sheet.dataset.paper === "A5" ? "a5" : "a4";
  const pdf = new jsPDF({ unit: "mm", format, orientation: "portrait" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const imageHeight = (canvas.height * pageWidth) / canvas.width;
  const image = canvas.toDataURL("image/jpeg", 0.92);
  let offset = 0;
  do {
    if (offset > 0) pdf.addPage();
    pdf.addImage(image, "JPEG", 0, -offset, pageWidth, imageHeight);
    offset += pageHeight;
  } while (offset < imageHeight - 1);
  pdf.save(pdfFileName());
}

export function PrintTrigger({ label = "In phiếu" }: { label?: string }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => { window.print(); }, 200);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      <button type="button" className="print-trigger-button no-print" onClick={() => window.print()}>
        <PrinterOutlined /> {label}
      </button>
      <button type="button" className="print-trigger-button print-trigger-pdf no-print" disabled={busy} onClick={() => { setBusy(true); void downloadPdf().catch(() => undefined).finally(() => setBusy(false)); }}>
        <FilePdfOutlined /> {busy ? "Đang tạo PDF..." : "Tải PDF"}
      </button>
    </>
  );
}
