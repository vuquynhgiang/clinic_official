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
import { PrintTrigger } from "./print-trigger";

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

  const addressParts = [patient?.address, patient?.ward?.name, patient?.province?.name].filter(Boolean);

  const [revisitCount, attachment] = await Promise.all([
    db.visit.count({ where: { patientId: visit.patientId, visitDate: { lte: visit.visitDate } } }),
    db.visitAttachment.findFirst({ where: { visitId: id }, orderBy: { createdAt: "asc" }, select: { id: true } }),
  ]);

  return (
    <div className="print-sheet print-sheet-ultrasound">
      <PrintTrigger />
      <div className="print-top-row">
        <div className="print-visit-code">{visit.visitCode ?? ""}</div>
        <div className="print-revisit">Tái khám lần {revisitCount}</div>
      </div>

      <header className="print-clinic-header">
        <div className="print-clinic-name">PHÒNG KHÁM TH CLINIC</div>
        <div className="print-clinic-tagline">BỤNG, TUYẾN GIÁP, VÚ, KHỚP (VAI, GỐI, CỔ, CỔ TAY, KHUỶU, CỔ CHÂN),...</div>
        <div className="print-clinic-hours">(Ngoài giờ: 17-20h từ T2-T6 &amp; cả ngày T7 - CN)</div>
        <div className="print-clinic-address">Địa chỉ: 64 Huỳnh Tấu, xã Bình Sơn, tỉnh Quảng Ngãi</div>
        <div className="print-clinic-contact">Sđt: Bs. Thảo (0394555311) - Bs. Hương (0364598002)</div>
      </header>

      <section className="print-section">
        <h2 className="print-section-title print-roman">I. THÔNG TIN CHUNG</h2>
        <div className="print-info-grid">
          <div className="print-info-span2"><strong>Họ tên bệnh nhân:</strong> {patient?.fullName ?? "—"}</div>
          <div><strong>Giới tính:</strong> {patient?.gender ?? "—"}</div>
          <div><strong>Năm sinh:</strong> {patient?.birthDate ? patient.birthDate.getUTCFullYear() : patient?.birthYear ? patient.birthYear : "—"}</div>
          <div><strong>Địa chỉ:</strong> {addressParts.length ? addressParts.join(", ") : "—"}</div>
          <div><strong>Số điện thoại:</strong> {patient?.phoneRaw || "—"}</div>
          <div className="print-info-span2"><strong>Chẩn đoán:</strong> {visit.diagnosis || "—"}</div>
        </div>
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

      <section className="print-footer-grid">
        <div className="print-footer-left">
          <div className="print-footer-label">Lời dặn của BS:</div>
          <div className="print-recommendation">{visit.recommendation || ""}</div>
        </div>
        <div className="print-footer-right">
          <div className="print-date">Bình Sơn, ngày {formatDateOnlyVi(clinicToday())}</div>
          <div className="print-signature-title">BÁC SĨ SIÊU ÂM</div>
          <div className="print-signature-space" />
          <div className="print-signature-name">{doctor.displayName}</div>
        </div>
      </section>
    </div>
  );
}
