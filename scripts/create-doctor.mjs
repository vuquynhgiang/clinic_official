import { randomBytes, scryptSync } from "node:crypto";
import { Client } from "pg";

const username = process.env.THCLINIC_ADMIN_USERNAME;
const password = process.env.THCLINIC_ADMIN_PASSWORD;
const displayName = process.env.THCLINIC_ADMIN_DISPLAY_NAME ?? "Bác sĩ";
if (!username || !password || password.length < 12) throw new Error("Cần THCLINIC_ADMIN_USERNAME và mật khẩu tối thiểu 12 ký tự.");

const salt = randomBytes(16);
const key = scryptSync(password, salt, 64, { N: 16_384, r: 8, p: 1 });
const passwordHash = `scrypt$16384$8$1$${salt.toString("hex")}$${key.toString("hex")}`;
const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query(`INSERT INTO doctor_accounts (id, username, display_name, password_hash, updated_at) VALUES (gen_random_uuid(), $1, $2, $3, CURRENT_TIMESTAMP) ON CONFLICT (username) DO UPDATE SET display_name = EXCLUDED.display_name, password_hash = EXCLUDED.password_hash, updated_at = CURRENT_TIMESTAMP`, [username, displayName, passwordHash]);
await client.end();
console.log(`Đã tạo/cập nhật tài khoản ${username}.`);
