"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Permission } from "@/server/authz/permissions";

/**
 * Quyền hiệu lực của người đang đăng nhập để giao diện ẩn bớt nút và menu. Chỉ là tiện lợi: backend mới là nơi quyết định
 * (rbac-spec mục 3). Khi RBAC chưa ở chế độ enforce thì mọi thứ được coi là có quyền, đúng hành vi hiện tại.
 */
type PermissionsValue = { enforced: boolean; permissions: ReadonlySet<string> };
const PermissionsContext = createContext<PermissionsValue>({ enforced: false, permissions: new Set() });

export function PermissionsProvider({ enforced, permissions, children }: { enforced: boolean; permissions: string[]; children: ReactNode }) {
  const value = useMemo(() => ({ enforced, permissions: new Set(permissions) }), [enforced, permissions]);
  return <PermissionsContext.Provider value={value}>{children}</PermissionsContext.Provider>;
}

export function useCan(): (permission: Permission) => boolean {
  const { enforced, permissions } = useContext(PermissionsContext);
  return (permission) => !enforced || permissions.has(permission);
}

/** Khóa nút ghi khi thuê bao chỉ xem hoặc người dùng thiếu quyền ghi tương ứng. */
export function useWriteLocked(permission: Permission, subscriptionReadOnly: boolean): boolean {
  const can = useCan();
  return subscriptionReadOnly || !can(permission);
}
