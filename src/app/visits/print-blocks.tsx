import type { ReactNode } from "react";
import { PATIENT_FIELDS, type PatientFieldKey, type PrintSigner, type PrintTemplate } from "@/shared/print-templates";

/** Vỏ của một phiếu in: áp khổ giấy và cỡ chữ của mẫu. */
export function PrintSheet({ template, className = "", pageStyle = true, qrSample = false, children }: { template: PrintTemplate; className?: string; pageStyle?: boolean; qrSample?: boolean; children: ReactNode }) {
  return (
    <div data-paper={template.paper} className={`print-sheet print-paper-${template.paper.toLowerCase()} print-font-${template.fontSize.toLowerCase()} ${className}`.trim()}>
      {pageStyle && <style>{`@page { size: ${template.paper}; margin: 12mm; }`}</style>}
      {qrSample && template.showQr && <div className="print-qr print-qr-sample" aria-hidden>QR</div>}
      {children}
    </div>
  );
}

/** Khối thông tin bệnh nhân và phiếu theo đúng các trường, đúng thứ tự trong mẫu; trường chưa có dữ liệu hiện "—". */
export function PrintPatientBlock({ fields, values, className = "print-info-grid" }: { fields: readonly PatientFieldKey[]; values: Partial<Record<PatientFieldKey, string>>; className?: string }) {
  if (fields.length === 0) return null;
  return (
    <div className={className}>
      {fields.map((key) => (
        <div key={key} className={PATIENT_FIELDS[key].wide ? "print-info-span2 print-grid-full" : undefined}><strong>{PATIENT_FIELDS[key].label}:</strong> {values[key]?.trim() || "—"}</div>
      ))}
    </div>
  );
}

/** Khối chữ ký cuối phiếu: mỗi người ký một cột (chức danh, chỗ ký, họ tên), căn đều; có dòng ngày tháng phía trên khi truyền vào. */
export function PrintSignatures({ signers, names, dateLine }: { signers: readonly PrintSigner[]; names: Partial<Record<PrintSigner["key"], string>>; dateLine?: string }) {
  if (signers.length === 0) return null;
  return (
    <section className="print-signers">
      {dateLine && <div className="print-date print-signers-date">{dateLine}</div>}
      <div className="print-signers-row" style={{ gridTemplateColumns: `repeat(${signers.length}, minmax(0, 1fr))` }}>
        {signers.map((signer) => (
          <div key={signer.key} className="print-signer">
            <div className="print-signature-title">{signer.label}</div>
            <div className="print-signature-hint">(Ký, ghi rõ họ tên)</div>
            <div className="print-signature-space" />
            <div className="print-signature-name">{names[signer.key] ?? ""}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
