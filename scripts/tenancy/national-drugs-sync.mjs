#!/usr/bin/env node
/**
 * Đồng bộ danh mục thuốc dùng chung từ Ecosystem về bản sao chỉ đọc `national_drugs` (bước 3 của
 * _bmad-output/planning-artifacts/danh-muc-thuoc-dung-chung-thiet-ke.md). Chạy bằng quyền quản trị vì vai trò ứng dụng chỉ được đọc bảng này.
 *
 *   TARGET_ADMIN_DATABASE_URL=... ECOSYSTEM_URL=http://... ECOSYSTEM_CATALOG_KEY=<khóa dịch vụ bất kỳ còn hiệu lực> \
 *     node scripts/tenancy/national-drugs-sync.mjs
 *
 * Kéo các dòng đổi sau con trỏ (Ecosystem `GET /catalog/drugs/changes`), ghi từng trang và con trỏ trong cùng một giao dịch:
 * hỏng giữa chừng thì lần sau chạy tiếp từ trang chưa ghi. Database riêng (một phòng khám) chạy lệnh này cho từng database.
 * Nên chạy hằng ngày (cron) và ngay sau khi quản trị nền tảng nạp file mới.
 *
 * Xác thực với Ecosystem: khóa dịch vụ (`serviceKey`, header x-service-key) hoặc token cấp phát nền tảng (`bearer`, dùng khi
 * Super Admin bấm "Đồng bộ ngay": provision-server chạy hàm này). Khóa tư vấn (advisory lock) chặn hai lần chạy chồng nhau
 * trên cùng database: lần sau trả lỗi `SYNC_RUNNING` thay vì chờ.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const pg = createRequire(path.join(process.cwd(), "package.json"))("pg");
const COLUMNS = [
  "national_code", "registration_number", "previous_registration_number", "name", "active_ingredient", "strength", "dosage_form",
  "packaging", "standard", "shelf_life", "registrant_company", "registrant_country", "manufacturer_company", "manufacturer_country",
  "decision_number", "issued_on", "expires_on", "withdrawn", "is_active",
];
const PAGE_SIZE = 500;
const MAX_PAGES = 1_000;

const LOCK_KEY = 7_315_002; // khóa tư vấn riêng của đồng bộ danh mục thuốc

export class SyncRunningError extends Error {
  constructor() { super("Đang có một lần đồng bộ khác chạy."); this.code = "SYNC_RUNNING"; }
}

export async function syncNationalDrugs({ url, ecosystemUrl, serviceKey, bearer, fetchFn = fetch }) {
  if (!ecosystemUrl || (!serviceKey && !bearer)) throw new Error("Cần ECOSYSTEM_URL và ECOSYSTEM_CATALOG_KEY.");
  const auth = serviceKey ? { "x-service-key": serviceKey } : { authorization: `Bearer ${bearer}` };
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  let synced = 0, pages = 0, locked = false;
  try {
    if (!(await client.query("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")).rows[0].rolsuper) throw new Error("Cần kết nối bằng vai trò quản trị (superuser).");
    locked = (await client.query("SELECT pg_try_advisory_lock($1) AS ok", [LOCK_KEY])).rows[0].ok;
    if (!locked) throw new SyncRunningError();
    await client.query("INSERT INTO national_drug_sync_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING");
    let cursor = (await client.query("SELECT cursor FROM national_drug_sync_state WHERE id = 1")).rows[0].cursor;
    for (; pages < MAX_PAGES; pages++) {
      const query = new URLSearchParams({ limit: String(PAGE_SIZE), ...(cursor ? { after: cursor } : {}) });
      let response;
      try {
        response = await fetchFn(`${ecosystemUrl.replace(/\/+$/, "")}/catalog/drugs/changes?${query}`, { headers: auth, signal: AbortSignal.timeout(30_000) });
      } catch {
        throw new Error("Không kết nối được Ecosystem.");
      }
      if (!response.ok) throw new Error(`Ecosystem từ chối (HTTP ${response.status}).`);
      const body = await response.json();
      const items = Array.isArray(body.items) ? body.items : [];
      await client.query("BEGIN");
      try {
        for (const item of items) {
          const values = COLUMNS.map((column) => item[column] ?? (column === "withdrawn" ? false : column === "is_active" ? true : null));
          await client.query(
            `INSERT INTO national_drugs (id, ${COLUMNS.join(", ")}, source_updated_at, synced_at)
             VALUES ($1, ${COLUMNS.map((_, i) => `$${i + 2}`).join(", ")}, $${COLUMNS.length + 2}, now())
             ON CONFLICT (id) DO UPDATE SET ${COLUMNS.map((column) => `${column} = EXCLUDED.${column}`).join(", ")}, source_updated_at = EXCLUDED.source_updated_at, synced_at = now()`,
            [item.id, ...values, item.updated_at],
          );
        }
        // Ecosystem trả con trỏ đủ độ chính xác của dòng cuối trang (không tự dựng từ updated_at đã bị làm tròn).
        if (body.cursor) cursor = body.cursor;
        await client.query("UPDATE national_drug_sync_state SET cursor = $1, last_run_at = now(), last_error = NULL WHERE id = 1", [cursor]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
      synced += items.length;
      if (!body.next) break;
    }
    return { synced, pages: pages + 1 };
  } catch (error) {
    // Lần chạy bị từ chối vì đang có lần khác chạy thì không ghi đè trạng thái của lần đang chạy.
    if (!(error instanceof SyncRunningError)) await client.query("UPDATE national_drug_sync_state SET last_run_at = now(), last_error = $1 WHERE id = 1", [String(error.message).slice(0, 500)]).catch(() => {});
    throw error;
  } finally {
    if (locked) await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => {});
    await client.end();
  }
}

/** Trạng thái bản sao: số thuốc, lần chạy gần nhất, lỗi gần nhất (để hiển thị ở Super Admin). */
export async function nationalDrugSyncStatus(url) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const row = (await client.query(`SELECT (SELECT count(*)::int FROM national_drugs) AS total,
      (SELECT count(*)::int FROM national_drugs WHERE is_active AND NOT withdrawn) AS usable,
      s.last_run_at, s.last_error FROM (SELECT 1) one LEFT JOIN national_drug_sync_state s ON s.id = 1`)).rows[0];
    return { total: row.total, usable: row.usable, lastRunAt: row.last_run_at ? row.last_run_at.toISOString() : null, lastError: row.last_error ?? null };
  } finally {
    await client.end();
  }
}

// pathToFileURL: trên Windows `file://${argv[1]}` ra `file://D:\...`, không bao giờ bằng `file:///D:/...` nên script thoát mà không chạy.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  syncNationalDrugs({ url: process.env.TARGET_ADMIN_DATABASE_URL, ecosystemUrl: process.env.ECOSYSTEM_URL, serviceKey: process.env.ECOSYSTEM_CATALOG_KEY })
    .then((result) => console.log(`Đã đồng bộ ${result.synced} thuốc (${result.pages} trang).`))
    .catch((error) => { console.error(error.message); process.exit(1); });
}
