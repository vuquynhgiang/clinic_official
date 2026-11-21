import { currentTenantId } from "./tenant-context";
import { normalizeLoginUsername } from "./tenant-resolution";

/** Tên đăng nhập người dùng gõ -> tên lưu trong DB của tenant hiện tại. Database riêng một tenant: giữ nguyên. */
export async function loginUsername(raw: string): Promise<string> {
  const tenantId = process.env.TENANCY_MODE === "shared" ? currentTenantId() : null;
  return tenantId ? normalizeLoginUsername(raw, tenantId) : raw;
}
