import type { ReactNode } from "react";
import { PageHeading } from "@/app/components/page-heading";
import { SettingsTabs } from "./settings-tabs";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <PageHeading title="Cấu hình hệ thống" note="Doanh nghiệp, chi nhánh, nhân viên và vai trò của phòng khám." />
        <SettingsTabs />
      </div>
      {children}
    </div>
  );
}
