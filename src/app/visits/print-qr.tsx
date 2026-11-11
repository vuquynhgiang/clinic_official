import QRCode from "qrcode";

/** Mã QR (SVG nhúng thẳng, không cần tải ảnh) của mã phiếu ở góc phải đầu phiếu; quét để tra cứu phiếu tại quầy. */
export async function PrintQr({ value }: { value: string }) {
  if (!value) return null;
  const svg = await QRCode.toString(value, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
  return <div className="print-qr" role="img" aria-label={`Mã QR ${value}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}
