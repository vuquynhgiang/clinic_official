import { redirect } from "next/navigation";
import { ClinicShell } from "@/app/components/clinic-shell";
import { DashboardContent } from "@/app/dashboard-content";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { clinicToday, formatDateOnlyVi } from "@/shared/clinic-date";

export default async function DashboardPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");

  return (
    <ClinicShell displayName={doctor.displayName}>
      <DashboardContent displayName={doctor.displayName} clinicDateLabel={formatDateOnlyVi(clinicToday())} />
    </ClinicShell>
  );
}
