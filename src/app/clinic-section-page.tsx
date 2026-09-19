import { redirect } from "next/navigation";
import { ClinicShell } from "@/app/components/clinic-shell";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";

const sectionCopy = {
  patients: { eyebrow: "HỒ SƠ", title: "Bệnh nhân", description: "Tìm kiếm và quản lý hồ sơ bệnh nhân sẽ được triển khai ở Epic 3." },
  visits: { eyebrow: "LÂM SÀNG", title: "Phiếu khám", description: "Workspace khám bệnh, siêu âm và toa thuốc sẽ được triển khai ở Epic 3." },
  inventory: { eyebrow: "VẬN HÀNH", title: "Thuốc & kho", description: "Danh mục thuốc, nhập kho, tồn và FEFO sẽ được triển khai ở Epic 2." },
  reminders: { eyebrow: "THEO DÕI", title: "Nhắc hẹn", description: "Lịch tái khám và nhắc trước 2 ngày sẽ được triển khai ở Epic 5." },
  reports: { eyebrow: "TỔNG HỢP", title: "Báo cáo", description: "Báo cáo doanh thu và vận hành sẽ được triển khai ở Epic 5." },
} as const;

export async function ClinicSectionPage({ section }: { section: keyof typeof sectionCopy }) {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  const copy = sectionCopy[section];
  return <ClinicShell displayName={doctor.displayName}><div className="section-heading"><div><p className="eyebrow">{copy.eyebrow}</p><h1>{copy.title}</h1><p className="muted">{copy.description}</p></div><span className="coming-badge">Đang xây dựng</span></div><section className="empty-workspace" aria-labelledby={`${section}-title`}><div className="empty-icon" aria-hidden="true"><span>+</span></div><h2 id={`${section}-title`}>Khu vực sẵn sàng</h2><p>Điều hướng đã hoạt động. Dữ liệu thật sẽ được nối vào story nghiệp vụ tương ứng.</p></section></ClinicShell>;
}
