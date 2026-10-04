import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { ProfileWorkspace } from "./profile-workspace";

export const metadata: Metadata = { title: "Hồ sơ cá nhân" };

export default async function ProfilePage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  return <ClinicShell displayName={doctor.displayName}><ProfileWorkspace username={doctor.username} displayName={doctor.displayName} /></ClinicShell>;
}
