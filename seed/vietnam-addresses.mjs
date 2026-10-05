import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";

const root = path.join(process.cwd(), "seed", "vietnam_address");
const provinces = JSON.parse(await readFile(path.join(root, "provinces.json"), "utf8"));
const wards = JSON.parse(await readFile(path.join(root, "wards.json"), "utf8"));
const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query("BEGIN");
  const provinceIds = new Map();
  for (const province of provinces) {
    const result = await client.query(`INSERT INTO provinces (id, code, name, updated_at) VALUES (gen_random_uuid(), $1, $2, CURRENT_TIMESTAMP) ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, updated_at = CURRENT_TIMESTAMP RETURNING id`, [province.id, province.name]);
    provinceIds.set(province.id, result.rows[0].id);
  }
  for (const ward of wards) {
    const provinceId = provinceIds.get(ward.provinceId);
    if (!provinceId) throw new Error(`Không tìm thấy tỉnh ${ward.provinceId} của xã ${ward.id}.`);
    await client.query(`INSERT INTO wards (id, code, name, province_id, updated_at) VALUES (gen_random_uuid(), $1, $2, $3, CURRENT_TIMESTAMP) ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, province_id = EXCLUDED.province_id, updated_at = CURRENT_TIMESTAMP`, [ward.id, ward.name, provinceId]);
  }
  await client.query("COMMIT");
  console.log(`Đã seed ${provinces.length} tỉnh và ${wards.length} xã/phường.`);
} catch (error) { await client.query("ROLLBACK"); throw error; } finally { await client.end(); }
