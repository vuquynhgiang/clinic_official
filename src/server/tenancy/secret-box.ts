import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** Mã hóa bí mật theo tenant (khóa dịch vụ) trong DB: AES-256-GCM, khóa 32 byte base64 ở TENANT_CONFIG_KEY. Định dạng `v1:iv:tag:ciphertext` (base64). */
function key(env: Record<string, string | undefined> = process.env): Buffer {
  const raw = env.TENANT_CONFIG_KEY?.trim();
  const buffer = raw ? Buffer.from(raw, "base64") : Buffer.alloc(0);
  if (buffer.length !== 32) throw new Error("TENANT_CONFIG_KEY phải là 32 byte mã hóa base64.");
  return buffer;
}

export function encryptSecret(plain: string, env?: Record<string, string | undefined>): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(env), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(":");
}

export function decryptSecret(box: string, env?: Record<string, string | undefined>): string {
  const [version, iv, tag, body] = box.split(":");
  if (version !== "v1" || !iv || !tag || !body) throw new Error("Bí mật không đúng định dạng.");
  const decipher = createDecipheriv("aes-256-gcm", key(env), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64")), decipher.final()]).toString("utf8");
}
