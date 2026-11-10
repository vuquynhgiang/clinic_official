import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { AppointmentsWorkspace } from "./appointments-workspace";

export const metadata: Metadata = { title: "Lịch hẹn" };

export default async function AppointmentsPage() {
  if (!await requirePagePermission("appointment.view")) return null;
  return <AppointmentsWorkspace />;
}
