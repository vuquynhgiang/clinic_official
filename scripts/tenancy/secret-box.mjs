import { createCipheriv, randomBytes } from "node:crypto";

/** Bản .mjs của encryptSecret trong src/server/tenancy/secret-box.ts (cùng định dạng v1:iv:tag:ciphertext); test tests/tenancy/migrate-tenant.test.ts giữ hai bản khớp nhau. */
export function encryptSecret(plain, env = process.env) {
  const key = Buffer.from(env.TENANT_CONFIG_KEY?.trim() ?? "", "base64");
  if (key.length !== 32) throw new Error("TENANT_CONFIG_KEY phải là 32 byte mã hóa base64.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(":");
}
