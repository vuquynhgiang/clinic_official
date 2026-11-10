import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import { createDomainErrorClass } from "@/server/shared/domain-error";
import {
  DEFAULT_PRESET, PARACLINICAL_FLAG, STAGE_LABELS, STAGE_RULES, WORKFLOW_PRESETS, WORKFLOW_STAGES, presetWorkflow, stageViolations,
  type BusinessType, type Stages, type StoredPreset, type WorkflowPreset,
} from "@/shared/workflow";

export class SettingsDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "ERR_PLAN_UPGRADE_REQUIRED">("SettingsDomainError") {}

const NAME_MAX = 200;

export type WorkflowSetting = { preset: StoredPreset; express: boolean; stages: Stages };
export type SettingsView = {
  businessName: string | null;
  businessType: BusinessType;
  /** Trạng thái thuê bao từ Ecosystem; null khi chưa cấu hình hoặc chưa lấy được. */
  subscription: { status: string | null; validUntil: string | null } | null;
  paraclinicalAvailable: boolean;
  /** Chỉ loại hình CLINIC có cấu hình quy trình (nhà thuốc giai đoạn 1 có một quy trình cố định). */
  workflow: (WorkflowSetting & { effectiveStages: Stages; presets: Record<WorkflowPreset, { stages: Stages; express: boolean }>; rules: { required: string[]; forbidden: string[] } }) | null;
  updatedAt: string | null;
};

const stagesSchema = z.object(Object.fromEntries(WORKFLOW_STAGES.map((stage) => [stage, z.boolean()])) as Record<(typeof WORKFLOW_STAGES)[number], z.ZodBoolean>).strict();
const UpdateSchema = z.object({
  businessName: z.string().trim().max(NAME_MAX, `Tên tối đa ${NAME_MAX} ký tự.`).nullable().optional(),
  workflow: z.object({ preset: z.enum(WORKFLOW_PRESETS).optional(), stages: stagesSchema.optional(), express: z.boolean().optional() }).strict()
    .refine((value) => Boolean(value.preset) !== Boolean(value.stages), { message: "Chọn một mẫu quy trình hoặc đặt từng chặng, không cả hai." }).optional(),
}).strict();

const businessTypeOf = (state: EntitlementState): BusinessType => state.entitlement?.businessType ?? "CLINIC";
const paraclinicalOf = (state: EntitlementState): boolean => state.entitlement?.flags[PARACLINICAL_FLAG] === true;

type Row = { businessName: string | null; workflowPreset: string; workflowExpress: boolean; stages: Prisma.JsonValue; updatedAt: Date };

function currentWorkflow(row: Row | null, type: BusinessType, paraclinical: boolean): WorkflowSetting {
  if (!row) return { preset: DEFAULT_PRESET, ...presetWorkflow(type, DEFAULT_PRESET, paraclinical) };
  return { preset: row.workflowPreset as StoredPreset, express: row.workflowExpress, stages: row.stages as unknown as Stages };
}

/** So sánh theo giá trị (JSONB trả khóa không theo thứ tự lúc ghi nên không so chuỗi JSON). */
function sameWorkflow(a: WorkflowSetting, b: WorkflowSetting): boolean {
  return a.preset === b.preset && a.express === b.express && WORKFLOW_STAGES.every((stage) => a.stages[stage] === b.stages[stage]);
}

