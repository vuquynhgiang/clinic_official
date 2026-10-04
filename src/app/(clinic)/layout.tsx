import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";

// Layout dùng chung cho mọi trang trong khu vực clinic (trừ /login và /visits/[id]/print*).
// Trước đây mỗi page.tsx tự bọc <ClinicShell>, nên mỗi lần chuyển trang Next.js unmount/mount
// lại toàn bộ ClinicShell — health-check polling trong đó bị khởi động lại liên tục. Đặt
// ClinicShell ở layout khiến Next.js giữ nguyên component qua các lần điều hướng con.
export default async function ClinicLayout({ children }: { children: ReactNode }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  return <ClinicShell displayName={doctor.displayName}>{children}</ClinicShell>;
}
