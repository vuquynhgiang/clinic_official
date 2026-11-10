import type { EntitlementState } from "./entitlement-client";

/** Cờ tính năng của gói cước (tên theo EcosystemClinic, xem ecosystem-integration-giai-doan-1.md mục 5). */
export const FEATURE_FLAG_ASSISTANT = "ALLOW_ASSISTANT";

export const PLAN_UPGRADE_REQUIRED_CODE = "ERR_PLAN_UPGRADE_REQUIRED";
export const PLAN_UPGRADE_REQUIRED_MESSAGE = "Gói cước hiện tại chưa bao gồm tính năng này. Liên hệ quản trị viên để nâng cấp gói.";

/**
 * Chỉ tắt khi Ecosystem trả rõ cờ đó là `false`. Chưa cấu hình Ecosystem, chưa lấy được trạng thái, hoặc gói không nhắc tới cờ
 * thì coi là bật: không khóa nhầm tính năng của phòng khám đang làm việc (cùng nguyên tắc với chế độ chỉ xem).
 */
export function isFeatureEnabled(state: EntitlementState, flag: string): boolean {
  return state.entitlement?.flags[flag] !== false;
}

/** Cờ gói mà một đường dẫn API đòi hỏi; null nếu không gắn cờ nào. */
export function requiredFlagForApiPath(pathname: string): string | null {
  return pathname === "/api/assistant" || pathname.startsWith("/api/assistant/") ? FEATURE_FLAG_ASSISTANT : null;
}
