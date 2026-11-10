/**
 * Quy trình khám theo chặng, dùng chung server và UI. Hình dạng và quy tắc khớp `packages/shared` của EcosystemClinic
 * (workflow.ts); repo đó tách riêng nên khi một bên đổi quy tắc phải sửa cả hai.
 * Chặng TẮT chỉ là không thuộc quy trình; `express` nghĩa là một người làm mọi chặng đang bật trên một màn hình.
 */
export const WORKFLOW_STAGES = ["RECEPTION", "DOCTOR", "PARACLINICAL", "CASHIER", "DISPENSING", "SALES"] as const;
export type WorkflowStage = (typeof WORKFLOW_STAGES)[number];
export type Stages = Record<WorkflowStage, boolean>;

export const WORKFLOW_PRESETS = ["FULL", "LEAN", "EXPRESS"] as const;
export type WorkflowPreset = (typeof WORKFLOW_PRESETS)[number];
export type StoredPreset = WorkflowPreset | "CUSTOM";

export type BusinessType = "CLINIC" | "PHARMACY";

/** Cờ gói mở khóa chặng Cận lâm sàng. */
export const PARACLINICAL_FLAG = "ALLOW_SUBCLINICAL";

export const STAGE_LABELS: Record<WorkflowStage, string> = {
  RECEPTION: "Tiếp đón", DOCTOR: "Khám", PARACLINICAL: "Cận lâm sàng", CASHIER: "Thu ngân", DISPENSING: "Cấp thuốc", SALES: "Bán hàng",
};
export const PRESET_LABELS: Record<StoredPreset, string> = { FULL: "Đầy đủ", LEAN: "Gọn", EXPRESS: "Express", CUSTOM: "Tùy chỉnh" };

/** Loại hình nào bắt buộc và cấm chặng nào. */
export const STAGE_RULES: Record<BusinessType, { required: readonly WorkflowStage[]; forbidden: readonly WorkflowStage[] }> = {
  CLINIC: { required: ["DOCTOR"], forbidden: ["SALES"] },
  PHARMACY: { required: ["SALES"], forbidden: ["RECEPTION", "DOCTOR", "PARACLINICAL", "DISPENSING"] },
};

const none = (): Stages => ({ RECEPTION: false, DOCTOR: false, PARACLINICAL: false, CASHIER: false, DISPENSING: false, SALES: false });
const on = (...stages: WorkflowStage[]): Stages => ({ ...none(), ...Object.fromEntries(stages.map((stage) => [stage, true])) });

/** Ba mẫu quy trình dựng sẵn. FULL dùng mọi chặng mà gói cho phép. */
export function presetWorkflow(type: BusinessType, preset: WorkflowPreset, paraclinicalAvailable: boolean): { stages: Stages; express: boolean } {
  if (type === "PHARMACY") {
    if (preset === "LEAN") return { stages: on("SALES"), express: false };
    return { stages: on("SALES", "CASHIER"), express: preset === "EXPRESS" };
  }
  if (preset === "FULL") return { stages: { ...on("RECEPTION", "DOCTOR", "CASHIER", "DISPENSING"), PARACLINICAL: paraclinicalAvailable }, express: false };
  if (preset === "LEAN") return { stages: on("RECEPTION", "DOCTOR", "CASHIER"), express: false };
  return { stages: on("DOCTOR", "CASHIER", "DISPENSING"), express: true };
}

/** Quy trình mặc định của TH Clinic: Express, đúng hành vi đang chạy (khám, kê toa, hoàn thành thì trừ kho). */
export const DEFAULT_PRESET: WorkflowPreset = "EXPRESS";

export type StageViolation = { code: "ERR_STAGE_REQUIRED" | "ERR_STAGE_NOT_ALLOWED"; stage: WorkflowStage };

/** Quy tắc hình dạng chỉ phụ thuộc loại hình (gói cước được kiểm tra riêng). */
export function stageViolations(type: BusinessType, stages: Stages): StageViolation[] {
  const rules = STAGE_RULES[type];
  return [
    ...rules.required.filter((stage) => !stages[stage]).map((stage) => ({ code: "ERR_STAGE_REQUIRED" as const, stage })),
    ...rules.forbidden.filter((stage) => stages[stage]).map((stage) => ({ code: "ERR_STAGE_NOT_ALLOWED" as const, stage })),
  ];
}
