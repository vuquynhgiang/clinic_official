import "dotenv/config";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "_data");
const patients = JSON.parse(readFileSync(path.join(DATA_DIR, "Patients.json"), "utf-8"));
const transactions = JSON.parse(readFileSync(path.join(DATA_DIR, "Transactions.json"), "utf-8"));

function normalizePhone(value) {
  if (!value) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const compact = raw.replace(/[\s().-]/g, "");
  if (/^\+84\d{9}$/.test(compact)) return `0${compact.slice(3)}`;
  if (/^84\d{9}$/.test(compact)) return `0${compact.slice(2)}`;
  if (/^0\d{9}$/.test(compact)) return compact;
  return compact;
}

const GENDER_MAP = { "Nam": "MALE", "Nữ": "FEMALE" };

function mapGender(value) {
  return GENDER_MAP[value] ?? "UNKNOWN";
}

// Ngày tạo hồ sơ ảnh hưởng mã BNyyMMdd-NNN; patientCodeSequence tăng dần theo ngày.
// Dùng ngày khám đầu tiên của bệnh nhân đó trong Transactions (nếu có), fallback hôm nay.
function firstVisitDateByPatient() {
  const map = new Map();
  for (const t of transactions) {
    if (!t.Patients_id || !t.Date) continue;
    const key = String(t.Patients_id);
    const current = map.get(key);
    if (!current || t.Date < current) map.set(key, t.Date);
  }
  return map;
}

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

try {
  console.log(`DATABASE_URL target: ${process.env.DATABASE_URL}`);
  const legacyIdToNewId = {};
  const firstVisitByPatient = firstVisitDateByPatient();
  let created = 0;
  let skipped = 0;

  // Dùng bảng mapping riêng (legacy_id text) để idempotent theo đúng ID gốc,
  // vì Patient không có cột lưu ID cũ và full_name/phone có thể trùng hợp lệ.
  await client.query(`CREATE TABLE IF NOT EXISTS _migrate_patient_map (legacy_id text PRIMARY KEY, patient_id uuid NOT NULL)`);

  // Bản ghi test rõ ràng khi nhập liệu thử (tên/địa chỉ toàn chữ vô nghĩa), không phải bệnh nhân thật.
  const SKIP_LEGACY_IDS = new Set(["a6b27476"]);

  for (const row of patients) {
    const legacyId = String(row.ID);
    if (SKIP_LEGACY_IDS.has(legacyId)) {
      console.log(`[skip] legacy_id="${legacyId}" (${row["Patient's Name"]}) - dữ liệu test, không import.`);
      skipped += 1;
      continue;
    }
    const existingMap = await client.query(`SELECT patient_id FROM _migrate_patient_map WHERE legacy_id = $1`, [legacyId]);
    if (existingMap.rowCount > 0) {
      console.log(`[skip] legacy_id="${legacyId}" (${row["Patient's Name"]}) đã migrate trước đó.`);
      legacyIdToNewId[legacyId] = existingMap.rows[0].patient_id;
      skipped += 1;
      continue;
    }

    const id = randomUUID();
    const fullName = row["Patient's Name"];
    const gender = mapGender(row.Gender);
    // "2023. 18kg" dạng lỗi nhập liệu (cân nặng lẫn vào ô năm sinh) - lấy 4 chữ số đầu tìm được.
    // Dữ liệu gốc chỉ có năm sinh -> quy ước birthDate = 01/01 của năm đó (không set birthYear song
    // song, vì schema cấm nhập cả hai cùng lúc - birthYear chỉ dành cho dữ liệu legacy đọc thẳng từ cột cũ).
    const birthYearMatch = row.DayOfBirth ? String(row.DayOfBirth).match(/\d{4}/) : null;
    const birthDate = birthYearMatch ? `${birthYearMatch[0]}-01-01` : null;
    const phoneRaw = row.Phone ? String(row.Phone) : null;
    const phoneNormalized = normalizePhone(phoneRaw);
    const address = row.Address || null;
    const notes = row["Medical History"] && row["Medical History"] !== "Không" ? row["Medical History"] : null;

    // Mã hồ sơ: BN<ddMMyy theo clinic date>-<NNN tăng dần trong ngày đó>, dùng ngày khám đầu tiên.
    const firstVisit = firstVisitByPatient.get(legacyId);
    const sequenceDateStr = firstVisit ?? new Date().toISOString().slice(0, 10);
    const [y, m, d] = sequenceDateStr.split("-");
    const dateCode = `${d}${m}${y.slice(2)}`;
    const sequenceDate = `${y}-${m}-${d}`;

    const seq = await client.query(
      `INSERT INTO patient_code_sequences (sequence_date, last_number) VALUES ($1, 1)
       ON CONFLICT (sequence_date) DO UPDATE SET last_number = patient_code_sequences.last_number + 1
       RETURNING last_number`,
      [sequenceDate],
    );
    const patientCode = `BN${dateCode}-${String(seq.rows[0].last_number).padStart(3, "0")}`;

    await client.query(
      `INSERT INTO patients (id, patient_code, full_name, gender, birth_date, phone_raw, phone_normalized, address, notes, active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, now(), now())`,
      [id, patientCode, fullName, gender, birthDate, phoneRaw, phoneNormalized, address, notes],
    );
    await client.query(`INSERT INTO _migrate_patient_map (legacy_id, patient_id) VALUES ($1, $2)`, [legacyId, id]);

    console.log(`[created] legacy_id="${legacyId}" -> ${patientCode} (${fullName}) id=${id}`);
    legacyIdToNewId[legacyId] = id;
    created += 1;
  }

  const outPath = path.join(DATA_DIR, "legacy-patient-ids.json");
  const fs = await import("node:fs/promises");
  await fs.writeFile(outPath, JSON.stringify(legacyIdToNewId, null, 2), "utf-8");

  console.log(`\nTạo mới: ${created}, bỏ qua (đã migrate): ${skipped}`);
  console.log(`Đã lưu map legacy patient id -> patient id tại ${outPath}`);
} finally {
  await client.end();
}
