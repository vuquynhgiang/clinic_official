import { describeDose } from "@/shared/national-prescription";
import { notFound, redirect } from "next/navigation";
import { PrintBrand } from "../../print-header";
import { getPrintIdentity } from "@/server/settings/application/print-identity";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { getVisit } from "@/server/clinical/application/visit-service";
import { getPrescription } from "@/server/clinical/application/prescription-service";
import { getPatient } from "@/server/clinical/application/patient-service";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { PrismaPrescriptionRepository } from "@/server/clinical/adapters/prisma-prescription-repository";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { formatDateOnlyVi, clinicToday } from "@/shared/clinic-date";
import { PrintQr } from "../../print-qr";
import { PrintTrigger } from "../print/print-trigger";
import { PrintPatientBlock, PrintSheet, PrintSignatures } from "../../print-blocks";
import { buildPrintValues, loadSignerNames, visitIssuedAt } from "@/server/clinical/application/print-data";
import { getPrintTemplate } from "@/server/settings/application/print-templates";

export default async function PrescriptionPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  // Bản in thuộc một nhóm dữ liệu của phiếu: thiếu quyền xem nhóm đó thì chuyển tới trang 403.
  if (!await requirePagePermission("prescription.view")) redirect("/login");
  const { id } = await params;
  const db = getPrismaClient();
  const visitRepository = new PrismaVisitRepository(db);
  const prescriptionRepository = new PrismaPrescriptionRepository(db);
  const patientRepository = new PrismaPatientRepository(db);

  const visit = await getVisit(id, visitRepository).catch(() => null);
  if (!visit) notFound();
  const issuedAt = await visitIssuedAt(db, id);
  const [identity, template] = await Promise.all([getPrintIdentity(db, issuedAt), getPrintTemplate(db, "PRESCRIPTION", issuedAt)]);
  const [prescription, patient] = await Promise.all([
    getPrescription(id, prescriptionRepository).catch(() => null),
    getPatient(visit.patientId, patientRepository).catch(() => null),
  ]);

  const signerNames = await loadSignerNames(db, { visitId: id, patientName: patient?.fullName ?? "", printerName: doctor.displayName });

  return (
    <PrintSheet template={template}>
      <PrintTrigger label="In toa" />
      {template.showQr && <PrintQr value={visit.visitCode ?? ""} />}
      <header className="print-header">
        <PrintBrand identity={identity} subtitle="Đơn thuốc" />
        <div className="print-meta">Ngày in: {formatDateOnlyVi(clinicToday())}</div>
      </header>

      <section className="print-section">
        <PrintPatientBlock className="print-grid" fields={template.patientFields} values={buildPrintValues(patient, visit)} />
      </section>

      <section className="print-section">
        <h2 className="print-section-title">Đơn thuốc</h2>
        <table className="print-table">
          <thead>
            <tr>
              <th style={{ width: 32 }}>#</th>
              <th>Thuốc</th>
              <th style={{ width: 60 }}>SL</th>
              <th style={{ width: 90 }}>Quy cách</th>
              <th>Cách dùng</th>
            </tr>
          </thead>
          <tbody>
            {prescription && prescription.lines.length > 0 ? prescription.lines.map((line, index) => (
              <tr key={line.id}>
                <td>{index + 1}</td>
                <td>{line.medicine.name}{line.externalPurchase ? " (mua ngoài)" : ""}</td>
                <td>{line.quantityBase}</td>
                <td>{line.unitBaseSnapshot} x {line.conversionUnitSnapshot}</td>
                <td>{[describeDose(line, line.quantityUnit, null), line.notes].filter(Boolean).join(". ")}</td>
              </tr>
            )) : <tr><td colSpan={5} className="print-empty">Không có thuốc trong toa</td></tr>}
          </tbody>
        </table>
      </section>

      <PrintSignatures signers={template.signers} names={signerNames} />
    </PrintSheet>
  );
}
