import "dotenv/config";
import { Client } from "pg";

// Chuyển birth_year -> birth_date = 01/01/năm cho các bệnh nhân đã migrate ở
// 04-migrate-patients.mjs (lúc đó còn dùng birth_year). Theo quyết định mới:
// dữ liệu cũ chỉ có năm sinh -> quy ước birthDate = 01/01 của năm đó, không
// giữ song song birthYear (schema cấm nhập cả hai cùng lúc).
const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

try {
  console.log(`DATABASE_URL target: ${process.env.DATABASE_URL}`);

  const candidates = await client.query(
    `SELECT p.id, p.full_name, p.birth_year
     FROM patients p
     JOIN _migrate_patient_map m ON m.patient_id = p.id
     WHERE p.birth_year IS NOT NULL AND p.birth_date IS NULL`,
  );

  console.log(`Tìm thấy ${candidates.rowCount} bệnh nhân migrate còn dùng birth_year.`);

  let updated = 0;
  for (const row of candidates.rows) {
    await client.query(
      `UPDATE patients SET birth_date = make_date($1, 1, 1), birth_year = NULL, updated_at = now() WHERE id = $2`,
      [row.birth_year, row.id],
    );
    console.log(`[updated] ${row.full_name}: birth_year=${row.birth_year} -> birth_date=${row.birth_year}-01-01`);
    updated += 1;
  }

  console.log(`\nĐã cập nhật: ${updated}`);
} finally {
  await client.end();
}
