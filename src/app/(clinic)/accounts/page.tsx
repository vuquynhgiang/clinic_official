import { redirect } from "next/navigation";

/** Màn Tài khoản đã gộp vào Cấu hình hệ thống > Nhân viên; giữ đường dẫn cũ để liên kết cũ vẫn dùng được. */
export default function AccountsPage() {
  redirect("/settings/staff");
}
