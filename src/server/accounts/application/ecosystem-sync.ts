import type { PrismaClient } from "@/generated/prisma/client";
import { fetchEcosystemStaff, type StaffResult } from "@/server/entitlement/staff-client";
import { tenantEnv } from "@/server/tenancy/tenant-config";

/** Lúc đăng nhập hoặc làm mới phiên chỉ chờ Ecosystem tối đa chừng này; quá hạn thì dùng bản chụp đã lưu, không chặn người dùng. */
export const LOGIN_SYNC_TIMEOUT_MS = 3_000;
/** Làm mới phiên chỉ đồng bộ lại khi bản chụp cũ hơn mức này. */
export const RESYNC_AFTER_MS = 10 * 60 * 1000;

type OkStaff = Extract<StaffResult, { source: "ok" }>;
export type SyncOutcome = "synced" | "locked" | "skipped";

/**
 * Áp nhân sự lấy từ Ecosystem lên các tài khoản đã liên kết: ghi đè vai trò và cờ chủ (Ecosystem là nguồn), và khóa tài khoản
 * của nhân sự đã bị khóa bên đó (thu hồi phiên, ghi audit). Không khóa người chủ đang hoạt động cuối cùng để phòng khám không
 * bị mất người quản trị; trường hợp đó chỉ ghi audit `account.lock_by_ecosystem_skipped`.
 * Trả mã các tài khoản vừa bị khóa.
 */
export async function applyEcosystemStaff(prisma: PrismaClient, staff: OkStaff, onlyAccountId?: string): Promise<{ lockedIds: string[] }> {
  const byId = new Map(staff.items.map((item) => [item.id, item]));
  const accounts = await prisma.doctorAccount.findMany({ where: { externalSubject: { not: null }, ...(onlyAccountId ? { id: onlyAccountId } : {}) } });
  const lockedIds: string[] = [];
  const now = new Date();
  for (const account of accounts) {
    const member = byId.get(account.externalSubject!);
    if (!member) continue; // nhân sự không còn ở Ecosystem: giữ nguyên bản chụp
    const roles = member.roles.filter((role) => role !== "OWNER");
    const sameRoles = account.roles.length === roles.length && account.roles.every((role, index) => role === roles[index]);
    if (!sameRoles || account.isOwner !== member.isOwner || !account.rolesSyncedAt || now.getTime() - account.rolesSyncedAt.getTime() > 60_000) {
      await prisma.doctorAccount.update({ where: { id: account.id }, data: { roles, isOwner: member.isOwner, rolesSyncedAt: now } });
    }
    if (member.status === "DISABLED" && account.active) {
      if (account.isOwner || member.isOwner) {
        const otherOwners = await prisma.doctorAccount.count({ where: { active: true, isOwner: true, id: { not: account.id } } });
        if (otherOwners === 0) {
          await prisma.auditEvent.create({ data: { action: "account.lock_by_ecosystem_skipped", objectType: "DoctorAccount", objectId: account.id, metadata: { reason: "last_active_owner" } } });
          continue;
        }
      }
      await prisma.doctorAccount.update({ where: { id: account.id }, data: { active: false } });
      await prisma.authSession.updateMany({ where: { doctorId: account.id, revokedAt: null }, data: { revokedAt: now } });
      await prisma.auditEvent.create({ data: { action: "account.lock_by_ecosystem", objectType: "DoctorAccount", objectId: account.id, metadata: { externalSubject: account.externalSubject } } });
      lockedIds.push(account.id);
    }
  }
  return { lockedIds };
}

type SyncDeps = { fetchStaff?: () => Promise<StaffResult>; now?: () => Date };

/**
 * Đồng bộ một tài khoản lúc đăng nhập hoặc làm mới phiên. `skipped` khi tài khoản chỉ ở TH Clinic, chưa cấu hình Ecosystem,
 * Ecosystem không với tới được, hoặc (khi `onlyIfStale`) bản chụp còn mới: người dùng vẫn vào được bằng bản chụp hiện có.
 */
export async function syncAccountWithEcosystem(prisma: PrismaClient, account: { id: string; externalSubject: string | null; rolesSyncedAt: Date | null }, options: { onlyIfStale?: boolean } & SyncDeps = {}): Promise<SyncOutcome> {
  if (!account.externalSubject) return "skipped";
  const now = (options.now ?? (() => new Date()))();
  if (options.onlyIfStale && account.rolesSyncedAt && now.getTime() - account.rolesSyncedAt.getTime() < RESYNC_AFTER_MS) return "skipped";
  const staff = await (options.fetchStaff ?? (() => fetchEcosystemStaff(tenantEnv(), LOGIN_SYNC_TIMEOUT_MS)))();
  if (staff.source !== "ok") return "skipped";
  const { lockedIds } = await applyEcosystemStaff(prisma, staff, account.id);
  return lockedIds.includes(account.id) ? "locked" : "synced";
}
