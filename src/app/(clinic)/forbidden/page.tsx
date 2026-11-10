import type { Metadata } from "next";
import Link from "next/link";
import { PageHeading } from "@/app/components/page-heading";

export const metadata: Metadata = { title: "Chưa có quyền" };

export default function ForbiddenPage() {
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <PageHeading title="Bạn chưa có quyền truy cập mục này" note="Vai trò của bạn không bao gồm chức năng đó, hoặc gói cước hiện tại chưa có tính năng này. Liên hệ chủ phòng khám để được cấp quyền." />
      <div><Link href="/" className="gcal-pill gcal-pill-primary">Về trang chủ</Link></div>
    </div>
  );
}
