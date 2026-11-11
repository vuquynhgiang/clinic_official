import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { clinicToday, formatDateOnlyVi } from "@/shared/clinic-date";
import { PrintTrigger } from "../../print/print-trigger";

const GENDER_LABEL: Record<string, string> = { MALE: "Nam", FEMALE: "Nữ", OTHER: "Khác", UNKNOWN: "Chưa xác định" };
const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

// Tên gợi ý khi lưu PDF lấy từ document.title: tên bệnh nhân + dịch vụ.
export async function generateMetadata({ params }: { params: Promise<{ id: string; orderId: string }> }): Promise<Metadata> {
  const { id, orderId } = await params;
  if (!isUuid(id) || !isUuid(orderId)) return {};
  const order = await getPrismaClient().paraclinicalOrder.findFirst({ where: { id: orderId, visitId: id }, select: { serviceName: true, visit: { select: { patient: { select: { fullName: true } } } } } });
  if (!order) return {};
  return { title: { absolute: `${order.visit.patient.fullName} - ${order.serviceName}`.replace(/[/\\:*?"<>|]/g, " ").trim() } };
}

/** Phiếu kết quả của một chỉ định cận lâm sàng: bên trái mô tả tổn thương, bên phải ảnh đính kèm; dưới là kết luận và chữ ký bác sĩ chuyên khoa, bác sĩ điều trị. */
export default async function ResultPrintPage({ params }: { params: Promise<{ id: string; orderId: string }> }) {
  if (!await getCurrentDoctor()) redirect("/login");
  if (!await requirePagePermission("paraclinical.view")) redirect("/login");
  const { id, orderId } = await params;
  if (!isUuid(id) || !isUuid(orderId)) notFound();
  const prisma = getPrismaClient();
  const order = await prisma.paraclinicalOrder.findFirst({
    where: { id: orderId, visitId: id, status: "RESULTED" },
    select: {
      serviceName: true, clinicalNote: true, resultDescription: true, resultText: true, resultedAt: true, resultedBy: true,
      visit: { select: { visitCode: true, createdBy: true, patient: { select: { patientCode: true, fullName: true, gender: true, birthDate: true, birthYear: true, phoneRaw: true } } } },
      attachments: { orderBy: { createdAt: "asc" }, select: { id: true, fileName: true, contentType: true } },
    },
  });
  if (!order) notFound();
  const accounts = await prisma.doctorAccount.findMany({ where: { id: { in: [order.resultedBy, order.visit.createdBy].filter((value): value is string => Boolean(value)) } }, select: { id: true, displayName: true } });
  const nameOf = (accountId: string | null) => accounts.find((account) => account.id === accountId)?.displayName ?? "";
  const patient = order.visit.patient;
  const images = order.attachments.filter((file) => file.contentType.startsWith("image/"));
  const others = order.attachments.filter((file) => !file.contentType.startsWith("image/"));

  return (
    <div className="print-sheet print-sheet-ultrasound">
      <PrintTrigger label="In kết quả" />
      <div className="print-top-row">
        <div className="print-visit-code">{order.visit.visitCode ?? ""}</div>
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
          <div className="print-info-span2"><strong>Họ tên bệnh nhân:</strong> {patient.fullName}</div>
          <div><strong>Giới tính:</strong> {GENDER_LABEL[patient.gender] ?? "—"}</div>
          <div><strong>Năm sinh:</strong> {patient.birthDate ? patient.birthDate.getUTCFullYear() : patient.birthYear ?? "—"}</div>
          <div><strong>Mã hồ sơ:</strong> {patient.patientCode}</div>
          <div><strong>Số điện thoại:</strong> {patient.phoneRaw || "—"}</div>
          <div className="print-info-span2"><strong>Dịch vụ:</strong> {order.serviceName}</div>
          {order.clinicalNote && <div className="print-info-span2"><strong>Ghi chú:</strong> {order.clinicalNote}</div>}
        </div>
      </section>

      <section className="print-section">
        <h2 className="print-section-title print-roman">II. MÔ TẢ {order.serviceName.toUpperCase()}</h2>
        <table className="print-ultrasound-table">
          <tbody>
            <tr>
              <td className="print-ultrasound-desc">{order.resultDescription || ""}</td>
              <td className="print-ultrasound-picture">
                <div className={`print-result-images${images.length > 1 ? " print-result-images-multi" : ""}`}>
                  {images.map((file) => (
                    // eslint-disable-next-line @next/next/no-img-element -- ảnh kết quả từ API riêng, không qua trình tối ưu ảnh của Next
                    <img key={file.id} src={`/api/clinical/visits/${id}/attachments/${file.id}`} alt={file.fileName} className="print-ultrasound-img" />
                  ))}
                </div>
                {others.length > 0 && <div className="print-result-files">Tệp đính kèm khác: {others.map((file) => file.fileName).join(", ")}</div>}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="print-section print-section-tight">
        <h2 className="print-section-title print-roman">III. KẾT LUẬN</h2>
        <div className="print-conclusion">{order.resultText || ""}</div>
      </section>

      <section className="print-footer-grid">
        <div className="print-footer-right">
          <div className="print-date">&nbsp;</div>
          <div className="print-signature-title">BÁC SĨ ĐIỀU TRỊ</div>
          <div className="print-signature-space" />
          <div className="print-signature-name">{nameOf(order.visit.createdBy)}</div>
        </div>
        <div className="print-footer-right">
          <div className="print-date">Bình Sơn, ngày {formatDateOnlyVi(clinicToday(order.resultedAt ?? new Date()))}</div>
          <div className="print-signature-title">BÁC SĨ CHUYÊN KHOA</div>
          <div className="print-signature-space" />
          <div className="print-signature-name">{nameOf(order.resultedBy)}</div>
        </div>
      </section>
    </div>
  );
}
