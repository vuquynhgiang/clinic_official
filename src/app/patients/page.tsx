import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ClinicShell } from "@/app/components/clinic-shell";
import { PatientsWorkspace } from "@/app/patients/patients-workspace";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPatient, listPatients } from "@/server/clinical/application/patient-service";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { getPrismaClient } from "@/server/db/prisma";

export const metadata: Metadata = { title: "Bệnh nhân" };

function toPatientProps(item: Awaited<ReturnType<typeof listPatients>>["items"][number]) {
  return { ...item, birthDate: item.birthDate?.toISOString() ?? null, createdAt: item.createdAt.toISOString(), updatedAt: item.updatedAt.toISOString() };
}

export default async function PatientsPage({ searchParams }: { searchParams: Promise<{ patientId?: string | string[] }> }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  const repository = new PrismaPatientRepository(getPrismaClient());
  const initial = await listPatients({ page: 1, pageSize: 10, search: "" }, repository);
  const requestedPatientId = (await searchParams).patientId;
  const patientId = Array.isArray(requestedPatientId) ? requestedPatientId[0] : requestedPatientId;
  const selected = patientId ? await getPatient(patientId, repository).catch(() => null) : null;
  return <ClinicShell displayName={doctor.displayName}><PatientsWorkspace initialItems={initial.items.map(toPatientProps)} initialTotal={initial.total} initialTotalPages={initial.totalPages} initialSelectedPatient={selected ? toPatientProps(selected) : null} /></ClinicShell>;
}
