import { redirect } from "next/navigation";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";

export default async function DispatchPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  return <ClinicShell displayName={doctor.displayName}><div className="section-heading"><div><p className="eyebrow">QUẢN LÝ KHO</p><h1>Xuất kho</h1><p className="muted">Luồng xuất kho sẽ được triển khai ở story tiếp theo.</p></div><span className="coming-badge">Sắp có</span></div><section className="empty-workspace" aria-labelledby="dispatch-title"><div className="empty-icon" aria-hidden="true"><span>+</span></div><h2 id="dispatch-title">Chưa có thao tác xuất kho</h2><p>Placeholder điều hướng cho nghiệp vụ xuất kho; chưa có control thay đổi số dư.</p></section></ClinicShell>;
}
