import type { Permission } from "@/server/authz/permissions";

/** Nhãn và nhóm quyền cho màn chỉnh vai trò. Quyền cơ bản (xem tổ chức, thuê bao) không có mặt vì ai cũng có. */
export const PERMISSION_GROUPS: Array<{ label: string; items: Array<{ key: Permission; label: string }> }> = [
  { label: "Bệnh nhân và lịch", items: [
    { key: "patient.view", label: "Xem bệnh nhân" }, { key: "patient.manage", label: "Tạo, sửa bệnh nhân" },
    { key: "appointment.view", label: "Xem lịch hẹn" }, { key: "appointment.manage", label: "Tạo, sửa lịch hẹn" },
    { key: "queue.view", label: "Xem phòng chờ" }, { key: "queue.manage", label: "Quản lý phòng chờ" },
  ] },
  { label: "Khám bệnh", items: [
    { key: "visit.view", label: "Xem phiếu khám" }, { key: "visit.write", label: "Lập, sửa phiếu khám và toa" },
    { key: "visit.complete", label: "Hoàn thành phiếu khám" }, { key: "visit.reopen", label: "Mở lại, hủy phiếu" },
    { key: "visit.clinical.view", label: "Xem khám và kết luận (chẩn đoán, lý do khám)" }, { key: "paraclinical.view", label: "Xem chỉ định và kết quả cận lâm sàng" },
    { key: "prescription.view", label: "Xem toa thuốc" }, { key: "billing.view", label: "Xem chi phí và thanh toán" },
    { key: "payment.collect", label: "Thu tiền tại quầy" }, { key: "payment.void", label: "Hủy khoản đã thu" },
    { key: "paraclinical.order", label: "Chỉ định cận lâm sàng" }, { key: "paraclinical.perform", label: "Thực hiện, ghi kết quả cận lâm sàng" }, { key: "paraclinical.catalog", label: "Quản lý danh mục cận lâm sàng" },
  ] },
  { label: "Danh mục thuốc và kho", items: [
    { key: "catalog.view", label: "Xem danh mục thuốc" }, { key: "catalog.manage", label: "Quản lý danh mục thuốc" },
    { key: "stock.view", label: "Xem tồn kho" }, { key: "stock.cost.view", label: "Xem giá nhập" },
    { key: "stock.receive", label: "Nhập kho" }, { key: "stock.adjust", label: "Kiểm kê, chuyển, xuất kho" },
    { key: "pharmacy.dispense", label: "Quầy dược: bán thuốc theo toa (xuất kho, thu tiền)" },
    { key: "pharmacy.void", label: "Quầy dược: hủy phiếu bán thuốc (hoàn kho, hoàn tiền)" },
  ] },
  { label: "Báo cáo và Trợ lý", items: [
    { key: "report.view", label: "Xem báo cáo" }, { key: "report.create", label: "Tạo, sửa báo cáo và dashboard" },
    { key: "report.manage", label: "Quản lý báo cáo của người khác" },
    { key: "dataset.inventory", label: "Dữ liệu kho trong báo cáo" }, { key: "dataset.clinical", label: "Dữ liệu lâm sàng trong báo cáo" }, { key: "dataset.payment", label: "Dữ liệu thu ngân trong báo cáo" },
    { key: "assistant.use", label: "Dùng Trợ lý AI" },
  ] },
  { label: "Quản trị", items: [
    { key: "org.manage", label: "Sửa thông tin doanh nghiệp" }, { key: "workflow.manage", label: "Sửa quy trình khám" }, { key: "print.manage", label: "Cấu hình mẫu in" },
    { key: "staff.view", label: "Xem nhân viên" }, { key: "staff.manage", label: "Quản lý nhân viên và vai trò" },
    { key: "audit.view", label: "Xem nhật ký thao tác" },
  ] },
];
