import { redirect } from "next/navigation";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import type { AuthenticatedDoctor } from "@/server/auth/application/auth-service";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { PLAN_UPGRADE_REQUIRED_CODE, PLAN_UPGRADE_REQUIRED_MESSAGE } from "@/server/entitlement/feature-flags";
import { authorize, rbacMode, type Decision } from "./authorize";
import type { Permission } from "./permissions";

const FORBIDDEN_MESSAGE = "Bạn chưa có quyền thực hiện thao tác này.";

export function forbiddenResponse(reason: "DENIED_ROLE" | "DENIED_PLAN"): Response {
  return reason === "DENIED_PLAN"
    ? Response.json({ error: { code: PLAN_UPGRADE_REQUIRED_CODE, message: PLAN_UPGRADE_REQUIRED_MESSAGE } }, { status: 403 })
    : Response.json({ error: { code: "FORBIDDEN", message: FORBIDDEN_MESSAGE } }, { status: 403 });
}

/** Quyết định cho người đang đăng nhập theo chế độ RBAC; `off` không tính gì. Chế độ `shadow` chỉ ghi log. */
async function decide(doctor: AuthenticatedDoctor, permission: Permission, where: string): Promise<Decision> {
  const mode = rbacMode();
  if (mode === "off") return { allowed: true };
  const decision = authorize(doctor, permission, await getEntitlementState());
  if (!decision.allowed && mode === "shadow") {
    console.warn("rbac_would_deny", { permission, reason: decision.reason, doctorId: doctor.id, where });
    return { allowed: true };
  }
  return decision;
}

/** Cần đủ mọi quyền trong danh sách (vd. đánh dấu "đã đến" sinh phiếu khám nên cần cả quyền lịch hẹn lẫn quyền ghi phiếu). */
async function decideAll(doctor: AuthenticatedDoctor, permissions: readonly Permission[], where: string): Promise<Decision & { permission?: Permission }> {
  for (const permission of permissions) {
    const decision = await decide(doctor, permission, where);
    if (!decision.allowed) return { ...decision, permission };
  }
  return { allowed: true };
}

type RouteHandler<A extends unknown[]> = (doctor: AuthenticatedDoctor, request: Request, ...rest: A) => Promise<Response>;

/**
 * Bọc handler của route API: 401 nếu chưa đăng nhập, 403 nếu thiếu quyền (`FORBIDDEN`) hoặc gói không có tính năng
 * (`ERR_PLAN_UPGRADE_REQUIRED`). Thao tác ghi bị từ chối được ghi `audit_events` (`rbac.denied`).
 */
export function withPermission<A extends unknown[]>(permission: Permission, handler: RouteHandler<A>): (request: Request, ...rest: A) => Promise<Response> {
  return async (request, ...rest) => {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const path = new URL(request.url).pathname;
    const decision = await decide(doctor, permission, `${request.method} ${path}`);
    if (!decision.allowed) {
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase())) {
        await getPrismaClient().auditEvent.create({ data: { actorId: doctor.id, action: "rbac.denied", objectType: "route", objectId: path.slice(0, 100), metadata: { permission, reason: decision.reason, method: request.method } } }).catch(() => undefined);
      }
      return forbiddenResponse(decision.reason);
    }
    return handler(doctor, request, ...rest);
  };
}

/**
 * Cho trang server: chưa đăng nhập trả `null` (layout đã chuyển về /login); thiếu quyền chuyển tới trang 403 trước khi
 * render dữ liệu. Trả người dùng khi được phép.
 */
export async function requirePagePermission(permission: Permission): Promise<AuthenticatedDoctor | null> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;
  const decision = await decide(doctor, permission, "page");
  if (!decision.allowed) redirect("/forbidden");
  return doctor;
}

type GuardedRoute<A extends unknown[]> = ((request: Request, ...rest: A) => Promise<Response>) & { guardedBy: readonly Permission[] };

/**
 * Giống `withPermission` nhưng giữ nguyên chữ ký handler (request, ...rest) vì handler tự lấy người dùng khi cần; dùng để bọc
 * các route đã có sẵn mà không phải sửa thân hàm. Gắn `guardedBy` để test phủ route kiểm tra mọi handler đã khai báo quyền.
 */
export function guardRoute<A extends unknown[]>(permission: Permission | readonly Permission[], handler: (request: Request, ...rest: A) => Promise<Response>): GuardedRoute<A> {
  const required: readonly Permission[] = Array.isArray(permission) ? permission : [permission as Permission];
  const guarded = async (request: Request, ...rest: A): Promise<Response> => {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    const path = new URL(request.url).pathname;
    const decision = await decideAll(doctor, required, `${request.method} ${path}`);
    if (!decision.allowed) {
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase())) {
        await getPrismaClient().auditEvent.create({ data: { actorId: doctor.id, action: "rbac.denied", objectType: "route", objectId: path.slice(0, 100), metadata: { permission: decision.permission, reason: decision.reason, method: request.method } } }).catch(() => undefined);
      }
      return forbiddenResponse(decision.reason);
    }
    return handler(request, ...rest);
  };
  return Object.assign(guarded, { guardedBy: required });
}
