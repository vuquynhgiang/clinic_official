"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCan } from "@/app/components/permissions";
import type { Permission } from "@/server/authz/permissions";

const TABS: Array<{ href: string; label: string; permission: Permission }> = [
  { href: "/settings", label: "Thông tin doanh nghiệp", permission: "org.view" },
  { href: "/settings/branches", label: "Chi nhánh", permission: "org.view" },
  { href: "/settings/staff", label: "Nhân viên", permission: "staff.view" },
  { href: "/settings/roles", label: "Vai trò", permission: "org.view" },
];

/** Mỗi tab là một đường dẫn riêng để mở thẳng và giữ nguyên khi tải lại. Cùng kiểu nút pill với tab của Báo cáo và Calendar. */
export function SettingsTabs() {
  const pathname = usePathname();
  const can = useCan();
  return (
    <nav className="gcal-views" aria-label="Các mục cấu hình" style={{ flexWrap: "wrap" }}>
      {TABS.filter((tab) => can(tab.permission)).map((tab) => {
        const active = tab.href === "/settings" ? pathname === "/settings" : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return <Link key={tab.href} href={tab.href} className={`gcal-pill${active ? " gcal-pill-active" : ""}`} aria-current={active ? "page" : undefined}>{tab.label}</Link>;
      })}
    </nav>
  );
}
