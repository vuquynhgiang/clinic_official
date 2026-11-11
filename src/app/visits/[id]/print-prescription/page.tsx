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
import { PrintTrigger } from "../print/print-trigger";

function dateOnly(value: Date) { return value.toISOString().slice(0, 10); }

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
  const identity = await getPrintIdentity(db);
  const [prescription, patient] = await Promise.all([
    getPrescription(id, prescriptionRepository).catch(() => null),
    getPatient(visit.patientId, patientRepository).catch(() => null),
  ]);

  const addressParts = [patient?.address, patient?.ward?.name, patient?.province?.name].filter(Boolean);

  return (
    <div className="print-sheet">
      <PrintTrigger label="In toa" />
      <header className="print-header">
        <PrintBrand identity={identity} subtitle="Đơn thuốc" />
        <div className="print-meta">Ngày in: {formatDateOnlyVi(clinicToday())}</div>
      </header>

      <section className="print-section">
        <div className="print-grid">
          <div><strong>Mã hồ sơ:</strong> {visit.patient.patientCode}</div>
          <div><strong>Ngày khám:</strong> {formatDateOnlyVi(dateOnly(visit.visitDate))}</div>
          <div><strong>Họ tên:</strong> {visit.patient.fullName}</div>
          <div><strong>Giới tính:</strong> {visit.patient.gender}</div>
          <div><strong>Ngày sinh:</strong> {visit.patient.birthDate ? formatDateOnlyVi(dateOnly(visit.patient.birthDate)) : "—"}</div>
          <div><strong>Điện thoại:</strong> {visit.patient.phoneRaw || "—"}</div>
          <div className="print-grid-full"><strong>Địa chỉ:</strong> {addressParts.length ? addressParts.join(", ") : "—"}</div>
        </div>
      </section>

      <section className="print-section">
        <div className="print-field"><strong>Chẩn đoán:</strong> {visit.diagnosis || "—"}</div>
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
              <th>Ghi chú</th>
            </tr>
          </thead>
          <tbody>
            {prescription && prescription.lines.length > 0 ? prescription.lines.map((line, index) => (
              <tr key={line.id}>
                <td>{index + 1}</td>
                <td>{line.medicine.name}{line.externalPurchase ? " (mua ngoài)" : ""}</td>
                <td>{line.quantityBase}</td>
                <td>{line.unitBaseSnapshot} x {line.conversionUnitSnapshot}</td>
                <td>{line.notes || ""}</td>
              </tr>
            )) : <tr><td colSpan={5} className="print-empty">Không có thuốc trong toa</td></tr>}
          </tbody>
        </table>
      </section>

      <footer className="print-signature">
        <div>Bác sĩ khám</div>
        <div className="print-signature-hint">(Ký, ghi rõ họ tên)</div>
      </footer>
    </div>
  );
}
