"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/settings", label: "Thông tin doanh nghiệp" },
  { href: "/settings/branches", label: "Chi nhánh" },
  { href: "/settings/staff", label: "Nhân viên" },
  { href: "/settings/roles", label: "Vai trò" },
] as const;

/** Mỗi tab là một đường dẫn riêng để mở thẳng và giữ nguyên khi tải lại. Cùng kiểu nút pill với tab của Báo cáo và Calendar. */
export function SettingsTabs() {
  const pathname = usePathname();
  return (
    <nav className="gcal-views" aria-label="Các mục cấu hình" style={{ flexWrap: "wrap" }}>
      {TABS.map((tab) => {
        const active = tab.href === "/settings" ? pathname === "/settings" : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return <Link key={tab.href} href={tab.href} className={`gcal-pill${active ? " gcal-pill-active" : ""}`} aria-current={active ? "page" : undefined}>{tab.label}</Link>;
      })}
    </nav>
  );
}
