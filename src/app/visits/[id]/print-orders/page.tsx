import { notFound, redirect } from "next/navigation";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { clinicToday, formatDateOnlyVi } from "@/shared/clinic-date";
import { PrintQr } from "../../print-qr";
import { PrintTrigger } from "../print/print-trigger";
import { PrintPatientBlock, PrintSheet, PrintSignatures } from "../../print-blocks";
import { buildPrintValues, loadSignerNames, visitIssuedAt } from "@/server/clinical/application/print-data";
import { getPrintTemplate } from "@/server/settings/application/print-templates";
import { getPatient } from "@/server/clinical/application/patient-service";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { PrintBrand } from "../../print-header";
import { getPrintIdentity } from "@/server/settings/application/print-identity";


const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** Phiếu chỉ định cận lâm sàng đưa bệnh nhân cầm đi làm: chỉ dịch vụ chưa hủy, không in giá và kết quả. */
export default async function OrdersPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  if (!await requirePagePermission("paraclinical.view")) redirect("/login");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const prisma = getPrismaClient();
  const issuedAt = await visitIssuedAt(prisma, id);
  const [visit, orders, identity] = await Promise.all([
    prisma.visit.findUnique({ where: { id }, select: { visitCode: true, visitDate: true, diagnosis: true, patientId: true } }),
    prisma.paraclinicalOrder.findMany({ where: { visitId: id, status: { not: "CANCELLED" } }, orderBy: [{ orderedAt: "asc" }, { id: "asc" }], select: { id: true, serviceCode: true, serviceName: true, clinicalNote: true } }),
    getPrintIdentity(prisma, issuedAt),
  ]);
  if (!visit || orders.length === 0) notFound();
  const patient = await getPatient(visit.patientId, new PrismaPatientRepository(prisma)).catch(() => null);
  const [template, signerNames] = await Promise.all([getPrintTemplate(prisma, "CLS_ORDER", issuedAt), loadSignerNames(prisma, { visitId: id, patientName: patient?.fullName ?? "", printerName: doctor.displayName })]);
  return (
    <PrintSheet template={template}>
      <PrintTrigger label="In phiếu chỉ định" />
      {template.showQr && <PrintQr value={visit.visitCode ?? ""} />}
      <header className="print-header">
        <PrintBrand identity={identity} subtitle="Phiếu chỉ định cận lâm sàng" />
        <div className="print-meta">Ngày in: {formatDateOnlyVi(clinicToday())}</div>
      </header>
      <section className="print-section">
        <PrintPatientBlock className="print-grid" fields={template.patientFields} values={buildPrintValues(patient, visit)} />
      </section>
      <section className="print-section">
        <table className="print-table">
          <thead><tr><th style={{ width: 32 }}>#</th><th style={{ width: 140 }}>Mã</th><th>Dịch vụ</th></tr></thead>
          <tbody>{orders.map((order, index) => <tr key={order.id}><td>{index + 1}</td><td>{order.serviceCode}</td><td>{order.serviceName}{order.clinicalNote ? <div style={{ fontSize: 12 }}>Ghi chú: {order.clinicalNote}</div> : null}</td></tr>)}</tbody>
        </table>
      </section>
      <PrintSignatures signers={template.signers} names={signerNames} />
    </PrintSheet>
  );
}
