import "dotenv/config";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "_data");
const medicineTrans = JSON.parse(readFileSync(path.join(DATA_DIR, "MedicineTrans.json"), "utf-8"));
const transactions = JSON.parse(readFileSync(path.join(DATA_DIR, "Transactions.json"), "utf-8"));
const legacyVisitIds = JSON.parse(readFileSync(path.join(DATA_DIR, "legacy-visit-ids.json"), "utf-8"));
const legacyMedicineIds = JSON.parse(readFileSync(path.join(DATA_DIR, "legacy-medicine-ids.json"), "utf-8"));

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

try {
  console.log(`DATABASE_URL target: ${process.env.DATABASE_URL}`);

  // createPrescriptionLine() của service layer luôn snapshot giá HIỆN TẠI của Medicine, không cho ghi
  // đè giá lịch sử - nên ghi trực tiếp qua SQL ở đây để giữ đúng unitPriceSnapshot = giá thật lúc bán
  // (MedicineTrans.unit_price/Transactions.Price), theo quyết định đã chốt với chủ phòng khám.
  await client.query(`CREATE TABLE IF NOT EXISTS _migrate_prescription_line_map (legacy_key text PRIMARY KEY, line_id uuid NOT NULL)`);

  const medicineRows = await client.query(`SELECT id, barcode, unit_base, conversion_unit FROM medicines`);
  const barcodeToMedicine = Object.fromEntries(medicineRows.rows.map((r) => [r.barcode, r]));

  let createdLines = 0;
  let skippedLines = 0;
  const touchedPrescriptions = new Set();

  async function insertLine(legacyKey, prescriptionId, medicine, quantityBase, unitPrice, notes) {
    const existing = await client.query(`SELECT line_id FROM _migrate_prescription_line_map WHERE legacy_key = $1`, [legacyKey]);
    if (existing.rowCount > 0) {
      skippedLines += 1;
      return;
    }
    const lineId = randomUUID();
    await client.query(
      `INSERT INTO prescription_lines (id, prescription_id, medicine_id, quantity_base, unit_base_snapshot, conversion_unit_snapshot, unit_price_snapshot, notes, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), now())`,
      [lineId, prescriptionId, medicine.id, quantityBase, medicine.unit_base, medicine.conversion_unit, unitPrice, notes],
    );
    await client.query(`INSERT INTO _migrate_prescription_line_map (legacy_key, line_id) VALUES ($1, $2)`, [legacyKey, lineId]);
    touchedPrescriptions.add(prescriptionId);
    createdLines += 1;
  }

  // 1) MedicineTrans: toa thuốc chi tiết, join qua TranID -> Transactions.ID.
  for (const row of medicineTrans) {
    if (!row.ID || !row.TranID || !row.medicines_id) continue;
    const legacyKey = `medtrans:${row.ID}`;
    const visitIds = legacyVisitIds[String(row.TranID)];
    if (!visitIds) {
      console.warn(`[warn] bỏ qua MedicineTrans.ID="${row.ID}": không tìm thấy visit cho TranID="${row.TranID}".`);
      continue;
    }
    const medicine = barcodeToMedicine[String(row.medicines_id)];
    if (!medicine) {
      console.warn(`[warn] bỏ qua MedicineTrans.ID="${row.ID}": không tìm thấy medicine barcode="${row.medicines_id}".`);
      continue;
    }
    // quantity ở MedicineTrans đã là số lượng theo Cái (đơn vị cơ sở) trong dữ liệu gốc.
    await insertLine(legacyKey, visitIds.prescription_id, medicine, row.quantity, Math.round(row["unit price"]), "");
  }

  // 2) Transactions.Medicine_id: thuốc tiêm trực tiếp trong lượt khám (N0, "N5 , N6"), giá lấy từ Reports.
  for (const row of transactions) {
    if (!row.ID || !row.Medicine_id) continue;
    const visitIds = legacyVisitIds[String(row.ID)];
    if (!visitIds) continue; // dòng rỗng hoặc patient test đã bị bỏ qua ở phase trước.
    const codes = String(row.Medicine_id).split(",").map((c) => c.trim()).filter(Boolean);
    for (const code of codes) {
      const medicineId = legacyMedicineIds[code];
      if (!medicineId) {
        console.warn(`[warn] bỏ qua Transactions.ID="${row.ID}": không tìm thấy medicine cho mã "${code}".`);
        continue;
      }
      const medicine = medicineRows.rows.find((m) => m.id === medicineId);
      const legacyKey = `direct:${row.ID}:${code}`;
      // Giá trực tiếp trong Transactions không tách theo từng mã khi ghép nhiều ("N5 , N6"); dùng giá
      // mặc định của thuốc đó (đã migrate từ Reports.Unit Price) làm đơn giá, số lượng 1.
      const unitPriceRow = await client.query(`SELECT price FROM medicines WHERE id = $1`, [medicineId]);
      await insertLine(legacyKey, visitIds.prescription_id, medicine, 1, unitPriceRow.rows[0].price, "");
    }
  }

  // Cập nhật total_amount cho mọi prescription vừa thêm dòng (createPrescriptionLine thường tự làm việc này).
  for (const prescriptionId of touchedPrescriptions) {
    await client.query(
      `UPDATE prescriptions SET total_amount = COALESCE((SELECT sum(quantity_base * unit_price_snapshot) FROM prescription_lines WHERE prescription_id = $1), 0), updated_at = now() WHERE id = $1`,
      [prescriptionId],
    );
  }

  console.log(`\nDòng toa tạo mới: ${createdLines}, bỏ qua (đã migrate): ${skippedLines}`);
  console.log(`Đã cập nhật total_amount cho ${touchedPrescriptions.size} prescription.`);
} finally {
  await client.end();
}
