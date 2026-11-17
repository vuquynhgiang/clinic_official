import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { clinicToday, formatDateOnlyVi } from "@/shared/clinic-date";
import { PrintQr } from "../../../print-qr";
import { PrintTrigger } from "../../print/print-trigger";
import { ClinicLetterhead, signDateLine } from "../../../print-header";
import { getPrintIdentity } from "@/server/settings/application/print-identity";
import { getPrintTemplate } from "@/server/settings/application/print-templates";
import { buildPrintValues, loadSignerNames, visitIssuedAt } from "@/server/clinical/application/print-data";
import { resolveServicePrint, effectiveImagesPerRow } from "@/shared/paraclinical-print";
import { getPatient } from "@/server/clinical/application/patient-service";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrintPatientBlock, PrintSheet, PrintSignatures } from "../../../print-blocks";


const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

// Tên gợi ý khi lưu PDF lấy từ document.title: tên bệnh nhân + dịch vụ.
export async function generateMetadata({ params }: { params: Promise<{ id: string; orderId: string }> }): Promise<Metadata> {
  const { id, orderId } = await params;
  if (!isUuid(id) || !isUuid(orderId)) return {};
  const order = await getPrismaClient().paraclinicalOrder.findFirst({ where: { id: orderId, visitId: id }, select: { serviceName: true, visit: { select: { patient: { select: { fullName: true } } } } } });
  if (!order) return {};
  return { title: { absolute: `${order.visit.patient.fullName} - ${order.serviceName}`.replace(/[/\\:*?"<>|]/g, " ").trim() } };
}

/** Phiếu kết quả của một chỉ định cận lâm sàng: bên trái mô tả tổn thương, bên phải ảnh đính kèm; dưới là kết luận và chữ ký bác sĩ chuyên khoa (người ghi kết quả). */
export default async function ResultPrintPage({ params }: { params: Promise<{ id: string; orderId: string }> }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  if (!await requirePagePermission("paraclinical.view")) redirect("/login");
  const { id, orderId } = await params;
  if (!isUuid(id) || !isUuid(orderId)) notFound();
  const prisma = getPrismaClient();
  const order = await prisma.paraclinicalOrder.findFirst({
    where: { id: orderId, visitId: id, status: "RESULTED" },
    select: {
      serviceId: true, serviceName: true, clinicalNote: true, resultDescription: true, resultText: true, resultedAt: true, resultedBy: true,
      visit: { select: { visitCode: true, visitDate: true, patientId: true } },
      attachments: { orderBy: { createdAt: "asc" }, select: { id: true, fileName: true, contentType: true, printSelected: true } },
    },
  });
  if (!order) notFound();
  const patient = await getPatient(order.visit.patientId, new PrismaPatientRepository(prisma)).catch(() => null);
  const issuedAt = await visitIssuedAt(prisma, id);
  const [identity, template, signerNames] = await Promise.all([
    getPrintIdentity(prisma, issuedAt), getPrintTemplate(prisma, "CLS_RESULT", issuedAt),
    loadSignerNames(prisma, { visitId: id, patientName: patient?.fullName ?? "", printerName: doctor.displayName, specialistId: order.resultedBy }),
  ]);
  const service = await prisma.paraclinicalService.findUnique({ where: { id: order.serviceId }, select: { printConfig: true } });
  const print = resolveServicePrint(service?.printConfig);
  const signers = print.signers ?? template.signers;
  // Mỗi dịch vụ có thể giới hạn số ảnh in và chọn bố cục; chỉ văn bản thì không in ảnh và tệp.
  const allImages = order.attachments.filter((file) => file.contentType.startsWith("image/") && file.printSelected);
  const images = print.layout === "TEXT_ONLY" ? [] : allImages.slice(0, print.maxImages ?? allImages.length);
  const others = print.layout === "TEXT_ONLY" ? [] : order.attachments.filter((file) => !file.contentType.startsWith("image/"));
  // Số cột do cấu hình dịch vụ; chiều cao tối đa của ảnh co theo số hàng để vẫn vừa khung (hai cột: ô cao 276px; ảnh bên dưới: tối đa 320px).
  const cols = effectiveImagesPerRow(print, images.length);
  const rows = Math.max(1, Math.ceil(images.length / cols));
  const maxHeight = print.layout === "TWO_COLUMN" ? Math.floor(272 / rows) : cols === 1 ? 320 : cols === 2 ? 240 : 170;
  const imageGrid = (
    <div className={`print-result-images print-fit-${print.imageFit.toLowerCase()}`} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, ["--print-img-max" as string]: `${maxHeight}px` }}>
      {images.map((file) => (
        // eslint-disable-next-line @next/next/no-img-element -- ảnh kết quả từ API riêng, không qua trình tối ưu ảnh của Next
        <img key={file.id} src={`/api/clinical/visits/${id}/attachments/${file.id}`} alt={file.fileName} className="print-ultrasound-img" />
      ))}
    </div>
  );
  const otherFiles = others.length > 0 && <div className="print-result-files">Tệp đính kèm khác: {others.map((file) => file.fileName).join(", ")}</div>;

  return (
    <PrintSheet template={template} className="print-sheet-ultrasound">
      <PrintTrigger label="In kết quả" />
      {template.showQr && <PrintQr value={order.visit.visitCode ?? ""} />}
      <div className="print-top-row">
        <div className="print-visit-code">{order.visit.visitCode ?? ""}</div>
      </div>

      <ClinicLetterhead identity={identity} />
      {print.title && <h1 className="print-doc-title">{print.title}</h1>}

      <section className="print-section">
        <h2 className="print-section-title print-roman">I. THÔNG TIN CHUNG</h2>
        <PrintPatientBlock fields={template.patientFields} values={buildPrintValues(patient, order.visit)} />
        <div className="print-info-grid" style={{ marginTop: 8 }}>
          <div className="print-info-span2"><strong>Dịch vụ:</strong> {order.serviceName}</div>
          {order.clinicalNote && <div className="print-info-span2"><strong>Ghi chú:</strong> {order.clinicalNote}</div>}
        </div>
      </section>

      <section className="print-section">
        <h2 className="print-section-title print-roman">II. MÔ TẢ {order.serviceName.toUpperCase()}</h2>
        {print.layout === "TWO_COLUMN" ? (
          <table className="print-ultrasound-table">
            <tbody>
              <tr>
                <td className="print-ultrasound-desc">{order.resultDescription || ""}</td>
                <td className="print-ultrasound-picture">{imageGrid}{otherFiles}</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <>
            <div className="print-result-text">{order.resultDescription || ""}</div>
            {print.layout === "IMAGES_BELOW" && images.length > 0 && <div className="print-result-below">{imageGrid}</div>}
            {otherFiles}
          </>
        )}
      </section>

      <section className="print-section print-section-tight">
        <h2 className="print-section-title print-roman">III. KẾT LUẬN</h2>
        <div className="print-conclusion">{order.resultText || ""}</div>
      </section>

      <PrintSignatures signers={signers} names={signerNames} dateLine={signDateLine(identity, formatDateOnlyVi(clinicToday(order.resultedAt ?? new Date())))} />
    </PrintSheet>
  );
}
