import { notFound, redirect } from "next/navigation";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { getVisit } from "@/server/clinical/application/visit-service";
import { getPrescription } from "@/server/clinical/application/prescription-service";
import { getPatient } from "@/server/clinical/application/patient-service";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { PrismaPrescriptionRepository } from "@/server/clinical/adapters/prisma-prescription-repository";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { formatDateOnlyVi, clinicToday } from "@/shared/clinic-date";
import { PrintTrigger } from "./print-trigger";

function formatMoney(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }
function dateOnly(value: Date) { return value.toISOString().slice(0, 10); }

export default async function VisitPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  const { id } = await params;
  const db = getPrismaClient();
  const visitRepository = new PrismaVisitRepository(db);
  const prescriptionRepository = new PrismaPrescriptionRepository(db);
  const patientRepository = new PrismaPatientRepository(db);

  const visit = await getVisit(id, visitRepository).catch(() => null);
  if (!visit) notFound();
  const [prescription, patient] = await Promise.all([
    getPrescription(id, prescriptionRepository).catch(() => null),
    getPatient(visit.patientId, patientRepository).catch(() => null),
  ]);

  const addressParts = [patient?.address, patient?.ward?.name, patient?.province?.name].filter(Boolean);

  return (
    <div className="print-sheet">
      <PrintTrigger />
      <header className="print-header">
        <div>
          <div className="print-brand">TH CLINIC</div>
          <div className="print-subtitle">Phiếu khám bệnh</div>
        </div>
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
        <div className="print-field"><strong>Lý do khám:</strong> {visit.reasonForVisit || "—"}</div>
        <div className="print-field"><strong>Mô tả bệnh:</strong> {visit.symptoms || "—"}</div>
        <div className="print-field"><strong>Chẩn đoán:</strong> {visit.diagnosis || "—"}</div>
        <div className="print-field"><strong>Kết luận:</strong> {visit.conclusion || "—"}</div>
      </section>

      <section className="print-section">
        <h2 className="print-section-title">Toa thuốc</h2>
        <table className="print-table">
          <thead>
            <tr>
              <th style={{ width: 32 }}>#</th>
              <th>Thuốc</th>
              <th style={{ width: 60 }}>SL</th>
              <th style={{ width: 90 }}>Quy cách</th>
              <th style={{ width: 100 }}>Đơn giá</th>
              <th style={{ width: 110 }}>Thành tiền</th>
              <th>Ghi chú</th>
            </tr>
          </thead>
          <tbody>
            {prescription && prescription.lines.length > 0 ? prescription.lines.map((line, index) => (
              <tr key={line.id}>
                <td>{index + 1}</td>
                <td>{line.medicine.name}</td>
                <td>{line.quantityBase}</td>
                <td>{line.unitBaseSnapshot} x {line.conversionUnitSnapshot}</td>
                <td className="print-money">{formatMoney(line.unitPriceVndSnapshot)}</td>
                <td className="print-money">{formatMoney(line.lineAmountVnd)}</td>
                <td>{line.notes || ""}</td>
              </tr>
            )) : <tr><td colSpan={7} className="print-empty">Không có thuốc trong toa</td></tr>}
          </tbody>
        </table>
        <div className="print-totals">
          <div>Phí dịch vụ: {formatMoney(visit.serviceFeeVnd)} ₫</div>
          <div>Tổng tiền toa: {formatMoney(prescription?.totalAmountVnd ?? 0)} ₫</div>
          <div className="print-grand-total">Tổng cộng: {formatMoney(visit.totalAmountVnd)} ₫</div>
        </div>
      </section>

      <footer className="print-signature">
        <div>Bác sĩ khám</div>
        <div className="print-signature-hint">(Ký, ghi rõ họ tên)</div>
      </footer>
    </div>
  );
}
