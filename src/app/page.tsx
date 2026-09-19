import { redirect } from "next/navigation";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";

export default async function DashboardPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");

  return <ClinicShell displayName={doctor.displayName}>
    <div className="section-heading"><div><p className="eyebrow">TỔNG QUAN HÔM NAY</p><h1>Dashboard</h1><p className="muted">Xin chào, {doctor.displayName}. Đây là nơi bắt đầu ngày làm việc.</p></div><span className="date-chip">19 tháng 09, 2026</span></div>
    <section className="dashboard-grid" aria-label="Tổng quan phòng khám">
      <article className="overview-card overview-card-primary"><div className="card-label"><span className="card-icon">+</span><span>Lượt khám hôm nay</span></div><strong>Chưa có dữ liệu</strong><p>Thông tin sẽ cập nhật khi Epic 3 được triển khai.</p><a href="/visits">Mở phiếu khám <span aria-hidden="true">→</span></a></article>
      <article className="overview-card"><div className="card-label"><span className="card-icon">▱</span><span>Thuốc sắp hết hạn</span></div><strong>Chưa có dữ liệu</strong><p>FEFO và cảnh báo hạn dùng sẽ nối vào Epic 2.</p><a href="/inventory">Mở kho thuốc <span aria-hidden="true">→</span></a></article>
      <article className="overview-card"><div className="card-label"><span className="card-icon">○</span><span>Lịch tái khám</span></div><strong>Chưa có dữ liệu</strong><p>Nhắc hẹn trước 2 ngày sẽ nối vào Epic 5.</p><a href="/reminders">Xem nhắc hẹn <span aria-hidden="true">→</span></a></article>
      <article className="overview-card"><div className="card-label"><span className="card-icon">₫</span><span>Doanh thu hôm nay</span></div><strong>Chưa có dữ liệu</strong><p>Chỉ tính lượt khám đã chốt.</p><a href="/reports">Mở báo cáo <span aria-hidden="true">→</span></a></article>
    </section>
    <section className="dashboard-lower"><div className="panel"><div className="panel-heading"><div><p className="eyebrow">CẦN XỬ LÝ</p><h2>Công việc trong ngày</h2></div><span className="neutral-badge">0 mục</span></div><div className="panel-empty"><span className="empty-check" aria-hidden="true">✓</span><div><strong>Chưa có công việc</strong><p>Các việc cần xử lý sẽ xuất hiện ở đây.</p></div></div></div><div className="panel clinic-note"><p className="eyebrow">TH CLINIC</p><h2>Nền tảng vận hành phòng khám</h2><p>App shell đã sẵn sàng để kết nối các module nghiệp vụ theo từng epic.</p><a href="/patients">Bắt đầu với hồ sơ bệnh nhân <span aria-hidden="true">→</span></a></div></section>
  </ClinicShell>;
}
