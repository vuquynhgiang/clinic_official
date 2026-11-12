"use client";

import { useState } from "react";
import { Flex } from "antd";
import { PageHeading } from "@/app/components/page-heading";
import { ReportBuilder } from "./report-builder";
import { ReportOverview } from "./report-overview";
import type { ReportDatasetInfo, ReportRunResult, SavedReportInfo } from "./report-templates";

type Props = { datasets: ReportDatasetInfo[]; initialTab: "overview" | "report"; initialSource: string; initialDefinition?: Record<string, unknown>; initialResult: ReportRunResult | null; initialError?: string; initialSaved: SavedReportInfo[]; currentUserName: string };

const TABS: Array<{ value: "overview" | "report"; label: string }> = [{ value: "overview", label: "Tổng quan" }, { value: "report", label: "Báo cáo" }];

export function ReportsWorkspace({ initialTab, ...builderProps }: Props) {
  const [tab, setTab] = useState(initialTab);
  return (
    <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
      {/* Tiêu đề trang và tab Tổng quan/Báo cáo dính ở trên cùng khi cuộn (lớp dùng chung với đầu trang Cấu hình hệ thống). */}
      <div className="settings-top">
      <Flex align="flex-end" justify="space-between" gap={16} wrap>
        <PageHeading title="Báo cáo" note="Dashboard của bạn: ghim báo cáo thành con số, biểu đồ hoặc bảng và sắp xếp theo ý." />
        <div className="gcal-views" role="tablist" aria-label="Chế độ xem báo cáo">
          {TABS.map((option) => (
            <button key={option.value} type="button" role="tab" aria-selected={tab === option.value} className={`gcal-pill${tab === option.value ? " gcal-pill-active" : ""}`} onClick={() => setTab(option.value)}>{option.label}</button>
          ))}
        </div>
      </Flex>
      </div>
      {tab === "overview" && <ReportOverview datasets={builderProps.datasets} />}
      <div hidden={tab !== "report"}>
        <ReportBuilder {...builderProps} />
      </div>
    </div>
  );
}
