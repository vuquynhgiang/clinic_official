import type { PrismaClient } from "@/generated/prisma/client";
import { hashPassword } from "@/server/auth/domain/password";
import type { EntitlementState } from "@/server/entitlement/entitlement-client";
import type { EcosystemStaff, StaffResult } from "@/server/entitlement/staff-client";
import { createDomainErrorClass } from "@/server/shared/domain-error";

export class AccountDomainError extends createDomainErrorClass<"VALIDATION_ERROR" | "NOT_FOUND" | "CONFLICT" | "ERR_PLAN_UPGRADE_REQUIRED">("AccountDomainError") {}

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._@-]{2,99}$/;
const PASSWORD_MIN = 12;
const PASSWORD_MAX = 128;
const NAME_MAX = 200;
const QUOTA_KEY = "max_users";

export type AccountView = { id: string; username: string; displayName: string; active: boolean; isSelf: boolean; createdAt: string; link: { email: string | null; status: EcosystemStaff["status"] | null; roles: string[]; branchIds: string[] } | null };
export type AccountsView = {
  accounts: AccountView[];
  /** Nhân sự bên Ecosystem chưa có tài khoản TH Clinic (không gồm người đã bị khóa bên đó). */
  unlinkedStaff: EcosystemStaff[];
  ecosystem: StaffResult["source"];
  /** Hạn ngạch người dùng của gói; null = không giới hạn hoặc chưa biết. Chỉ đếm tài khoản đang hoạt động. */
  quota: { maxUsers: number | null; activeUsers: number };
};

const invalid = (message: string) => new AccountDomainError("VALIDATION_ERROR", message);
const maxUsersOf = (state: EntitlementState): number | null => state.entitlement?.quotas[QUOTA_KEY] ?? null;

async function revokeAllSessions(prisma: PrismaClient, doctorId: string) {
  await prisma.authSession.updateMany({ where: { doctorId, revokedAt: null }, data: { revokedAt: new Date() } });
}

function parsePassword(value: unknown): string {
  if (typeof value !== "string" || value.length < PASSWORD_MIN || value.length > PASSWORD_MAX) throw invalid(`Mật khẩu phải từ ${PASSWORD_MIN} đến ${PASSWORD_MAX} ký tự.`);
  return value;
}

async function assertWithinQuota(prisma: PrismaClient, state: EntitlementState): Promise<void> {
  const max = maxUsersOf(state);
  if (max !== null && await prisma.doctorAccount.count({ where: { active: true } }) >= max) {
    throw new AccountDomainError("ERR_PLAN_UPGRADE_REQUIRED", `Gói cước chỉ cho tối đa ${max} tài khoản đang hoạt động. Khóa bớt tài khoản hoặc liên hệ quản trị viên để nâng gói.`);
  }
}

/**
 * Danh sách tài khoản. Khi kéo được nhân sự từ Ecosystem thì đồng thời áp khóa một chiều: tài khoản gắn với nhân sự đã bị khóa
 * bên đó sẽ bị khóa ở đây (thu hồi phiên, ghi audit). Việc này chỉ xảy ra khi có người mở màn này.
 */
export async function listAccounts(prisma: PrismaClient, state: EntitlementState, staff: StaffResult, actorId: string): Promise<AccountsView> {
  const staffById = new Map(staff.source === "ok" ? staff.items.map((item) => [item.id, item]) : []);
  if (staff.source === "ok") {
    const toLock = (await prisma.doctorAccount.findMany({ where: { active: true, externalSubject: { not: null } }, select: { id: true, externalSubject: true } }))
      .filter((account) => staffById.get(account.externalSubject!)?.status === "DISABLED");
    for (const account of toLock) {
      await prisma.doctorAccount.update({ where: { id: account.id }, data: { active: false } });
      await revokeAllSessions(prisma, account.id);
      await prisma.auditEvent.create({ data: { action: "account.lock_by_ecosystem", objectType: "DoctorAccount", objectId: account.id, metadata: { externalSubject: account.externalSubject } } });
    }
  }
  const rows = await prisma.doctorAccount.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const linkedIds = new Set(rows.flatMap((row) => (row.externalSubject ? [row.externalSubject] : [])));
  return {
    accounts: rows.map((row) => {
      const member = row.externalSubject ? staffById.get(row.externalSubject) : undefined;
      return { id: row.id, username: row.username, displayName: row.displayName, active: row.active, isSelf: row.id === actorId, createdAt: row.createdAt.toISOString(), link: row.externalSubject ? { email: member?.email ?? null, status: member?.status ?? null, roles: member?.roles ?? [], branchIds: member?.branchIds ?? [] } : null } as AccountView;
    }),
    unlinkedStaff: staff.source === "ok" ? staff.items.filter((item) => item.status !== "DISABLED" && !linkedIds.has(item.id)) : [],
    ecosystem: staff.source,
    quota: { maxUsers: maxUsersOf(state), activeUsers: rows.filter((row) => row.active).length },
  };
}

