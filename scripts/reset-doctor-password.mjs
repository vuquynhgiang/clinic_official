import "dotenv/config";
import { Client } from "pg";
import { randomBytes, scrypt as scryptCallback } from "node:crypto";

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

const username = process.argv[2] ?? "doctor";
const newPassword = process.argv[3] ?? "doctor123456";

if (newPassword.length < 12) {
  console.error("Mật khẩu phải có ít nhất 12 ký tự.");
  process.exit(1);
}

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

try {
  const passwordHash = await hashPassword(newPassword);
  const result = await client.query(
    `INSERT INTO doctor_accounts (id, username, display_name, password_hash, active, updated_at)
     VALUES (gen_random_uuid(), $2, $2, $1, true, now())
     ON CONFLICT (username) DO UPDATE SET password_hash = $1, updated_at = now()
     RETURNING id, username, (xmax = 0) AS inserted`,
    [passwordHash, username],
  );

  const row = result.rows[0];
  console.log(row.inserted ? `Đã tạo account "${username}" (mật khẩu mới).` : `Đã reset mật khẩu cho account "${username}" thành công.`);
} finally {
  await client.end();
}
