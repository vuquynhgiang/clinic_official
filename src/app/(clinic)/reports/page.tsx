import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { reportActorFor } from "@/server/authz/report-actor";
import { getPrismaClient } from "@/server/db/prisma";
import { listAvailableDatasets, runReport } from "@/server/reports/application/report-service";
import { listDashboards } from "@/server/reports/application/dashboard-service";
import { listSavedReports } from "@/server/reports/application/saved-report-service";
import { ReportsWorkspace } from "./reports-workspace";
import { REPORT_TEMPLATES, type ReportRunResult, type SavedReportInfo } from "./report-templates";

export const metadata: Metadata = { title: "Báo cáo" };

/** Định nghĩa báo cáo do Trợ lý AI gửi sang (base64url JSON). Chỉ là gợi ý ban đầu: engine vẫn kiểm tra toàn bộ khi chạy. */
function decodeDefinition(value: string | undefined): Record<string, unknown> | undefined {
  if (!value || value.length > 8_000 || !/^[A-Za-z0-9_-]+$/.test(value)) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined;
  } catch { return undefined; }
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ template?: string; saved?: string; def?: string; tab?: string }> }) {
  const doctor = await requirePagePermission("report.view");
  if (!doctor) return null;
  const { template, saved: savedParam, def, tab } = await searchParams;
  const actor = await reportActorFor(doctor);
  const datasets = listAvailableDatasets(actor);
  const prisma = getPrismaClient();
  const saved = await listSavedReports(actor, prisma) as unknown as SavedReportInfo[];
  const dashboardCount = (await listDashboards(actor, prisma)).length;
  const savedReport = savedParam ? saved.find((item) => item.id === savedParam) : undefined;
  const templateReport = template ? REPORT_TEMPLATES.find((item) => item.key === template) : undefined;
  let customDefinition = decodeDefinition(def);
  const requested = Boolean(savedReport || templateReport || customDefinition);
  const initialSource = savedReport ? `s:${savedReport.id}` : `t:${(templateReport ?? REPORT_TEMPLATES[0]).key}`;
  let initialResult: ReportRunResult | null = null;
  let initialError = "";
  try { initialResult = await runReport(actor, prisma, { definition: customDefinition ?? savedReport?.definition ?? (templateReport ?? REPORT_TEMPLATES[0]).definition, page: 1, pageSize: 20 }) as ReportRunResult; }
  catch { initialError = "Không chạy được báo cáo này. Có thể báo cáo đã đổi nguồn dữ liệu hoặc bạn không còn quyền dùng nó."; }
  // Định nghĩa từ URL không chạy được thì bỏ để trình dựng không nạp dữ liệu hỏng; vẫn báo lỗi thay vì để trang trống.
  if (customDefinition && !initialResult) customDefinition = undefined;
  // Mở thẳng một báo cáo (thẻ Tổng quan, chuông, Trợ lý AI) thì vào tab Báo cáo, kể cả khi nó lỗi để người dùng thấy thông báo; không thì vào Tổng quan nếu đã có dashboard.
  const opened = requested;
  return (
    <ReportsWorkspace
      key={(def ?? initialSource) + (opened ? "!" : "")} datasets={datasets} initialTab={opened || (dashboardCount === 0 && tab !== "overview") ? "report" : "overview"}
      initialSource={initialSource} initialDefinition={customDefinition} initialResult={initialResult} initialError={initialError} initialSaved={saved} currentUserName={doctor.displayName}
    />
  );
}
