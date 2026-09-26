import "dotenv/config";
import { Client } from "pg";

const medicines = [
  { barcode: "TH-001", name: "Paracetamol 500mg", medicineType: "Thuốc uống", unitBase: "Hộp", description: "Thuốc giảm đau, hạ sốt", priceVnd: 35000, purchasePriceVnd: 28000, conversionUnit: 10, reorderThreshold: 20 },
  { barcode: "TH-002", name: "Amoxicillin 500mg", medicineType: "Thuốc uống", unitBase: "Hộp", description: "Kháng sinh nhóm penicillin", priceVnd: 65000, purchasePriceVnd: 52000, conversionUnit: 10, reorderThreshold: 15 },
  { barcode: "TH-003", name: "Ibuprofen 400mg", medicineType: "Thuốc uống", unitBase: "Vỉ", description: "Thuốc giảm đau, chống viêm", priceVnd: 18000, purchasePriceVnd: 14000, conversionUnit: 10, reorderThreshold: 30 },
  { barcode: "TH-004", name: "Cetirizine 10mg", medicineType: "Thuốc uống", unitBase: "Hộp", description: "Thuốc chống dị ứng", priceVnd: 42000, purchasePriceVnd: 33000, conversionUnit: 10, reorderThreshold: 20 },
  { barcode: "TH-005", name: "Omeprazole 20mg", medicineType: "Thuốc uống", unitBase: "Hộp", description: "Thuốc điều trị tăng tiết acid dạ dày", priceVnd: 55000, purchasePriceVnd: 44000, conversionUnit: 10, reorderThreshold: 15 },
  { barcode: "TH-006", name: "Nước muối sinh lý 0,9%", medicineType: "Dụng cụ y tế", unitBase: "Cái", description: "Dung dịch vệ sinh và rửa vết thương", priceVnd: 8000, purchasePriceVnd: 6000, conversionUnit: 1, reorderThreshold: 50 },
  { barcode: "TH-007", name: "Lidocaine 2%", medicineType: "Thuốc tiêm", unitBase: "Hộp", description: "Thuốc gây tê tại chỗ", priceVnd: 120000, purchasePriceVnd: 95000, conversionUnit: 10, reorderThreshold: 10 },
  { barcode: "TH-008", name: "Vitamin C 500mg", medicineType: "Thuốc uống", unitBase: "Hộp", description: "Bổ sung vitamin C", priceVnd: 48000, purchasePriceVnd: 38000, conversionUnit: 10, reorderThreshold: 20 },
];

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

try {
  await client.query("BEGIN");
  for (const medicine of medicines) {
    await client.query(
      `INSERT INTO medicines
        (id, barcode, name, medicine_type, unit_base, description, price_vnd, purchase_price_vnd, conversion_unit, reorder_threshold, active, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT (barcode) DO UPDATE SET
         name = EXCLUDED.name,
         medicine_type = EXCLUDED.medicine_type,
         unit_base = EXCLUDED.unit_base,
         description = EXCLUDED.description,
         price_vnd = EXCLUDED.price_vnd,
         purchase_price_vnd = EXCLUDED.purchase_price_vnd,
         conversion_unit = EXCLUDED.conversion_unit,
         reorder_threshold = EXCLUDED.reorder_threshold,
         active = true,
         updated_at = CURRENT_TIMESTAMP`,
      [medicine.barcode, medicine.name, medicine.medicineType, medicine.unitBase, medicine.description, medicine.priceVnd, medicine.purchasePriceVnd, medicine.conversionUnit, medicine.reorderThreshold],
    );
  }
  await client.query("COMMIT");
  console.log(`Đã seed ${medicines.length} thuốc.`);
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
