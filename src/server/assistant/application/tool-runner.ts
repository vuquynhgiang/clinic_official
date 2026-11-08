import { z } from "zod";
import { DomainError } from "@/server/shared/domain-error";
import type { PrismaClient } from "@/generated/prisma/client";
import { AssistantDomainError, hasPermission } from "../domain/permissions";
import type { AssistantTool, ToolContext, ToolRunResult } from "../domain/assistant-types";

type AuditStatus = "ok" | "denied" | "error";

/** Ghi mọi lần gọi tool (kể cả bị từ chối) vào audit_events. Lỗi ghi audit không làm hỏng lượt gọi. */
async function writeAudit(prisma: PrismaClient, context: ToolContext, tool: string, params: unknown, status: AuditStatus, summary: string, latencyMs: number) {
  try {
    await prisma.auditEvent.create({
      data: {
        actorId: context.actor.doctorId, action: `assistant.tool.${tool}`, objectType: "assistant_tool", objectId: tool, correlationId: context.conversationId,
        metadata: { params: params === undefined ? null : JSON.parse(JSON.stringify(params)), status, summary, latencyMs },
      },
    });
  } catch (error) {
    console.error("assistant_audit_write_failed", { tool, errorName: error instanceof Error ? error.name : "UnknownError" });
  }
}

/**
 * Chạy một tool: kiểm quyền ở backend TRƯỚC khi chạy (LLM chỉ đề xuất), kiểm tham số bằng zod trong tool,
 * rồi ghi audit. Kết quả lỗi trả dạng có cấu trúc để orchestrator đưa lại cho LLM, không ném ra ngoài.
 */
export async function runTool(tool: AssistantTool | undefined, name: string, rawArgs: unknown, context: ToolContext): Promise<ToolRunResult> {
  const startedAt = Date.now();
  const finish = async (result: ToolRunResult, summary: string): Promise<ToolRunResult> => {
    await writeAudit(context.prisma, context, name, rawArgs, result.status, summary, Date.now() - startedAt);
    return result;
  };
  if (!tool) return finish({ status: "error", message: "Công cụ không tồn tại." }, "unknown_tool");
  if (!hasPermission(context.actor, tool.permission)) return finish({ status: "denied", message: "Bạn chưa có quyền thực hiện thao tác này." }, `missing ${tool.permission}`);
  try {
    const output = await tool.run(rawArgs, context);
    return finish({ status: "ok", output }, "ok");
  } catch (error) {
    if (error instanceof z.ZodError) return finish({ status: "error", message: "Tham số không hợp lệ." }, "invalid_params");
    if (error instanceof AssistantDomainError && error.code === "FORBIDDEN") return finish({ status: "denied", message: error.message }, "forbidden");
    if (error instanceof DomainError) return finish({ status: "error", message: error.message }, error.code);
    console.error("assistant_tool_unhandled_error", { tool: name, errorName: error instanceof Error ? error.name : "UnknownError", errorMessage: error instanceof Error ? error.message : undefined });
    return finish({ status: "error", message: "Không thể thực hiện thao tác lúc này." }, "unhandled_error");
  }
}
