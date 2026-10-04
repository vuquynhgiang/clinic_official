import "dotenv/config";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "_data");
const transactions = JSON.parse(readFileSync(path.join(DATA_DIR, "Transactions.json"), "utf-8"));
const legacyPatientIds = JSON.parse(readFileSync(path.join(DATA_DIR, "legacy-patient-ids.json"), "utf-8"));

// Signature = bác sĩ thực hiện khám thật (khác Entryperson = người nhập liệu).
const SIGNATURE_TO_USERNAME = {
  "BS. Vũ Diệu Hương": "vudieuhuongo",
  "BS. Lê Văn Thảo": "lvtgamo76",
};
// Dòng thiếu Signature/dữ liệu rỗng hẳn: fallback actor để không chặn migrate (hiếm, kiểm tra lại sau).
const FALLBACK_USERNAME = "vudieuhuongo";

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

try {
  console.log(`DATABASE_URL target: ${process.env.DATABASE_URL}`);

  await client.query(`CREATE TABLE IF NOT EXISTS _migrate_visit_map (legacy_id text PRIMARY KEY, visit_id uuid NOT NULL, prescription_id uuid NOT NULL)`);

  const doctorRows = await client.query(`SELECT id, username FROM doctor_accounts`);
  const usernameToDoctorId = Object.fromEntries(doctorRows.rows.map((r) => [r.username, r.id]));

  const legacyVisitIdToIds = {};
  let created = 0;
  let skipped = 0;
  let skippedEmpty = 0;

  for (const row of transactions) {
    if (!row.ID || !row.Patients_id || !row.Date) {
      skippedEmpty += 1; // dòng hoàn toàn rỗng cuối bảng Excel.
      continue;
    }
    const legacyId = String(row.ID);

    const existingMap = await client.query(`SELECT visit_id, prescription_id FROM _migrate_visit_map WHERE legacy_id = $1`, [legacyId]);
    if (existingMap.rowCount > 0) {
      console.log(`[skip] Transactions.ID="${legacyId}" đã migrate trước đó.`);
      legacyVisitIdToIds[legacyId] = existingMap.rows[0];
      skipped += 1;
      continue;
    }

    const patientId = legacyPatientIds[String(row.Patients_id)];
    if (!patientId) {
      console.warn(`[warn] bỏ qua Transactions.ID="${legacyId}": không tìm thấy patient cho Patients_id="${row.Patients_id}" (có thể là bệnh nhân test đã bị loại).`);
      continue;
    }

    const doctorUsername = SIGNATURE_TO_USERNAME[row.Signature] ?? FALLBACK_USERNAME;
    const doctorId = usernameToDoctorId[doctorUsername];
    if (!doctorId) throw new Error(`Không tìm thấy DoctorAccount username="${doctorUsername}".`);

    const visitId = randomUUID();
    const prescriptionId = randomUUID();
    // serviceFee phải là bội số 1.000; Price=1 trong dữ liệu gốc là placeholder AppSheet (chưa nhập thật), coi là 0.
    const rawPrice = Number.isFinite(row.Price) ? Math.round(row.Price) : 0;
    const serviceFee = rawPrice % 1000 === 0 ? rawPrice : 0;
    const revisitDate = row["Next-appointment"] ?? null;

    await client.query(
      // status=DRAFT: nhất quán với AGENTS.md (Visit.status luôn DRAFT cho tới khi Story 3.5 - tính năng
      // chốt phiên bản - triển khai; không có Visit nào khác CONFIRMED trong hệ thống hiện tại).
      `INSERT INTO clinical_visits (id, patient_id, visit_date, status, reason_for_visit, symptoms, exam_findings, diagnosis, conclusion, recommendation, service_fee, revisit_date, created_by, created_at, updated_at)
       VALUES ($1, $2, $3, 'DRAFT', '', $4, '', $5, $6, $7, $8, $9, $10, now(), now())`,
      [
        visitId,
        patientId,
        row.Date,
        row.Description ?? "",
        row.Diagnosis ?? "",
        row.Conclusion ?? "",
        row.Treatment ?? "",
        serviceFee,
        revisitDate,
        doctorId,
      ],
    );
    await client.query(
      `INSERT INTO prescriptions (id, visit_id, status, total_amount, created_at, updated_at) VALUES ($1, $2, 'DRAFT', 0, now(), now())`,
      [prescriptionId, visitId],
    );
    await client.query(`INSERT INTO _migrate_visit_map (legacy_id, visit_id, prescription_id) VALUES ($1, $2, $3)`, [legacyId, visitId, prescriptionId]);

    console.log(`[created] Transactions.ID="${legacyId}" -> visit=${visitId} (patient=${row.Patients_id}, date=${row.Date})`);
    legacyVisitIdToIds[legacyId] = { visit_id: visitId, prescription_id: prescriptionId };
    created += 1;
  }

  const outPath = path.join(DATA_DIR, "legacy-visit-ids.json");
  const fs = await import("node:fs/promises");
  await fs.writeFile(outPath, JSON.stringify(legacyVisitIdToIds, null, 2), "utf-8");

  console.log(`\nTạo mới: ${created}, bỏ qua (đã migrate): ${skipped}, bỏ qua (dòng rỗng): ${skippedEmpty}`);
  console.log(`Đã lưu map Transactions.ID -> {visit_id, prescription_id} tại ${outPath}`);
} finally {
  await client.end();
}
