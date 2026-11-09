import type { Metadata } from "next";
import { AppointmentsWorkspace } from "./appointments-workspace";

export const metadata: Metadata = { title: "Lịch hẹn" };

export default function AppointmentsPage() {
  return <AppointmentsWorkspace />;
}
