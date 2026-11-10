"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Thuê bao SUSPENDED/ARCHIVED: giao diện làm mờ các nút ghi (API vẫn là lớp chặn thật, xem src/proxy.ts). */
const SubscriptionReadOnlyContext = createContext(false);

export function SubscriptionReadOnlyProvider({ readOnly, children }: { readOnly: boolean; children: ReactNode }) {
  return <SubscriptionReadOnlyContext.Provider value={readOnly}>{children}</SubscriptionReadOnlyContext.Provider>;
}

export function useSubscriptionReadOnly(): boolean {
  return useContext(SubscriptionReadOnlyContext);
}

/** Dùng chung cho nút bị khóa vì thuê bao chỉ xem hoặc vì vai trò chưa có quyền ghi tương ứng. */
export const READ_ONLY_HINT = "Không thao tác được: thuê bao đang ở chế độ chỉ xem hoặc tài khoản chưa có quyền này.";
