import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ClinicShell } from "@/app/components/clinic-shell";
import { VisitsWorkspace } from "@/app/visits/visits-workspace";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getVisit, listVisits } from "@/server/clinical/application/visit-service";
import { PrismaVisitRepository } from "@/server/clinical/adapters/prisma-visit-repository";
import { getPrismaClient } from "@/server/db/prisma";

export const metadata: Metadata = { title: "Phiếu khám" };

function toVisitProps(item: Awaited<ReturnType<typeof listVisits>>["items"][number]) {
  return { ...item, visitDate: item.visitDate.toISOString().slice(0, 10), revisitDate: item.revisitDate?.toISOString().slice(0, 10) ?? null, patient: { ...item.patient, birthDate: item.patient.birthDate?.toISOString().slice(0, 10) ?? null } };
}

export default async function VisitsPage({ searchParams }: { searchParams: Promise<{ visitId?: string | string[]; patientId?: string | string[]; search?: string | string[] }> }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  const repository = new PrismaVisitRepository(getPrismaClient());
  const params = await searchParams;
  const requestedSearch = ((Array.isArray(params.search) ? params.search[0] : params.search) ?? "").slice(0, 200);
  const initial = await listVisits({ page: 1, pageSize: 10, search: requestedSearch }, repository);
  const requestedVisitId = Array.isArray(params.visitId) ? params.visitId[0] : params.visitId;
  const selected = requestedVisitId ? await getVisit(requestedVisitId, repository).catch(() => null) : null;
  const requestedPatientId = Array.isArray(params.patientId) ? params.patientId[0] : params.patientId;
  return <ClinicShell displayName={doctor.displayName}><VisitsWorkspace initialItems={initial.items.map(toVisitProps)} initialTotal={initial.total} initialTotalPages={initial.totalPages} initialSelectedVisit={selected ? toVisitProps(selected) : null} initialPatientId={requestedPatientId ?? null} initialSearch={requestedSearch} /></ClinicShell>;
}
