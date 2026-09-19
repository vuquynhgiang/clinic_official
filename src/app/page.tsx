import { redirect } from "next/navigation";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";

export default async function DashboardPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");

  return (
    <main className="dashboard-page">
      <div className="dashboard-header">
        <div><p className="eyebrow">TH CLINIC</p><h1>Dashboard</h1><p className="muted">Xin chào, {doctor.displayName}.</p></div>
        <form action="/api/auth/logout" method="post"><button type="submit" className="secondary-button">Đăng xuất</button></form>
      </div>
      <section className="dashboard-grid" aria-label="Tổng quan phòng khám">
        <article><span>Hôm nay</span><strong>Chưa có lượt khám</strong><p className="muted">Khu vực sẵn sàng cho Story 1.2.</p></article>
        <article><span>Kho thuốc</span><strong>Đang chờ dữ liệu</strong><p className="muted">Tồn kho sẽ nối vào Epic 2.</p></article>
      </section>
    </main>
  );
}
