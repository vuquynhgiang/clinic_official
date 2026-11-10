import { notFound, redirect } from "next/navigation";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { formatDateOnlyVi, CLINIC_TIME_ZONE } from "@/shared/clinic-date";
import { visitAmountDue } from "@/shared/visit-amount";
import { formatClinicTime } from "@/shared/queue-timing";
import { PrintTrigger } from "../print/print-trigger";

const METHOD_LABEL = { CASH: "Tiền mặt", TRANSFER: "Chuyển khoản", CARD: "Thẻ" } as const;
const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;
const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** Phiếu thu của khoản thu đang hiệu lực. Chỉ in tiền đã thu: dòng thuốc mua ngoài không có trên phiếu. */
export default async function ReceiptPrintPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ payment?: string }> }) {
  if (!await getCurrentDoctor()) redirect("/login");
  if (!await requirePagePermission("billing.view")) redirect("/login");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const prisma = getPrismaClient();
  // Mỗi khoản thu có phiếu riêng; không chỉ rõ thì in khoản thu có tiền gần nhất. Ghi nợ toàn bộ (0 đồng) không có phiếu thu.
  const { payment: requested } = await searchParams;
  const actives = await prisma.visitPayment.findMany({ where: { visitId: id, status: "PAID", amount: { gt: 0 } }, orderBy: [{ paidAt: "asc" }, { id: "asc" }] });
  const payment = requested ? actives.find((item) => item.id === requested) : actives[actives.length - 1];
  if (!payment) notFound();
  const [visit, lines, settings, cashier] = await Promise.all([
    prisma.visit.findUniqueOrThrow({ where: { id }, include: { patient: { select: { patientCode: true, fullName: true } } } }),
    prisma.prescriptionLine.findMany({ where: { prescription: { visitId: id }, externalPurchase: false }, include: { medicine: { select: { name: true } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    prisma.tenantSettings.findUnique({ where: { id: 1 }, select: { businessName: true } }),
    prisma.doctorAccount.findUnique({ where: { id: payment.receivedBy }, select: { displayName: true } }),
  ]);
  const paidUntilNow = actives.filter((item) => item.paidAt <= payment.paidAt && (item.paidAt < payment.paidAt || item.id <= payment.id)).reduce((total, item) => total + item.amount, 0);
  const prescription = await prisma.prescription.findUnique({ where: { visitId: id }, select: { totalAmount: true } });
  const paraclinical = await prisma.paraclinicalOrder.findMany({ where: { visitId: id, status: { not: "CANCELLED" } }, orderBy: [{ orderedAt: "asc" }, { id: "asc" }], select: { id: true, serviceName: true, price: true, prepayRequired: true } });
  const due = visitAmountDue({ serviceFee: visit.serviceFee, prescriptionAmount: prescription?.totalAmount ?? 0, paraclinicalAmount: paraclinical.reduce((total, order) => total + order.price, 0) });
  const prepay = payment.kind === "PARACLINICAL_PREPAY";
  const paidDate = new Intl.DateTimeFormat("en-CA", { timeZone: CLINIC_TIME_ZONE }).format(payment.paidAt);

  return (
    <div className="print-sheet">
      <PrintTrigger label="In phiếu thu" />
      <header className="print-header">
        <div>
          <div className="print-brand">{settings?.businessName?.trim() || "TH CLINIC"}</div>
          <div className="print-subtitle">{prepay ? "Phiếu thu (cận lâm sàng thu trước)" : "Phiếu thu"}</div>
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
          <div><strong>Hình thức:</strong> {payment.method ? METHOD_LABEL[payment.method] : "—"}</div>
        </div>
      </section>

      <section className="print-section">
        <table className="print-table">
          <thead>
            <tr><th style={{ width: 32 }}>#</th><th>Nội dung</th><th style={{ width: 60 }}>SL</th><th style={{ width: 110 }}>Đơn giá</th><th style={{ width: 120 }}>Thành tiền</th></tr>
          </thead>
          <tbody>
            {!prepay && <tr><td>1</td><td>Phí khám</td><td>1</td><td>{money(visit.serviceFee)}</td><td>{money(visit.serviceFee)}</td></tr>}
            {paraclinical.filter((order) => !prepay || order.prepayRequired).map((order, index) => (
              <tr key={order.id}><td>{index + (prepay ? 1 : 2)}</td><td>{order.serviceName}</td><td>1</td><td>{money(order.price)}</td><td>{money(order.price)}</td></tr>
            ))}
            {!prepay && lines.map((line, index) => (
              <tr key={line.id}><td>{index + 2 + paraclinical.length}</td><td>{line.medicine.name}</td><td>{line.quantityBase}</td><td>{money(line.unitPriceSnapshot)}</td><td>{money(line.quantityBase * line.unitPriceSnapshot)}</td></tr>
            ))}
            {!prepay && <tr><td colSpan={4} style={{ textAlign: "right" }}>Tổng phải thu</td><td>{money(due)}</td></tr>}
            <tr><td colSpan={4} style={{ textAlign: "right" }}><strong>Thu lần này</strong></td><td><strong>{money(payment.amount)}</strong></td></tr>
            {!prepay && <tr><td colSpan={4} style={{ textAlign: "right" }}>Đã thu đến lần này</td><td>{money(paidUntilNow)}</td></tr>}
            {!prepay && <tr><td colSpan={4} style={{ textAlign: "right" }}>Còn nợ</td><td>{money(Math.max(due - paidUntilNow, 0))}</td></tr>}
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
