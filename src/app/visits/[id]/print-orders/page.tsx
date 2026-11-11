import { notFound, redirect } from "next/navigation";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { clinicToday, formatDateOnlyVi } from "@/shared/clinic-date";
import { PrintTrigger } from "../print/print-trigger";

const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** Phiếu chỉ định cận lâm sàng đưa bệnh nhân cầm đi làm: chỉ dịch vụ chưa hủy, không in giá và kết quả. */
export default async function OrdersPrintPage({ params }: { params: Promise<{ id: string }> }) {
  if (!await getCurrentDoctor()) redirect("/login");
  if (!await requirePagePermission("paraclinical.view")) redirect("/login");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const prisma = getPrismaClient();
  const [visit, orders, settings] = await Promise.all([
    prisma.visit.findUnique({ where: { id }, select: { visitCode: true, diagnosis: true, patient: { select: { patientCode: true, fullName: true } } } }),
    prisma.paraclinicalOrder.findMany({ where: { visitId: id, status: { not: "CANCELLED" } }, orderBy: [{ orderedAt: "asc" }, { id: "asc" }], select: { id: true, serviceCode: true, serviceName: true, clinicalNote: true } }),
    prisma.tenantSettings.findUnique({ where: { id: 1 }, select: { businessName: true } }),
  ]);
  if (!visit || orders.length === 0) notFound();
  return (
    <div className="print-sheet">
      <PrintTrigger label="In phiếu chỉ định" />
      <header className="print-header">
        <div>
          <div className="print-brand">{settings?.businessName?.trim() || "TH CLINIC"}</div>
          <div className="print-subtitle">Phiếu chỉ định cận lâm sàng</div>
        </div>
        <div className="print-meta">Ngày in: {formatDateOnlyVi(clinicToday())}</div>
      </header>
      <section className="print-section">
        <div className="print-grid">
          <div><strong>Họ tên:</strong> {visit.patient.fullName}</div>
          <div><strong>Mã hồ sơ:</strong> {visit.patient.patientCode}</div>
          <div><strong>Phiếu khám:</strong> {visit.visitCode ?? "—"}</div>
          <div className="print-grid-full"><strong>Chẩn đoán:</strong> {visit.diagnosis || "—"}</div>
        </div>
      </section>
      <section className="print-section">
        <table className="print-table">
          <thead><tr><th style={{ width: 32 }}>#</th><th style={{ width: 140 }}>Mã</th><th>Dịch vụ</th></tr></thead>
          <tbody>{orders.map((order, index) => <tr key={order.id}><td>{index + 1}</td><td>{order.serviceCode}</td><td>{order.serviceName}{order.clinicalNote ? <div style={{ fontSize: 12 }}>Ghi chú: {order.clinicalNote}</div> : null}</td></tr>)}</tbody>
        </table>
      </section>
      <footer className="print-signature">
        <div>Bác sĩ chỉ định</div>
        <div className="print-signature-hint">(Ký, ghi rõ họ tên)</div>
      </footer>
    </div>
  );
}
