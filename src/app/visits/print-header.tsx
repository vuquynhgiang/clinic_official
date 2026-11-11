import type { PrintIdentity } from "@/server/settings/application/print-identity";

/** Đầu phiếu căn giữa (phiếu khám, kết quả cận lâm sàng): tên, khẩu hiệu, giờ làm việc, địa chỉ, liên hệ; dòng nào chưa nhập thì không in. */
export function ClinicLetterhead({ identity }: { identity: PrintIdentity }) {
  return (
    <header className="print-clinic-header">
      {identity.logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- logo từ API riêng, không qua trình tối ưu ảnh của Next
        <img src={identity.logoUrl} alt="" className="print-logo print-logo-center" />
      )}
      <div className="print-clinic-name">{identity.name.toUpperCase()}</div>
      {identity.tagline && <div className="print-clinic-tagline">{identity.tagline}</div>}
      {identity.workingHours && <div className="print-clinic-hours">{identity.workingHours}</div>}
      {identity.address && <div className="print-clinic-address">Địa chỉ: {identity.address}</div>}
      {identity.contact && <div className="print-clinic-contact">Sđt: {identity.contact}</div>}
    </header>
  );
}

/** Đầu phiếu gọn (toa, chỉ định, phiếu thu): tên phòng khám, tên phiếu và một dòng địa chỉ, liên hệ. */
export function PrintBrand({ identity, subtitle }: { identity: PrintIdentity; subtitle: string }) {
  const info = [identity.address, identity.contact].filter(Boolean).join(" · ");
  return (
    <div className="print-brand-row">
      {identity.logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- logo từ API riêng, không qua trình tối ưu ảnh của Next
        <img src={identity.logoUrl} alt="" className="print-logo" />
      )}
      <div>
        <div className="print-brand">{identity.name}</div>
        <div className="print-subtitle">{subtitle}</div>
        {info && <div className="print-brand-info">{info}</div>}
      </div>
    </div>
  );
}

/** Dòng "Nơi, ngày ..." phía trên chữ ký; chưa nhập nơi ký thì chỉ ghi "Ngày". */
export const signDateLine = (identity: PrintIdentity, date: string) => `${identity.signPlace ? `${identity.signPlace}, ngày` : "Ngày"} ${date}`;
