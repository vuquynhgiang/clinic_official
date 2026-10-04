import "dotenv/config";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "_data");
const medicines = JSON.parse(readFileSync(path.join(DATA_DIR, "Medicines.json"), "utf-8"));
const reports = JSON.parse(readFileSync(path.join(DATA_DIR, "Reports.json"), "utf-8"));

// unitBase cơ sở của hệ thống mới chỉ có Hộp/Cái; Viên/Gói/Ống quy về Cái (conversionUnit=1).
const UNIT_MAP = { "Hộp": "Hộp", "Cái": "Cái", "Viên": "Cái", "Gói": "Cái", "Ống": "Cái" };
const TYPE_MAP = { "Thuốc uống": "Thuốc uống", "Thuốc tiêm": "Thuốc tiêm", "Dụng cụ y tế": "Dụng cụ y tế" };

function mapRow(row) {
  // 2 dòng (Aerius, Mydocalm) thiếu ĐVT trong dữ liệu gốc - mặc định Cái (xác nhận với chủ phòng khám).
  const unitBase = UNIT_MAP[row["ĐVT"] ?? "Cái"];
  if (!unitBase) throw new Error(`Không nhận diện được ĐVT "${row["ĐVT"]}" cho thuốc "${row.Description}".`);
  const medicineType = TYPE_MAP[row.Type];
  if (!medicineType) throw new Error(`Không nhận diện được Type "${row.Type}" cho thuốc "${row.Description}".`);
  const originalConversion = row["Số lượng/ hộp"] ?? 1;
  // unitBase gốc không phải Hộp (Viên/Gói/Ống/Cái) -> quy về Cái cơ sở, conversionUnit=1.
  const conversionUnit = row["ĐVT"] === "Hộp" ? originalConversion : 1;
  return {
    barcode: String(row.ID),
    name: row.Description,
    medicineType,
    unitBase,
    purchasePrice: Math.round(row["Unit Price"]),
    price: Math.round(row["Giá bán"]),
    conversionUnit,
  };
}

function mapReportRow(row) {
  const unitBase = UNIT_MAP[row["ĐVT"]];
  if (!unitBase) throw new Error(`Không nhận diện được ĐVT "${row["ĐVT"]}" cho thuốc tiêm "${row.ID}".`);
  return {
    barcode: `LEGACY-${row.ID}`, // N0..N5 không có barcode thật, đặt mã nội bộ để tránh trùng/NULL lẫn lộn.
    name: row.Description,
    medicineType: "Thuốc tiêm",
    unitBase,
    purchasePrice: Math.round(row["Unit Price"]),
    price: Math.round(row["Unit Price"]), // Reports sheet không có cột giá bán riêng, dùng Unit Price cho cả 2.
    conversionUnit: 1,
    legacyId: row.ID, // N0..N5, dùng để map Transactions.Medicine_id ở phase sau.
  };
}

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

try {
  console.log(`DATABASE_URL target: ${process.env.DATABASE_URL}`);
  const now = new Date();
  let createdCount = 0;
  let skippedCount = 0;

  async function upsertMedicine(data) {
    const existing = await client.query(`SELECT id FROM medicines WHERE barcode = $1`, [data.barcode]);
    if (existing.rowCount > 0) {
      console.log(`[skip] barcode="${data.barcode}" (${data.name}) đã tồn tại.`);
      skippedCount += 1;
      return existing.rows[0].id;
    }
    const id = randomUUID();
    await client.query(
      `INSERT INTO medicines (id, barcode, name, medicine_type, unit_base, price, purchase_price, conversion_unit, reorder_threshold, active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, true, $9, $9)`,
      [id, data.barcode, data.name, data.medicineType, data.unitBase, data.price, data.purchasePrice, data.conversionUnit, now],
    );
    const specId = randomUUID();
    await client.query(
      `INSERT INTO medicine_specifications (id, medicine_id, barcode, unit_base, conversion_unit, effective_from, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $6)`,
      [specId, id, data.barcode, data.unitBase, data.conversionUnit, now],
    );
    console.log(`[created] barcode="${data.barcode}" (${data.name}) id=${id}`);
    createdCount += 1;
    return id;
  }

  const legacyIdToMedicineId = {};

  for (const row of medicines) {
    const data = mapRow(row);
    await upsertMedicine(data);
  }

  for (const row of reports) {
    const data = mapReportRow(row);
    const id = await upsertMedicine(data);
    legacyIdToMedicineId[data.legacyId] = id;
  }

  const outPath = path.join(DATA_DIR, "legacy-medicine-ids.json");
  const fs = await import("node:fs/promises");
  await fs.writeFile(outPath, JSON.stringify(legacyIdToMedicineId, null, 2), "utf-8");

  console.log(`\nTạo mới: ${createdCount}, bỏ qua (đã tồn tại): ${skippedCount}`);
  console.log(`Đã lưu map N0..N5 -> medicine id tại ${outPath}`);
} finally {
  await client.end();
}