function toView(row: Row | null, state: EntitlementState): SettingsView {
  const type = businessTypeOf(state);
  const paraclinical = paraclinicalOf(state);
  const entitlement = state.entitlement;
  let workflow: SettingsView["workflow"] = null;
  if (type === "CLINIC") {
    const current = currentWorkflow(row, type, paraclinical);
    workflow = {
      ...current,
      // Gói có thể mất tính năng sau khi chặng đã bật: chặng đó không còn hiệu lực.
      effectiveStages: { ...current.stages, PARACLINICAL: current.stages.PARACLINICAL && paraclinical },
      presets: Object.fromEntries(WORKFLOW_PRESETS.map((preset) => [preset, presetWorkflow(type, preset, paraclinical)])) as Record<WorkflowPreset, { stages: Stages; express: boolean }>,
      rules: { required: [...STAGE_RULES[type].required], forbidden: [...STAGE_RULES[type].forbidden] },
    };
  }
  return {
    businessName: row?.businessName ?? null, businessType: type,
    subscription: entitlement ? { status: entitlement.status, validUntil: entitlement.validUntil } : null,
    paraclinicalAvailable: paraclinical, workflow, updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

export async function getSettings(prisma: PrismaClient, state: EntitlementState): Promise<SettingsView> {
  return toView(await prisma.tenantSettings.findUnique({ where: { id: 1 } }), state);
}

/** PUT-style: đặt lại giá trị mong muốn nên gọi lại cùng nội dung không đổi gì và không ghi audit thêm. */
export async function updateSettings(prisma: PrismaClient, actorId: string, state: EntitlementState, body: unknown): Promise<SettingsView> {
  const parsed = UpdateSchema.safeParse(body ?? {});
  if (!parsed.success) throw new SettingsDomainError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.");
  const input = parsed.data;
  const type = businessTypeOf(state);
  const paraclinical = paraclinicalOf(state);
  const row = await prisma.tenantSettings.findUnique({ where: { id: 1 } });
  const before = { businessName: row?.businessName ?? null, workflow: type === "CLINIC" ? currentWorkflow(row, type, paraclinical) : null };

  let nextName = before.businessName;
  if (input.businessName !== undefined) nextName = input.businessName === null || input.businessName === "" ? null : input.businessName;

  let nextWorkflow = currentWorkflow(row, type, paraclinical);
  if (input.workflow) {
    if (type !== "CLINIC") throw new SettingsDomainError("VALIDATION_ERROR", "Loại hình này không có cấu hình quy trình.");
    const { preset, stages, express } = input.workflow;
    nextWorkflow = preset
      ? { preset, ...presetWorkflow(type, preset, paraclinical) }
      : { preset: "CUSTOM", stages: stages!, express: express ?? nextWorkflow.express };
    const violations = stageViolations(type, nextWorkflow.stages);
    if (violations.length > 0) {
      const first = violations[0];
      throw new SettingsDomainError("VALIDATION_ERROR", first.code === "ERR_STAGE_REQUIRED" ? `Chặng "${STAGE_LABELS[first.stage]}" là bắt buộc.` : `Chặng "${STAGE_LABELS[first.stage]}" không dùng cho loại hình này.`);
    }
    if (nextWorkflow.stages.PARACLINICAL && !paraclinical) throw new SettingsDomainError("ERR_PLAN_UPGRADE_REQUIRED", "Gói cước hiện tại chưa có chặng Cận lâm sàng. Liên hệ quản trị viên để nâng cấp gói.");
  }

  const changedName = nextName !== before.businessName;
  const changedWorkflow = type === "CLINIC" && !sameWorkflow(nextWorkflow, before.workflow!);
  if (row && !changedName && !changedWorkflow) return toView(row, state);

  const saved = await prisma.$transaction(async (transaction) => {
    const data = { businessName: nextName, workflowPreset: nextWorkflow.preset, workflowExpress: nextWorkflow.express, stages: nextWorkflow.stages as unknown as Prisma.InputJsonValue, updatedBy: actorId };
    const result = await transaction.tenantSettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
    await transaction.auditEvent.create({
      data: {
        actorId, action: "settings.update", objectType: "tenant_settings", objectId: "1",
        metadata: { ...(changedName ? { businessName: { from: before.businessName, to: nextName } } : {}), ...(changedWorkflow ? { workflow: { from: before.workflow, to: nextWorkflow } } : {}), initial: !row } as unknown as Prisma.InputJsonValue,
      },
    });
    return result;
  });
  return toView(saved, state);
}

/** Quy trình có chặng Thu ngân riêng (bật CASHIER và không phải Express: một người làm mọi chặng thì không có quầy thu ngân tách). Chưa có cấu hình = Express = tắt. */
export async function isCashierStageActive(prisma: PrismaClient): Promise<boolean> {
  const row = await prisma.tenantSettings.findUnique({ where: { id: 1 }, select: { workflowExpress: true, stages: true } });
  return Boolean(row && !row.workflowExpress && (row.stages as unknown as Partial<Stages>).CASHIER === true);
}
