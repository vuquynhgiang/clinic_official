import type { Metadata } from "next";
import { VisitsWorkspace } from "./visits-workspace";
import { requirePagePermission } from "@/server/authz/guards";
import { redactVisit, visitAccessFor } from "@/server/authz/visit-access";
import { redirect } from "next/navigation";
import { listVisits } from "@/server/clinical/application/visit-service";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { getPrismaClient } from "@/server/db/prisma";

export const metadata: Metadata = { title: "Phiếu khám" };

function toVisitProps(item: Awaited<ReturnType<typeof listVisits>>["items"][number]) {
  return { ...item, visitDate: item.visitDate.toISOString().slice(0, 10), revisitDate: item.revisitDate?.toISOString().slice(0, 10) ?? null, cancelledAt: item.cancelledAt?.toISOString() ?? null, reopenedAt: item.reopenedAt?.toISOString() ?? null, patient: { ...item.patient, birthDate: item.patient.birthDate?.toISOString().slice(0, 10) ?? null } };
}

export default async function VisitsPage({ searchParams }: { searchParams: Promise<{ visitId?: string | string[]; edit?: string | string[]; patientId?: string | string[]; search?: string | string[] }> }) {
  const doctor = await requirePagePermission("visit.view");
  if (!doctor) return null;
  const params = await searchParams;
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  // Liên kết cũ chuyển sang trang phiếu khám: xem chi tiết, sửa, và tạo mới cho một bệnh nhân.
  const visitId = first(params.visitId);
  if (visitId) redirect(`/visits/${encodeURIComponent(visitId)}`);
  const editId = first(params.edit);
  if (editId) redirect(`/visits/${encodeURIComponent(editId)}?edit=1`);
  const patientId = first(params.patientId);
  if (patientId) redirect(`/visits/new?patientId=${encodeURIComponent(patientId)}`);
  const requestedSearch = (first(params.search) ?? "").slice(0, 200);
  const initial = await listVisits({ page: 1, pageSize: 10, search: requestedSearch }, new PrismaVisitRepository(getPrismaClient()));
  const access = await visitAccessFor(doctor, "page /visits");
  return <VisitsWorkspace initialItems={initial.items.map((item) => toVisitProps(redactVisit(item, access)))} initialTotal={initial.total} initialTotalPages={initial.totalPages} initialSearch={requestedSearch} />;
}
