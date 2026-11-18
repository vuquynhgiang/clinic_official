"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCan } from "@/app/components/permissions";
import type { Permission } from "@/server/authz/permissions";

type Tab = { href: string; label: string; permission: Permission; needsParaclinical?: boolean };

/** Cấu hình hệ thống có hai nhóm trong menu: Tổ chức và Danh mục chung; mỗi nhóm có bộ tab riêng. */
const ORGANIZATION_TABS: Tab[] = [
  { href: "/settings", label: "Thông tin doanh nghiệp", permission: "org.view" },
  { href: "/settings/branches", label: "Chi nhánh", permission: "org.view" },
  { href: "/settings/warehouses", label: "Kho", permission: "org.view" },
  { href: "/settings/staff", label: "Nhân viên", permission: "staff.view" },
  { href: "/settings/roles", label: "Vai trò", permission: "org.view" },
  { href: "/settings/print", label: "Mẫu in", permission: "print.manage" },
  { href: "/settings/patient-app", label: "App bệnh nhân", permission: "org.view" },
];
const CATALOG_TABS: Tab[] = [
  { href: "/settings/paraclinical", label: "Dịch vụ cận lâm sàng", permission: "paraclinical.catalog", needsParaclinical: true },
  { href: "/settings/medicines", label: "Thuốc và dụng cụ y tế", permission: "catalog.view" },
  { href: "/settings/diagnosis", label: "Chẩn đoán và hình thức điều trị", permission: "catalog.view" },
];

export const isCatalogPath = (pathname: string) => pathname === "/settings/catalogs" || pathname.startsWith("/settings/paraclinical") || pathname.startsWith("/settings/medicines") || pathname.startsWith("/settings/diagnosis");

/** Mỗi tab là một đường dẫn riêng để mở thẳng và giữ nguyên khi tải lại. Cùng kiểu nút pill với tab của Báo cáo và Calendar. `paraclinicalActive`: chỉ hiện tab Dịch vụ cận lâm sàng khi chặng đang chạy. */
export function SettingsTabs({ paraclinicalActive = false }: { paraclinicalActive?: boolean }) {
  const pathname = usePathname();
  const can = useCan();
  const tabs = isCatalogPath(pathname) ? CATALOG_TABS : ORGANIZATION_TABS;
  return (
    <nav className="gcal-views" aria-label="Các mục cấu hình" style={{ flexWrap: "wrap" }}>
      {tabs.filter((tab) => can(tab.permission) && (!tab.needsParaclinical || paraclinicalActive)).map((tab) => {
        const active = tab.href === "/settings" ? pathname === "/settings" : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return <Link key={tab.href} href={tab.href} className={`gcal-pill${active ? " gcal-pill-active" : ""}`} aria-current={active ? "page" : undefined}>{tab.label}</Link>;
      })}
    </nav>
  );
}
