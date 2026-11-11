import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { clinicToday } from "@/shared/clinic-date";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { isParaclinicalStageActive } from "@/server/settings/application/settings-service";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

/** Mốc 0 giờ của ngày hôm nay theo giờ phòng khám (UTC+7, không có giờ mùa hè). */
const startOfClinicDay = () => new Date(`${clinicToday()}T00:00:00+07:00`);

/**
 * Màn làm việc của kỹ thuật viên: chỉ định đang chờ hoặc đang thực hiện của các lượt khám còn nháp (cũ trước, bỏ lượt khám có số đã hủy), cộng các chỉ định
 * đã có kết quả hoặc đã hủy trong ngày hôm nay để hiện ở cột "Có kết quả" và "Đã hủy". `active: false` khi chặng Cận lâm sàng chưa chạy.
 */
async function getHandler(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const prisma = getPrismaClient();
    if (!(await isParaclinicalStageActive(prisma, await getEntitlementState()))) return Response.json({ active: false, items: [] });
    const rows = await prisma.paraclinicalOrder.findMany({
      where: {
        OR: [
          { status: { in: ["ORDERED", "IN_PROGRESS"] }, visit: { status: "DRAFT", OR: [{ queueTicket: null }, { queueTicket: { status: { not: "CANCELLED" } } }] } },
          { status: "RESULTED", resultedAt: { gte: startOfClinicDay() } },
          { status: "CANCELLED", cancelledAt: { gte: startOfClinicDay() } },
        ],
      },
      orderBy: [{ orderedAt: "asc" }, { id: "asc" }],
      select: {
        id: true, visitId: true, serviceCode: true, serviceName: true, status: true, orderedAt: true, startedAt: true, resultText: true, resultDescription: true, orderedBy: true, resultedBy: true, resultedAt: true, cancelledAt: true, cancelReason: true, clinicalNote: true, prepayRequired: true, service: { select: { description: true, defaultConclusion: true } },
        visit: { select: { visitCode: true, visitDate: true, status: true, patient: { select: { patientCode: true, fullName: true } }, queueTicket: { select: { number: true } }, paraclinicalOrders: { where: { prepayRequired: true, status: { not: "CANCELLED" } }, select: { price: true } }, payments: { where: { status: "PAID", kind: "PARACLINICAL_PREPAY" }, select: { amount: true } } } },
      },
      take: 400,
    });
    const accountIds = [...new Set(rows.flatMap((row) => [row.orderedBy, row.resultedBy].filter((id): id is string => Boolean(id))))];
    const names = new Map((accountIds.length ? await prisma.doctorAccount.findMany({ where: { id: { in: accountIds } }, select: { id: true, displayName: true } }) : []).map((account) => [account.id, account.displayName]));
    return Response.json({
      active: true,
      items: rows.map((row) => ({
        orderId: row.id, visitId: row.visitId, visitCode: row.visit.visitCode, visitDate: row.visit.visitDate.toISOString().slice(0, 10), visitStatus: row.visit.status,
        orderedByName: names.get(row.orderedBy) ?? null, resultedByName: row.resultedBy ? names.get(row.resultedBy) ?? null : null, resultedAt: row.resultedAt?.toISOString() ?? null, cancelledAt: row.cancelledAt?.toISOString() ?? null, cancelReason: row.cancelReason, ticketNumber: row.visit.queueTicket?.number ?? null, patientCode: row.visit.patient.patientCode, patientName: row.visit.patient.fullName,
        serviceCode: row.serviceCode, serviceName: row.serviceName, status: row.status, orderedAt: row.orderedAt.toISOString(), startedAt: row.startedAt?.toISOString() ?? null, resultText: row.resultText, resultDescription: row.resultDescription, serviceDescription: row.service.description, serviceDefaultConclusion: row.service.defaultConclusion, clinicalNote: row.clinicalNote,
        // Chỉ định thu trước mà chưa thu đủ thì chưa thực hiện được: còn phải thu bao nhiêu (0 nếu không cần thu trước hoặc đã đủ).
        prepayOutstanding: row.prepayRequired ? Math.max(row.visit.paraclinicalOrders.reduce((total, order) => total + order.price, 0) - row.visit.payments.reduce((total, payment) => total + payment.amount, 0), 0) : 0,
      })),
    });
  } catch (error) { return internalErrorResponse("paraclinical_queue_unhandled_error", error, "Không thể tải danh sách chỉ định."); }
}

export const GET = guardRoute("paraclinical.perform", getHandler);
