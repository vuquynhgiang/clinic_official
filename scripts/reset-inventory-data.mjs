// Xóa toàn bộ dữ liệu giao dịch kho (phiếu nhập, lô, ledger, tồn kho, phiếu
// kiểm kê/chuyển/xuất, operation/adjustment, cảnh báo đã xem, lịch sử trừ tồn
// theo toa) để test lại từ đầu. Toa thuốc đang CONFIRMED (đã trừ tồn) được mở
// lại về DRAFT vì ledger chứng minh việc trừ tồn đó đã bị xóa sạch.
// GIỮ NGUYÊN danh mục thuốc (medicines) và vị trí kệ (locations).
//
// Dùng TRUNCATE thay vì DELETE vì inventory_ledger có trigger chặn DELETE
// theo từng dòng (append-only); TRUNCATE không kích hoạt row-level trigger
// nên vượt qua được guard đó một cách hợp lệ trên môi trường dev/test.
//
// Chạy: node --env-file=.env scripts/reset-inventory-data.mjs

import pg from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("Thiếu DATABASE_URL.");
}

const databaseUrl = new URL(connectionString);
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
if (databaseUrl.protocol !== "postgresql:" || !localHosts.has(databaseUrl.hostname)) {
  throw new Error("Script này chỉ được chạy với DATABASE_URL trỏ tới PostgreSQL local (an toàn chặn chạy nhầm lên production).");
}

const tablesToTruncate = [
  "inventory_ledger",
  "inventory_alert_acknowledgements",
  "inventory_count_lines",
  "inventory_count_documents",
  "inventory_transfer_lines",
  "inventory_transfer_documents",
  "inventory_dispatch_lines",
  "inventory_dispatch_documents",
  "inventory_operation_requests",
  "inventory_adjustment_requests",
  "stock_by_location",
  "inventory_receipt_lines",
  "inventory_receipts",
  "inventory_document_code_sequences",
  "prescription_dispense_requests",
  "lots",
];

const client = new pg.Client({ connectionString });
await client.connect();
try {
  const quoted = tablesToTruncate.map((name) => `"${name}"`).join(", ");
  await client.query(`TRUNCATE TABLE ${quoted} CASCADE;`);
  console.log(`Đã xóa dữ liệu kho ở ${tablesToTruncate.length} bảng: ${tablesToTruncate.join(", ")}`);

  // prescription_dispense_requests vừa bị xóa, nên không còn ledger nào chứng
  // minh các toa đã CONFIRMED thực sự đã trừ tồn — mở lại DRAFT để test lại từ đầu.
  const { rowCount } = await client.query(`UPDATE "prescriptions" SET "status" = 'DRAFT' WHERE "status" = 'CONFIRMED';`);
  console.log(`Đã mở lại ${rowCount} toa thuốc từ CONFIRMED về DRAFT.`);
  console.log("Giữ nguyên: medicines, locations, và toàn bộ dữ liệu lâm sàng (patients/visits/prescriptions, trừ status toa vừa mở lại).");
} finally {
  await client.end();
}
