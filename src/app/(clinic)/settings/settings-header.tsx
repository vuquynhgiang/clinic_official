"use client";

import { usePathname } from "next/navigation";
import { PageHeading } from "@/app/components/page-heading";
import { isCatalogPath, SettingsTabs } from "./settings-tabs";

/** Đầu trang Cấu hình hệ thống: ghi chú và bộ tab đổi theo nhóm đang mở (Tổ chức hoặc Danh mục chung). */
export function SettingsHeader({ paraclinicalActive }: { paraclinicalActive: boolean }) {
  const catalogs = isCatalogPath(usePathname());
  return (
    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
      <PageHeading title="Cấu hình hệ thống" note={catalogs ? "Thuốc, dụng cụ y tế và dịch vụ cận lâm sàng dùng chung toàn phòng khám." : "Doanh nghiệp, chi nhánh, nhân viên, vai trò và mẫu in của phòng khám."} />
      <SettingsTabs paraclinicalActive={paraclinicalActive} />
    </div>
  );
}