export async function createAccount(prisma: PrismaClient, actorId: string, state: EntitlementState, staff: StaffResult, body: Record<string, unknown>): Promise<{ id: string }> {
  const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
  if (!USERNAME_PATTERN.test(username)) throw invalid("Tên đăng nhập 3–100 ký tự gồm chữ thường, số và . _ @ -, bắt đầu bằng chữ hoặc số.");
  if (!displayName || displayName.length > NAME_MAX) throw invalid(`Họ tên phải từ 1 đến ${NAME_MAX} ký tự.`);
  const password = parsePassword(body.password);

  let externalSubject: string | null = null;
  if (body.externalSubject !== undefined && body.externalSubject !== null) {
    if (typeof body.externalSubject !== "string") throw invalid("Nhân sự cần liên kết không hợp lệ.");
    if (staff.source !== "ok") throw invalid("Không lấy được danh sách nhân sự từ quản trị hệ thống để liên kết. Thử lại sau.");
    const member = staff.items.find((item) => item.id === body.externalSubject);
    if (!member) throw invalid("Không tìm thấy nhân sự này ở quản trị hệ thống.");
    if (member.status === "DISABLED") throw invalid("Nhân sự này đang bị khóa ở quản trị hệ thống.");
    if (await prisma.doctorAccount.findUnique({ where: { externalSubject: member.id } })) throw new AccountDomainError("CONFLICT", "Nhân sự này đã có tài khoản.");
    externalSubject = member.id;
  }
  if (await prisma.doctorAccount.findUnique({ where: { username } })) throw new AccountDomainError("CONFLICT", "Tên đăng nhập đã được dùng.");
  await assertWithinQuota(prisma, state);

  const passwordHash = await hashPassword(password);
  const created = await prisma.$transaction(async (transaction) => {
    const account = await transaction.doctorAccount.create({ data: { username, displayName, passwordHash, externalSubject } });
    await transaction.auditEvent.create({ data: { actorId, action: "account.create", objectType: "DoctorAccount", objectId: account.id, metadata: { username, externalSubject } } });
    return account;
  });
  return { id: created.id };
}

export async function setAccountActive(prisma: PrismaClient, actorId: string, state: EntitlementState, staff: StaffResult, id: string, active: unknown): Promise<void> {
  if (typeof active !== "boolean") throw invalid("Trạng thái không hợp lệ.");
  const account = /^[0-9a-f-]{36}$/i.test(id) ? await prisma.doctorAccount.findUnique({ where: { id } }) : null;
  if (!account) throw new AccountDomainError("NOT_FOUND", "Không tìm thấy tài khoản.");
  if (account.active === active) return;
  if (!active) {
    if (account.id === actorId) throw invalid("Không thể tự khóa tài khoản của chính bạn.");
    if (await prisma.doctorAccount.count({ where: { active: true, id: { not: account.id } } }) === 0) throw invalid("Phải còn ít nhất một tài khoản hoạt động.");
  } else {
    if (account.externalSubject && staff.source === "ok" && staff.items.find((item) => item.id === account.externalSubject)?.status === "DISABLED") throw invalid("Nhân sự này đang bị khóa ở quản trị hệ thống nên chưa mở khóa được.");
    await assertWithinQuota(prisma, state);
  }
  await prisma.$transaction(async (transaction) => {
    await transaction.doctorAccount.update({ where: { id: account.id }, data: { active } });
    if (!active) await transaction.authSession.updateMany({ where: { doctorId: account.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await transaction.auditEvent.create({ data: { actorId, action: active ? "account.unlock" : "account.lock", objectType: "DoctorAccount", objectId: account.id } });
  });
}

export async function resetAccountPassword(prisma: PrismaClient, actorId: string, id: string, password: unknown): Promise<void> {
  const account = /^[0-9a-f-]{36}$/i.test(id) ? await prisma.doctorAccount.findUnique({ where: { id } }) : null;
  if (!account) throw new AccountDomainError("NOT_FOUND", "Không tìm thấy tài khoản.");
  const passwordHash = await hashPassword(parsePassword(password));
  await prisma.$transaction(async (transaction) => {
    await transaction.doctorAccount.update({ where: { id: account.id }, data: { passwordHash } });
    // Đổi mật khẩu của chính mình thì giữ phiên hiện tại; đặt lại cho người khác thì buộc đăng nhập lại.
    if (account.id !== actorId) await transaction.authSession.updateMany({ where: { doctorId: account.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await transaction.auditEvent.create({ data: { actorId, action: "account.reset_password", objectType: "DoctorAccount", objectId: account.id } });
  });
}
