import type { PrismaClient } from "@/generated/prisma/client";
import { currentTenantId } from "@/server/tenancy/tenant-context";
import { upsertBy } from "@/server/shared/upsert";
import { buildSaleEvents, buildVisitEvents, type PatientEvent } from "./event-builders";
import { backfillPatient } from "./outbox";
import { PatientApiError, type PatientApiClient } from "./patient-api-client";

export const INDEX_BATCH = 500;
/** Một lượt chạy không đẩy quá chừng này lô để không kéo dài request; phần còn lại làm ở lượt sau. */
export const MAX_BATCHES_PER_RUN = 20;
export const LEASE_MS = 5 * 60_000;
const LINKS_PAGE = 200;

export type SyncOutcome =
  | { status: "DISABLED" | "BUSY" }
  | { status: "OK"; pushed: number; linksPulled: number; eventsSent: number; morePending: boolean }
  | { status: "ERROR"; code: PatientApiError["code"] | "UNKNOWN"; message: string };

const ensureState = (prisma: PrismaClient) => upsertBy(prisma.patientAppSyncState, { id: 1 }, { id: 1 }, {});

export async function setPatientAppEnabled(prisma: PrismaClient, enabled: boolean) {
  await upsertBy(prisma.patientAppSyncState, { id: 1 }, { id: 1, enabled }, { enabled });
}

export async function getPatientAppStatus(prisma: PrismaClient) {
  const state = await ensureState(prisma);
  const linked = await prisma.patientAppLink.count({ where: { status: "LINKED" } });
  return { enabled: state.enabled, lastRunAt: state.lastRunAt?.toISOString() ?? null, lastError: state.lastError, linkedPatients: linked };
}

/**
 * Một lượt đồng bộ với patient-api: (1) đẩy chỉ mục khớp của hồ sơ bệnh nhân mới hoặc vừa sửa (số điện thoại thô chỉ đi qua đây để
 * băm, không lưu ở patient-api); (2) kéo các liên kết bệnh nhân vừa xác nhận hoặc thu hồi. Cả hai đều theo con trỏ nên chạy lại bao
 * nhiêu lần cũng được. Lỗi mạng hay gói bị tắt chỉ ghi vào trạng thái, không ảnh hưởng nghiệp vụ khám bệnh.
 */
export async function runPatientAppSync(prisma: PrismaClient, client: PatientApiClient, now: () => Date = () => new Date()): Promise<SyncOutcome> {
  const state = await ensureState(prisma);
  if (!state.enabled) return { status: "DISABLED" };
  // Giữ chỗ: chỉ một lượt chạy tại một thời điểm (nhiều tab hoặc nhiều lần lưu hồ sơ cùng kích hoạt).
  const claimed = await prisma.patientAppSyncState.updateMany({
    where: { id: 1, OR: [{ runningSince: null }, { runningSince: { lt: new Date(now().getTime() - LEASE_MS) } }] },
    data: { runningSince: now() },
  });
  if (claimed.count === 0) return { status: "BUSY" };
  try {
    const settings = await prisma.tenantSettings.findUnique({ where: { id: 1 }, select: { businessName: true } });
    const identity = await prisma.printIdentity.findUnique({ where: { id: 1 }, select: { displayName: true } });
    // Phòng khám mới cấp phát (database dùng chung) chưa đặt tên doanh nghiệp lẫn tên trên mẫu in: dùng tên phòng khám của tenant,
    // để app bệnh nhân không hiện một đơn vị không tên (và bộ lọc theo đơn vị không bỏ sót nó).
    const tenantId = currentTenantId();
    const tenantName = tenantId ? (await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }))?.name?.trim() : null;
    const clinicName = settings?.businessName?.trim() || identity?.displayName?.trim() || tenantName || null;

    let pushed = 0, morePending = false;
    let cursorAt = state.indexCursorAt, cursorId = state.indexCursorId;
    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
      const patients = await prisma.patient.findMany({
        where: cursorAt ? { OR: [{ updatedAt: { gt: cursorAt } }, { updatedAt: cursorAt, id: { gt: cursorId ?? "00000000-0000-0000-0000-000000000000" } }] } : {},
        orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
        take: INDEX_BATCH,
        select: { id: true, fullName: true, phoneNormalized: true, birthYear: true, birthDate: true, active: true, updatedAt: true },
      });
      if (patients.length === 0) break;
      await client.putIndex(clinicName, patients.map((patient) => ({
        externalPatientId: patient.id,
        // Hồ sơ ngừng dùng hoặc mất số thì gửi số rỗng để gỡ khỏi chỉ mục.
        phone: patient.active ? patient.phoneNormalized : null,
        fullName: patient.fullName,
        birthYear: patient.birthYear ?? patient.birthDate?.getUTCFullYear() ?? null,
      })));
      const last = patients[patients.length - 1];
      cursorAt = last.updatedAt; cursorId = last.id;
      await prisma.patientAppSyncState.update({ where: { id: 1 }, data: { indexCursorAt: cursorAt, indexCursorId: cursorId } });
      pushed += patients.length;
      if (patients.length < INDEX_BATCH) break;
      if (batch === MAX_BATCHES_PER_RUN - 1) morePending = true;
    }
    // Không có hồ sơ nào đổi thì vẫn gửi tên phòng khám (danh sách rỗng): tên doanh nghiệp đổi, hay phòng khám mới chưa có tên
    // lúc gửi lần đầu, cũng cập nhật được sang app bệnh nhân mà không phải đợi hồ sơ bệnh nhân nào thay đổi.
    if (pushed === 0 && clinicName) await client.putIndex(clinicName, []);

    let linksPulled = 0;
    let linksCursor = Number(state.linksCursor);
    for (let page = 0; page < MAX_BATCHES_PER_RUN; page++) {
      const result = await client.getLinks(linksCursor, LINKS_PAGE);
      if (result.items.length > 0) {
        const known = new Set((await prisma.patient.findMany({ where: { id: { in: result.items.map((item) => item.externalPatientId).filter(isUuid) } }, select: { id: true } })).map((patient) => patient.id));
        for (const item of result.items) {
          if (!known.has(item.externalPatientId)) continue; // hồ sơ không còn ở phòng khám này
          const before = await prisma.patientAppLink.findUnique({ where: { linkId: item.linkId }, select: { status: true } });
          await prisma.patientAppLink.upsert({
            where: { linkId: item.linkId },
            update: { status: item.status, changedAt: new Date(item.changedAt) },
            create: { linkId: item.linkId, patientId: item.externalPatientId, status: item.status, changedAt: new Date(item.changedAt) },
          });
          linksPulled++;
          // Liên kết mới (hoặc liên kết lại sau khi thu hồi): đẩy bù lịch sử đã chốt của hồ sơ này.
          if (item.status === "LINKED" && before?.status !== "LINKED") await backfillPatient(prisma, item.externalPatientId);
        }
      }
      linksCursor = result.nextCursor;
      await prisma.patientAppSyncState.update({ where: { id: 1 }, data: { linksCursor: BigInt(linksCursor) } });
      if (result.items.length < LINKS_PAGE) break;
    }

    const outbox = await drainOutbox(prisma, client, clinicName);
    await prisma.patientAppSyncState.update({ where: { id: 1 }, data: { lastRunAt: now(), lastError: null } });
    return { status: "OK", pushed, linksPulled, eventsSent: outbox.sent, morePending: morePending || outbox.morePending };
  } catch (error) {
    const code = error instanceof PatientApiError ? error.code : "UNKNOWN";
    const message = error instanceof PatientApiError ? error.message : "Đồng bộ app bệnh nhân gặp lỗi không xác định.";
    if (!(error instanceof PatientApiError)) console.error("patient_app_sync_failed", { errorName: error instanceof Error ? error.name : "UnknownError", errorMessage: error instanceof Error ? error.message : undefined });
    await prisma.patientAppSyncState.update({ where: { id: 1 }, data: { lastRunAt: now(), lastError: message.slice(0, 500) } });
    return { status: "ERROR", code, message };
  } finally {
    await prisma.patientAppSyncState.update({ where: { id: 1 }, data: { runningSince: null } });
  }
}

