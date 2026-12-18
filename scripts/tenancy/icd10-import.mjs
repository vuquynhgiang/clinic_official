#!/usr/bin/env node
/**
 * Nạp danh mục mã bệnh ICD-10 DÙNG CHUNG cho database nhiều phòng khám (quản trị nền tảng). Phòng khám không nhập được ở
 * database dùng chung (bảng chỉ đọc với vai trò ứng dụng). Mã đã có thì cập nhật tên; chạy lại được.
 *
 *   TARGET_ADMIN_DATABASE_URL=...  node scripts/tenancy/icd10-import.mjs --file danh-muc-icd10.csv
 *
 * Đọc file bằng đúng logic của màn nhập của phòng khám (src/shared/icd10-csv.ts).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { IcdCsvError, parseIcd10Csv } from "../../src/shared/icd10-csv.ts";

const pg = createRequire(path.join(process.cwd(), "package.json"))("pg");

export async function importIcd10Platform(url, text) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    if (!(await client.query("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")).rows[0].rolsuper) throw new Error("Cần kết nối bằng vai trò quản trị (superuser).");
    const chapters = (await client.query("SELECT chapter, range_code AS \"rangeCode\" FROM icd10_chapters")).rows;
    const parsed = parseIcd10Csv(text, chapters);
    const codes = parsed.entries.map(([code]) => code);
    const before = (await client.query("SELECT count(*)::int AS n FROM icd10_codes WHERE code = ANY($1::text[])", [codes])).rows[0].n;
    await client.query("BEGIN");
    try {
      for (let start = 0; start < parsed.entries.length; start += 500) {
        const batch = parsed.entries.slice(start, start + 500);
        await client.query(
          `INSERT INTO icd10_codes (code, name, chapter, active, updated_at)
           SELECT * , true, now() FROM unnest($1::text[], $2::text[], $3::text[])
           ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, chapter = EXCLUDED.chapter, active = true, updated_at = now()`,
          [batch.map(([code]) => code), batch.map(([, value]) => value.name), batch.map(([, value]) => value.chapter)],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
    return { rows: parsed.rows, added: parsed.entries.length - before, updated: before, skipped: parsed.skipped, errors: parsed.errors };
  } finally {
    await client.end();
  }
}

// pathToFileURL: trên Windows `file://${argv[1]}` ra `file://D:\...`, không bao giờ bằng `file:///D:/...` nên script thoát mà không chạy.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { file: { type: "string" } } });
  const url = process.env.TARGET_ADMIN_DATABASE_URL;
  if (!url || !values.file) { console.error("Cần TARGET_ADMIN_DATABASE_URL và --file <đường dẫn CSV>."); process.exit(1); }
  importIcd10Platform(url, readFileSync(values.file, "utf8")).then((result) => {
    console.log(`Đã nạp: ${result.added} mã mới, ${result.updated} mã cập nhật, bỏ qua ${result.skipped} dòng.`);
    for (const error of result.errors) console.log(`  ${error}`);
  }).catch((error) => { console.error(error instanceof IcdCsvError ? error.message : error.message); process.exit(1); });
}
