import type { Metadata } from "next";
import { listTreatmentForms } from "@/server/clinical/application/diagnosis-catalog";
import { requirePagePermission } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { PrismaPatientRepository } from "@/server/clinical/adapters/prisma-patient-repository";
import { getPatient } from "@/server/clinical/application/patient-service";
import { blankVisitPage } from "@/server/clinical/application/visit-page";
import { clinicToday } from "@/shared/clinic-date";
import { VisitPageView } from "../[id]/visit-page-view";

export const metadata: Metadata = { title: "Phiếu khám mới" };

/** Tạo phiếu khám: cùng bố cục với trang xem; sau khi tạo chuyển thẳng vào chế độ sửa để chỉ định cận lâm sàng và kê toa. */
export default async function NewVisitPage({ searchParams }: { searchParams: Promise<{ patientId?: string }> }) {
  if (!await requirePagePermission("visit.write")) return null;
  const { patientId } = await searchParams;
  const patient = patientId ? await getPatient(patientId, new PrismaPatientRepository(getPrismaClient())).catch(() => null) : null;
  const initialPatient = patient ? { id: patient.id, patientCode: patient.patientCode, fullName: patient.fullName, phoneRaw: patient.phoneRaw ?? null, gender: patient.gender, birthDate: patient.birthDate?.toISOString().slice(0, 10) ?? null } : null;
  const treatmentFormOptions = (await listTreatmentForms(getPrismaClient())).map((form) => ({ code: form.code, name: form.name }));
  return <VisitPageView data={{ ...blankVisitPage(clinicToday()), treatmentFormOptions }} canEdit mode="create" initialPatient={initialPatient} />;
}
