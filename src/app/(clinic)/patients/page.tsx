import type { Metadata } from "next";
import { PatientsWorkspace } from "./patients-workspace";
import { requirePagePermission } from "@/server/authz/guards";
import { getPatient, listPatients } from "@/server/clinical/application/patient-service";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { getPrismaClient } from "@/server/db/prisma";

export const metadata: Metadata = { title: "Bệnh nhân" };

function toPatientProps(item: Awaited<ReturnType<typeof listPatients>>["items"][number]) {
  return { ...item, birthDate: item.birthDate?.toISOString() ?? null, inactivatedAt: item.inactivatedAt?.toISOString() ?? null, createdAt: item.createdAt.toISOString(), updatedAt: item.updatedAt.toISOString() };
}

export default async function PatientsPage({ searchParams }: { searchParams: Promise<{ patientId?: string | string[]; history?: string | string[] }> }) {
  const doctor = await requirePagePermission("patient.view");
  if (!doctor) return null;
  const repository = new PrismaPatientRepository(getPrismaClient());
  const initial = await listPatients({ page: 1, pageSize: 10, search: "" }, repository);
  const params = await searchParams;
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  const patientId = first(params.patientId);
  const selected = patientId ? await getPatient(patientId, repository).catch(() => null) : null;
  // ?history=<id>: mở sẵn popup lịch sử khám (quay lại từ một phiếu khám đã mở trong popup đó).
  const historyId = first(params.history);
  const historyPatient = historyId ? await getPatient(historyId, repository).catch(() => null) : null;
  return <PatientsWorkspace initialItems={initial.items.map(toPatientProps)} initialTotal={initial.total} initialTotalPages={initial.totalPages} initialSelectedPatient={selected ? toPatientProps(selected) : null} initialHistoryPatient={historyPatient ? toPatientProps(historyPatient) : null} />;
}
