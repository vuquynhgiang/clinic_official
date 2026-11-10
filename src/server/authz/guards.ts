import { getRoleOverrides } from "./role-overrides";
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
  const decision = authorize(doctor, permission, await getEntitlementState(), await getRoleOverrides());
  if (!decision.allowed && mode === "shadow") {
    console.warn("rbac_would_deny", { permission, reason: decision.reason, doctorId: doctor.id, where });
    return { allowed: true };
  }
  return decision;
}

/** Cần đủ mọi quyền trong danh sách (vd. đánh dấu "đã đến" sinh phiếu khám nên cần cả quyền lịch hẹn lẫn quyền ghi phiếu). */
async function decideAll(doctor: AuthenticatedDoctor, permissions: readonly Permission[], where: string, any = false): Promise<Decision & { permission?: Permission }> {
  let firstDenied: (Decision & { permission?: Permission }) | null = null;
  for (const permission of permissions) {
    const decision = await decide(doctor, permission, where);
    if (decision.allowed) { if (any) return { allowed: true }; continue; }
    if (!any) return { ...decision, permission };
    firstDenied ??= { ...decision, permission };
  }
  return firstDenied ?? { allowed: true };
}

/** Khóa JSON mang giá vốn: bị bỏ khỏi phản hồi khi người gọi thiếu `stock.cost.view` (chỉ ở chế độ enforce). */
export const COST_KEYS: readonly string[] = ["purchasePrice"];

function stripKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripKeys);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([key]) => !COST_KEYS.includes(key)).map(([key, inner]) => [key, stripKeys(inner)]));
  return value;
}

async function redactCostFromResponse(response: Response): Promise<Response> {
  if (!response.headers.get("content-type")?.includes("application/json")) return response;
  const body = await response.clone().json().catch(() => undefined);
  if (body === undefined) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(JSON.stringify(stripKeys(body)), { status: response.status, statusText: response.statusText, headers });
}

/** Người này có quyền theo chế độ hiện tại không (off và shadow luôn là có). Dùng cho logic cần rẽ nhánh theo quyền, như giữ nguyên giá vốn khi sửa thuốc. */
export async function canNow(doctor: AuthenticatedDoctor, permission: Permission): Promise<boolean> {
  if (rbacMode() !== "enforce") return true;
  return authorize(doctor, permission, await getEntitlementState(), await getRoleOverrides()).allowed;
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
export async function requirePagePermission(permission: Permission | readonly Permission[]): Promise<AuthenticatedDoctor | null> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return null;
  // Nhiều quyền: chỉ cần một (vd mục Tổ chức mở cho ai có bất kỳ quyền quản trị nào).
  const decision = Array.isArray(permission) ? await decideAll(doctor, permission as readonly Permission[], "page", true) : await decide(doctor, permission as Permission, "page");
  if (!decision.allowed) redirect("/forbidden");
  return doctor;
}

type GuardedRoute<A extends unknown[]> = ((request?: Request, ...rest: A) => Promise<Response>) & { guardedBy: readonly Permission[] };

/**
 * Giống `withPermission` nhưng giữ nguyên chữ ký handler (request, ...rest) vì handler tự lấy người dùng khi cần; dùng để bọc
 * các route đã có sẵn mà không phải sửa thân hàm. Gắn `guardedBy` để test phủ route kiểm tra mọi handler đã khai báo quyền.
 */
export type GuardOptions = {
  /** Danh sách quyền: mặc định cần đủ tất cả; `any` thì chỉ cần một. */
  any?: boolean;
  /** Bỏ giá vốn (`purchasePrice`) khỏi phản hồi JSON khi người gọi thiếu `stock.cost.view`. */
  redactCost?: boolean;
};

export function guardRoute<A extends unknown[]>(permission: Permission | readonly Permission[], handler: (request: Request, ...rest: A) => Response | Promise<Response>, options: GuardOptions = {}): GuardedRoute<A> {
  const required: readonly Permission[] = Array.isArray(permission) ? permission : [permission as Permission];
  const guarded = async (request?: Request, ...rest: A): Promise<Response> => {
    const doctor = await getCurrentDoctor();
    if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
    // Một số handler (và test) được gọi không kèm request; vẫn phải kiểm tra quyền.
    const method = request?.method ?? "GET";
    const path = request ? new URL(request.url).pathname : "(không rõ)";
    const decision = await decideAll(doctor, required, `${method} ${path}`, options.any);
    if (!decision.allowed) {
      if (!["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) {
        await getPrismaClient().auditEvent.create({ data: { actorId: doctor.id, action: "rbac.denied", objectType: "route", objectId: path.slice(0, 100), metadata: { permission: decision.permission, reason: decision.reason, method } } }).catch(() => undefined);
      }
      return forbiddenResponse(decision.reason);
    }
    const response = await handler(request as Request, ...rest);
    if (options.redactCost && !(await canNow(doctor, "stock.cost.view"))) return redactCostFromResponse(response);
    return response;
  };
  return Object.assign(guarded, { guardedBy: required });
}

/** Dùng cho trang server: bỏ giá vốn khỏi dữ liệu truyền xuống giao diện khi người xem thiếu `stock.cost.view` (chỉ ở chế độ enforce). */
export async function withoutCostFor<T>(doctor: AuthenticatedDoctor, value: T): Promise<T> {
  return (await canNow(doctor, "stock.cost.view")) ? value : (stripKeys(value) as T);
}
