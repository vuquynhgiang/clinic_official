import "dotenv/config";
import { Client } from "pg";
import { randomBytes, randomUUID, scrypt as scryptCallback } from "node:crypto";

const KEY_LENGTH = 64;
const COST = 16_384;
const BLOCK_SIZE = 8;
const PARALLELIZATION = 1;

function scrypt(password, salt, keyLength, options) {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, options, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derivedKey = await scrypt(password, salt, KEY_LENGTH, { N: COST, r: BLOCK_SIZE, p: PARALLELIZATION });
  return `scrypt$${COST}$${BLOCK_SIZE}$${PARALLELIZATION}$${salt.toString("hex")}$${derivedKey.toString("hex")}`;
}

function randomPassword() {
  return randomBytes(9).toString("base64url");
}

// Email cũ (Entryperson/Signature) -> username (phần trước @) + tên hiển thị suy từ Signature trong Transactions.
const DOCTORS = [
  { email: "vudieuhuongo@gmail.com", username: "vudieuhuongo", displayName: "BS. Vũ Diệu Hương" },
  { email: "lvtgamo76@gmail.com", username: "lvtgamo76", displayName: "BS. Lê Văn Thảo" },
  { email: "vuquynhgiangbt@gmail.com", username: "vuquynhgiangbt", displayName: "Vũ Quỳnh Giang" },
];

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

try {
  console.log(`DATABASE_URL target: ${process.env.DATABASE_URL}`);
  const created = [];
  for (const doctor of DOCTORS) {
    const existing = await client.query(`SELECT id FROM doctor_accounts WHERE username = $1`, [doctor.username]);
    if (existing.rowCount > 0) {
      console.log(`[skip] "${doctor.username}" đã tồn tại (id=${existing.rows[0].id}).`);
      created.push({ ...doctor, id: existing.rows[0].id, password: null });
      continue;
    }
    const password = randomPassword();
    const passwordHash = await hashPassword(password);
    const id = randomUUID();
    await client.query(
      `INSERT INTO doctor_accounts (id, username, display_name, password_hash, active, updated_at) VALUES ($1, $2, $3, $4, true, now())`,
      [id, doctor.username, doctor.displayName, passwordHash],
    );
    console.log(`[created] "${doctor.username}" (${doctor.displayName}) id=${id} password=${password}`);
    created.push({ ...doctor, id, password });
  }

  console.log("\n=== Tóm tắt (lưu lại mật khẩu để gửi cho bác sĩ) ===");
  for (const row of created) {
    console.log(`${row.username}\t${row.displayName}\t${row.password ?? "(đã tồn tại, không đổi mật khẩu)"}`);
  }
} finally {
  await client.end();
}
