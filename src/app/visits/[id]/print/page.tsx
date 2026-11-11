import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { getVisit } from "@/server/clinical/application/visit-service";
import { getPatient } from "@/server/clinical/application/patient-service";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { formatDateOnlyVi, clinicToday } from "@/shared/clinic-date";
import { PrintQr } from "../../print-qr";
import { PrintTrigger } from "./print-trigger";
import { ClinicLetterhead, signDateLine } from "../../print-header";
import { PrintPatientBlock, PrintSheet, PrintSignatures } from "../../print-blocks";
import { buildPrintValues, loadSignerNames, visitIssuedAt } from "@/server/clinical/application/print-data";
import { getPrintTemplate } from "@/server/settings/application/print-templates";
import { getPrintIdentity } from "@/server/settings/application/print-identity";


// Tên gợi ý khi lưu PDF theo trình duyệt lấy từ document.title lúc window.print() chạy —
// đặt title động theo tên bệnh nhân + ngày khám thay vì title mặc định "TH Clinic".
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const db = getPrismaClient();
  const visit = await getVisit(id, new PrismaVisitRepository(db)).catch(() => null);
  if (!visit) return {};
  const patient = await getPatient(visit.patientId, new PrismaPatientRepository(db)).catch(() => null);
  if (!patient) return {};
  const visitDateStr = visit.visitDate.toISOString().slice(0, 10).split("-").reverse().join("-");
  // Loại ký tự không hợp lệ cho tên file (Windows: / \ : * ? " < > |).
  const safeName = patient.fullName.replace(/[/\\:*?"<>|]/g, " ").trim();
  return { title: { absolute: `${safeName} - ${visitDateStr}` } };
}

export default async function VisitPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  // Bản in thuộc một nhóm dữ liệu của phiếu: thiếu quyền xem nhóm đó thì chuyển tới trang 403.
  if (!await requirePagePermission("visit.clinical.view")) redirect("/login");
  const { id } = await params;
  const db = getPrismaClient();
  const visitRepository = new PrismaVisitRepository(db);
  const patientRepository = new PrismaPatientRepository(db);

  const visit = await getVisit(id, visitRepository).catch(() => null);
  if (!visit) notFound();
  const patient = await getPatient(visit.patientId, patientRepository).catch(() => null);


  const issuedAt = await visitIssuedAt(db, id);
  const [identity, template] = await Promise.all([getPrintIdentity(db, issuedAt), getPrintTemplate(db, "VISIT", issuedAt)]);
  const signerNames = await loadSignerNames(db, { visitId: id, patientName: patient?.fullName ?? "", printerName: doctor.displayName });
  const [revisitCount, attachment] = await Promise.all([
    db.visit.count({ where: { patientId: visit.patientId, visitDate: { lte: visit.visitDate } } }),
    db.visitAttachment.findFirst({ where: { visitId: id }, orderBy: { createdAt: "asc" }, select: { id: true } }),
  ]);

  return (
    <PrintSheet template={template} className="print-sheet-ultrasound">
      <PrintTrigger />
      {template.showQr && <PrintQr value={visit.visitCode ?? ""} />}
      <div className="print-top-row">
        <div className="print-visit-code">{visit.visitCode ?? ""}</div>
        <div className="print-revisit">Tái khám lần {revisitCount}</div>
      </div>

      <ClinicLetterhead identity={identity} />

      <section className="print-section">
        <h2 className="print-section-title print-roman">I. THÔNG TIN CHUNG</h2>
        <PrintPatientBlock fields={template.patientFields} values={buildPrintValues(patient, visit)} />
      </section>

      <section className="print-section">
        <h2 className="print-section-title print-roman">II. MÔ TẢ SIÊU ÂM</h2>
        <table className="print-ultrasound-table">
          <tbody>
            <tr>
              <td className="print-ultrasound-desc">{visit.symptoms || ""}</td>
              <td className="print-ultrasound-picture">
                {attachment ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/clinical/visits/${id}/attachments/${attachment.id}`} alt="Ảnh siêu âm" className="print-ultrasound-img" />
                ) : null}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="print-section print-section-tight">
        <h2 className="print-section-title print-roman">III. KẾT LUẬN</h2>
        <div className="print-conclusion">{visit.conclusion || ""}</div>
      </section>

      {visit.recommendation && (
        <section className="print-section print-section-tight">
          <div className="print-footer-label">Lời dặn của BS:</div>
          <div className="print-recommendation">{visit.recommendation}</div>
        </section>
      )}

      <PrintSignatures signers={template.signers} names={signerNames} dateLine={signDateLine(identity, formatDateOnlyVi(clinicToday()))} />
    </PrintSheet>
  );
}
