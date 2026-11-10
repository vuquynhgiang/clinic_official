import { redirect } from "next/navigation";

/** Danh mục thuốc đã chuyển sang Cấu hình hệ thống, Danh mục chung; giữ đường dẫn cũ để liên kết đã lưu vẫn dùng được. */
export default function MedicineCatalogMovedPage() {
  redirect("/settings/medicines");
}
