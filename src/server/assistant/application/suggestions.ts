import type { PrismaClient } from "@/generated/prisma/client";
import { countPendingDocuments } from "./pending-documents";
import type { AssistantCard, ToolContext, ToolRunResult } from "../domain/assistant-types";
import { AssistantDomainError, hasPermission, type AssistantActor } from "../domain/permissions";
import { runTool } from "./tool-runner";
import { findTool } from "./tools";

export const SUGGESTION_CATEGORIES = [
  { key: "ton_kho", label: "Tồn kho" },
  { key: "chung_tu", label: "Chứng từ" },
  { key: "bao_cao_ngay", label: "Báo cáo ngày" },
] as const;
export type SuggestionCategory = (typeof SUGGESTION_CATEGORIES)[number]["key"];

type SuggestionConfig = {
  id: string;
  /** Lệnh gõ trong ô chat sau dấu "/" (chữ thường, số, gạch dưới), duy nhất. */
  command: string;
  category: SuggestionCategory;
  title: string;
  /** Tiêu đề có số liệu sống, `{count}` được thay bằng kết quả `counter`. Lấy lỗi thì dùng `title` tĩnh. */
  titleTemplate?: string;
  counter?: (prisma: PrismaClient) => Promise<number>;
  tool: string;
  /** run: gọi thẳng tool, không qua LLM. prefill: điền câu vào ô chat để người dùng sửa rồi gửi. */
  mode: "run" | "prefill";
  args?: Record<string, unknown>;
  prefill?: string;
  /** Mở hộp chọn ảnh chứng từ khi bấm (dùng với `prefill`). */
  opensUpload?: boolean;
  sort: number;
};

/** Cấu hình gợi ý nằm ở đây (không rải trong giao diện); thêm gợi ý chỉ cần thêm một dòng. */
const SUGGESTIONS: readonly SuggestionConfig[] = [
  { id: "low-stock", command: "ton_thap", category: "ton_kho", title: "Hàng nào đang dưới mức tồn tối thiểu?", tool: "bao_cao_ton", mode: "run", args: { status: "LOW_STOCK" }, sort: 10 },
  { id: "expiring", command: "sap_het_han", category: "ton_kho", title: "Lô nào sắp hết hạn?", tool: "bao_cao_ton", mode: "run", args: { status: "EXPIRING" }, sort: 20 },
  { id: "lookup-stock", command: "tra_ton", category: "ton_kho", title: "Tra tồn theo tên thuốc hoặc mã vạch", tool: "tra_ton", mode: "prefill", prefill: "Còn bao nhiêu tồn của ", sort: 30 },
  { id: "receipt-from-image", command: "nhap_tu_anh", category: "chung_tu", title: "Chụp phiếu giao hàng để tạo phiếu nhập nháp", tool: "tao_phieu_nhap", mode: "prefill", prefill: "Tạo phiếu nhập kho từ ảnh chứng từ đính kèm", opensUpload: true, sort: 10 },
  { id: "receipt-from-text", command: "tao_nhap_kho", category: "chung_tu", title: "Tạo phiếu nhập nháp từ danh sách thuốc tôi gõ", tool: "tao_phieu_nhap", mode: "prefill", prefill: "Tạo phiếu nhập kho: ", sort: 20 },
  { id: "dispatch-dispose", command: "tao_xuat_huy", category: "chung_tu", title: "Tạo phiếu xuất hủy thuốc hỏng, hết hạn", tool: "tao_phieu_xuat", mode: "prefill", prefill: "Tạo phiếu xuất hủy ", sort: 30 },
  { id: "daily-movement", command: "nhap_xuat_ton", category: "bao_cao_ngay", title: "Tổng hợp nhập, xuất, tồn trong ngày", tool: "bao_cao_nhap_xuat_ton_ngay", mode: "run", sort: 10 },
  {
    id: "pending-documents", command: "phieu_cho", category: "bao_cao_ngay", title: "Phiếu kho đang chờ xác nhận", titleTemplate: "{count} phiếu kho đang chờ xác nhận",
    counter: countPendingDocuments, tool: "liet_ke_phieu_cho_xac_nhan", mode: "run", sort: 20,
  },
];

export type SuggestionView = { id: string; command: string; category: SuggestionCategory; title: string; toolLabel: string; mode: "run" | "prefill"; prefill?: string; opensUpload?: boolean };

/** Chỉ trả gợi ý mà người dùng thực sự dùng được (đủ quyền của tool). Số liệu sống lỗi không làm hỏng cả danh sách. */
export async function listSuggestions(actor: AssistantActor, prisma: PrismaClient): Promise<SuggestionView[]> {
  const allowed = SUGGESTIONS.filter((suggestion) => {
    const tool = findTool(suggestion.tool);
    return tool && hasPermission(actor, tool.permission);
  });
  const views = await Promise.all(allowed.map(async (suggestion): Promise<SuggestionView> => {
    let title = suggestion.title;
    if (suggestion.titleTemplate && suggestion.counter) {
      try { title = suggestion.titleTemplate.replace("{count}", String(await suggestion.counter(prisma))); } catch { /* giữ tiêu đề tĩnh */ }
    }
    return { id: suggestion.id, command: suggestion.command, category: suggestion.category, title, toolLabel: findTool(suggestion.tool)!.label, mode: suggestion.mode, prefill: suggestion.prefill, opensUpload: suggestion.opensUpload };
  }));
  const order = new Map(SUGGESTIONS.map((suggestion) => [suggestion.id, suggestion.sort]));
  const categoryOrder = (key: SuggestionCategory) => SUGGESTION_CATEGORIES.findIndex((category) => category.key === key);
  return views.sort((a, b) => (a.category === b.category ? (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0) : categoryOrder(a.category) - categoryOrder(b.category)));
}

/** Chạy gợi ý `run` bằng cách gọi thẳng tool (có kiểm quyền và audit), không gọi LLM. */
export async function runSuggestion(id: string, context: ToolContext): Promise<{ result: ToolRunResult; card: AssistantCard | null }> {
  const suggestion = SUGGESTIONS.find((item) => item.id === id);
  if (!suggestion) throw new AssistantDomainError("NOT_FOUND", "Không tìm thấy gợi ý.");
  if (suggestion.mode !== "run") throw new AssistantDomainError("VALIDATION_ERROR", "Gợi ý này không chạy trực tiếp.");
  const result = await runTool(findTool(suggestion.tool), suggestion.tool, suggestion.args ?? {}, context);
  return { result, card: result.status === "ok" ? result.output.card : null };
}
