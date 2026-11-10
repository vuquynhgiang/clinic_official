import { Prisma, type PrismaClient } from "@/generated/prisma/client";

export type DebtItem = { visitId: string; visitCode: string | null; visitDate: Date; patientId: string; patientCode: string; patientName: string; phone: string | null; due: number; paid: number; outstanding: number; lastPaidAt: Date };
export type DebtList = { items: DebtItem[]; total: number; totalOutstanding: number };

/** Lượt khám đã hoàn thành còn nợ: đã qua quầy thu ngân (có khoản thu thường đang hiệu lực, kể cả ghi nợ 0 đồng) nhưng đã thu chưa đủ; tiền thu trước cận lâm sàng được tính vào đã thu. Phải thu và còn nợ tính ra từ phiếu và khoản thu. */
export async function listDebts(prisma: PrismaClient, options: { search: string; page: number; pageSize: number }): Promise<DebtList> {
  const pattern = `%${options.search.replace(/[\\%_]/g, "\\$&")}%`;
  const filter = options.search ? Prisma.sql`AND (p.full_name ILIKE ${pattern} OR p.patient_code ILIKE ${pattern} OR v.visit_code ILIKE ${pattern})` : Prisma.empty;
  const base = Prisma.sql`
    SELECT v.id AS visit_id, v.visit_code, v.visit_date, p.id AS patient_id, p.patient_code, p.full_name, p.phone_raw,
      va.amount_due AS due, SUM(vp.amount)::int AS paid, MAX(vp.paid_at) AS last_paid_at
    FROM clinical_visits v
    JOIN patients p ON p.id = v.patient_id
    JOIN visit_amounts va ON va.visit_id = v.id
    JOIN visit_payments vp ON vp.visit_id = v.id AND vp.status = 'PAID'
    WHERE v.status = 'CONFIRMED' ${filter}
    GROUP BY v.id, p.id, va.amount_due
    HAVING va.amount_due - SUM(vp.amount) > 0 AND BOOL_OR(vp.kind = 'REGULAR')`;
  const [rows, totals] = await Promise.all([
    prisma.$queryRaw<Array<{ visit_id: string; visit_code: string | null; visit_date: Date; patient_id: string; patient_code: string; full_name: string; phone_raw: string | null; due: number; paid: number; last_paid_at: Date }>>(Prisma.sql`
      SELECT * FROM (${base}) d ORDER BY d.visit_date ASC, d.last_paid_at ASC, d.visit_id ASC LIMIT ${options.pageSize} OFFSET ${(options.page - 1) * options.pageSize}`),
    prisma.$queryRaw<Array<{ total: bigint; outstanding: bigint | null }>>(Prisma.sql`SELECT COUNT(*) AS total, SUM(d.due - d.paid) AS outstanding FROM (${base}) d`),
  ]);
  return {
    items: rows.map((row) => ({ visitId: row.visit_id, visitCode: row.visit_code, visitDate: row.visit_date, patientId: row.patient_id, patientCode: row.patient_code, patientName: row.full_name, phone: row.phone_raw, due: Number(row.due), paid: Number(row.paid), outstanding: Number(row.due) - Number(row.paid), lastPaidAt: row.last_paid_at })),
    total: Number(totals[0]?.total ?? 0), totalOutstanding: Number(totals[0]?.outstanding ?? 0),
  };
}