const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export const OUTBOX_BATCH = 100;
/** Một sự kiện bị patient-api từ chối nhiều lần (dữ liệu hỏng) thì bỏ để không chặn cả hàng đợi. */
export const MAX_EVENT_ATTEMPTS = 5;

/**
 * Gửi các thay đổi đang chờ trong hàng đợi. Mỗi đối tượng (phiếu khám, phiếu bán) chỉ gửi MỘT lần với trạng thái hiện tại dù có bao nhiêu
 * dòng chờ; `version` là mã dòng lớn nhất nên bản gửi muộn hơn luôn thắng ở phía nhận. Lỗi tạm thời (mất mạng, gói tắt) dừng lượt chạy và
 * giữ nguyên hàng đợi; chỉ dòng đã gửi xong mới bị xóa.
 */
async function drainOutbox(prisma: PrismaClient, client: PatientApiClient, clinicName: string | null): Promise<{ sent: number; morePending: boolean }> {
  const rows = await prisma.patientAppOutbox.findMany({ orderBy: { id: "asc" }, take: OUTBOX_BATCH });
  if (rows.length === 0) return { sent: 0, morePending: false };
  const groups = new Map<string, { entityType: string; entityId: string; ids: bigint[]; version: bigint }>();
  for (const row of rows) {
    const key = `${row.entityType}:${row.entityId}`;
    const group = groups.get(key) ?? { entityType: row.entityType, entityId: row.entityId, ids: [], version: row.id };
    group.ids.push(row.id);
    if (row.id > group.version) group.version = row.id;
    groups.set(key, group);
  }
  let sent = 0;
  for (const group of groups.values()) {
    const version = Number(group.version);
    const events: PatientEvent[] = group.entityType === "VISIT" ? await buildVisitEvents(prisma, group.entityId, version, clinicName) : await buildSaleEvents(prisma, group.entityId, version, clinicName);
    if (events.length > 0) {
      try {
        await client.postEvents(events);
        sent += events.length;
      } catch (error) {
        // Lỗi tạm thời: dừng và thử lại lượt sau. Dữ liệu bị từ chối: tính số lần, quá hạn thì bỏ.
        if (!(error instanceof PatientApiError) || error.code !== "BAD_RESPONSE") throw error;
        const failed = await prisma.patientAppOutbox.updateManyAndReturn({ where: { id: { in: group.ids } }, data: { attempts: { increment: 1 }, lastError: error.message.slice(0, 300) }, select: { id: true, attempts: true } });
        if (failed.some((row) => row.attempts >= MAX_EVENT_ATTEMPTS)) {
          console.error("patient_app_event_dropped", { entityType: group.entityType, entityId: group.entityId });
          await prisma.patientAppOutbox.deleteMany({ where: { id: { in: group.ids } } });
        }
        continue;
      }
    }
    await prisma.patientAppOutbox.deleteMany({ where: { id: { in: group.ids } } });
  }
  return { sent, morePending: rows.length === OUTBOX_BATCH };
}
