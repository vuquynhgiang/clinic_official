import type { PrismaClient } from "@/generated/prisma/client";
import type { OcrProposal } from "@/server/inventory/ocr/ocr-receipt-service";
import type { PendingDocumentSummary } from "./pending-types";
import type { DraftView } from "./draft-types";
import type { AssistantActor, AssistantPermission } from "./permissions";

/** Thẻ kết quả hiển thị trong khung chat; chỉ chứa dữ liệu đã lọc theo quyền của người dùng. */
export type AssistantCellValue = string | number | null;
export type AssistantCard =
  | { type: "table"; title: string; columns: { key: string; label: string; align?: "right" }[]; rows: Record<string, AssistantCellValue>[]; note?: string }
  | { type: "stats"; title: string; items: { label: string; value: AssistantCellValue }[]; note?: string }
  | { type: "text"; text: string }
  | { type: "draft"; draft: DraftView }
  | { type: "pending"; title: string; note?: string; items: PendingDocumentSummary[] };

/** `data` là phần đưa lại cho LLM (gọn, đã lọc quyền); `card` là phần hiển thị cho người dùng. */
export type ToolOutput = { data: unknown; card: AssistantCard | null };

export type ToolContext = {
  actor: AssistantActor;
  prisma: PrismaClient;
  now: Date;
  conversationId?: string;
  /** Thay thế được khi test: đọc ảnh chứng từ thành đề xuất dòng hàng (mặc định dùng OCR của phiếu nhập). */
  readInvoice?: (prisma: PrismaClient, image: Buffer, contentType: string) => Promise<OcrProposal>;
};

export type JsonSchemaObject = { type: "object"; properties: Record<string, unknown>; required?: string[] };

export type AssistantTool = {
  name: string;
  /** Nhãn ngắn hiển thị bên cạnh gợi ý. */
  label: string;
  description: string;
  parameters: JsonSchemaObject;
  permission: AssistantPermission;
  run(args: unknown, context: ToolContext): Promise<ToolOutput>;
};

export type ToolRunResult =
  | { status: "ok"; output: ToolOutput }
  | { status: "denied" | "error"; message: string };
