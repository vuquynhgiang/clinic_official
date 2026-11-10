import { notFound, redirect } from "next/navigation";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { formatDateOnlyVi, CLINIC_TIME_ZONE } from "@/shared/clinic-date";
import { formatClinicTime } from "@/shared/queue-timing";
import { PrintTrigger } from "../print/print-trigger";

const METHOD_LABEL = { CASH: "Tiền mặt", TRANSFER: "Chuyển khoản", CARD: "Thẻ" } as const;
const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;
const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** Phiếu thu của khoản thu đang hiệu lực. Chỉ in tiền đã thu: dòng thuốc mua ngoài không có trên phiếu. */
export default async function ReceiptPrintPage({ params }: { params: Promise<{ id: string }> }) {
  if (!await getCurrentDoctor()) redirect("/login");
  if (!await requirePagePermission("visit.view")) redirect("/login");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const prisma = getPrismaClient();
  const payment = await prisma.visitPayment.findFirst({ where: { visitId: id, status: "PAID" } });
  if (!payment) notFound();
  const [visit, lines, settings, cashier] = await Promise.all([
    prisma.visit.findUniqueOrThrow({ where: { id }, include: { patient: { select: { patientCode: true, fullName: true } } } }),
    prisma.prescriptionLine.findMany({ where: { prescription: { visitId: id }, externalPurchase: false }, include: { medicine: { select: { name: true } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    prisma.tenantSettings.findUnique({ where: { id: 1 }, select: { businessName: true } }),
    prisma.doctorAccount.findUnique({ where: { id: payment.receivedBy }, select: { displayName: true } }),
  ]);
  const paidDate = new Intl.DateTimeFormat("en-CA", { timeZone: CLINIC_TIME_ZONE }).format(payment.paidAt);

  return (
    <div className="print-sheet">
      <PrintTrigger label="In phiếu thu" />
      <header className="print-header">
        <div>
          <div className="print-brand">{settings?.businessName?.trim() || "TH CLINIC"}</div>
          <div className="print-subtitle">Phiếu thu</div>
        </div>
        <div className="print-meta">
          <div>Số: {payment.receiptCode ?? "—"}</div>
          <div>{formatClinicTime(payment.paidAt.toISOString())} {formatDateOnlyVi(paidDate)}</div>
        </div>
      </header>

      <section className="print-section">
        <div className="print-grid">
          <div><strong>Họ tên:</strong> {visit.patient.fullName}</div>
          <div><strong>Mã hồ sơ:</strong> {visit.patient.patientCode}</div>
          <div><strong>Phiếu khám:</strong> {visit.visitCode ?? "—"}</div>
          <div><strong>Hình thức:</strong> {METHOD_LABEL[payment.method]}</div>
        </div>
      </section>

      <section className="print-section">
        <table className="print-table">
          <thead>
            <tr><th style={{ width: 32 }}>#</th><th>Nội dung</th><th style={{ width: 60 }}>SL</th><th style={{ width: 110 }}>Đơn giá</th><th style={{ width: 120 }}>Thành tiền</th></tr>
          </thead>
          <tbody>
            <tr><td>1</td><td>Phí khám</td><td>1</td><td>{money(visit.serviceFee)}</td><td>{money(visit.serviceFee)}</td></tr>
            {lines.map((line, index) => (
              <tr key={line.id}><td>{index + 2}</td><td>{line.medicine.name}</td><td>{line.quantityBase}</td><td>{money(line.unitPriceSnapshot)}</td><td>{money(line.quantityBase * line.unitPriceSnapshot)}</td></tr>
            ))}
            <tr><td colSpan={4} style={{ textAlign: "right" }}><strong>Tổng thu</strong></td><td><strong>{money(payment.amount)}</strong></td></tr>
          </tbody>
        </table>
      </section>

      <footer className="print-signature">
        <div>Người thu tiền: {cashier?.displayName ?? "—"}</div>
        <div className="print-signature-hint">(Ký, ghi rõ họ tên)</div>
      </footer>
    </div>
  );
}
