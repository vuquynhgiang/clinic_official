import type { Metadata } from "next";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { ProfileWorkspace } from "./profile-workspace";

export const metadata: Metadata = { title: "Hồ sơ cá nhân" };

export default async function ProfilePage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;
  return <ProfileWorkspace username={doctor.username} displayName={doctor.displayName} />;
}
