import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getEntitlementClient } from "@/server/entitlement/entitlement-client";
import { getFileStorage } from "@/server/storage";
import { clearTenantConfigCache, loadTenantConfig, TenantNotFoundError, tenantEnv, withTenant } from "@/server/tenancy/tenant-config";
import { runWithTenant } from "@/server/tenancy/tenant-context";
import { decryptSecret, encryptSecret } from "@/server/tenancy/secret-box";
import { createTenantPrisma } from "@/server/tenancy/tenant-prisma";
import { adminUrl, appUrl, buildTenancyDatabase } from "./tenancy-database";

const KEY = randomBytes(32).toString("base64");
process.env.TENANT_CONFIG_KEY = KEY;

describe("bí mật theo tenant", () => {
  it("mã hóa khứ hồi, mỗi lần mã khác nhau, sai khóa hoặc bị sửa thì lỗi", () => {
    const box = encryptSecret("service-key-A");
    expect(box).not.toContain("service-key-A");
    expect(encryptSecret("service-key-A")).not.toBe(box);
    expect(decryptSecret(box)).toBe("service-key-A");
    const parts = box.split(":");
    const body = Buffer.from(parts[3], "base64");
    body[0] ^= 0xff;
    expect(() => decryptSecret([parts[0], parts[1], parts[2], body.toString("base64")].join(":"))).toThrow();
    expect(() => decryptSecret(box, { TENANT_CONFIG_KEY: randomBytes(32).toString("base64") })).toThrow();
    expect(() => encryptSecret("x", { TENANT_CONFIG_KEY: "ngan" })).toThrow();
  });
});

describe("cấu hình theo tenant ở database dùng chung", () => {
  const A = randomUUID();
  const B = randomUUID();
  const C = randomUUID();
  const D = randomUUID();
  const admin = new Client({ connectionString: adminUrl() });
  const tenant = createTenantPrisma(appUrl(), 5);
  const prisma = tenant.client;
  const originalEnv = { key: process.env.ECOSYSTEM_SERVICE_KEY, url: process.env.ECOSYSTEM_URL, assistant: process.env.ASSISTANT_ENABLED, storage: process.env.FILE_STORAGE_ROOT };

  beforeAll(async () => {
    await buildTenancyDatabase();
    await admin.connect();
    await admin.query("INSERT INTO tenants (id, name, ecosystem_service_key_enc, patient_api_url, assistant_enabled, storage_prefix, updated_at) VALUES ($1::uuid,'A',$2,'http://patient-a',true,$1::text,now()), ($3::uuid,'B',NULL,NULL,NULL,$3::text,now())", [A, encryptSecret("key-A"), B]);
    await admin.query("INSERT INTO tenants (id, name, status, storage_prefix, updated_at) VALUES ($1::uuid,'C','SUSPENDED',$1::text,now()), ($2::uuid,'D','ARCHIVED',$2::text,now())", [C, D]);
    process.env.ECOSYSTEM_SERVICE_KEY = "khoa-chung-trong-env"; // phải KHÔNG bị dùng khi đã có cấu hình tenant
    process.env.ECOSYSTEM_URL = "http://ecosystem.test";
    process.env.ASSISTANT_ENABLED = "false";
    process.env.FILE_STORAGE_ROOT = mkdtempSync(path.join(tmpdir(), "thc-storage-"));
  }, 180_000);
  afterAll(async () => {
    Object.assign(process.env, { ECOSYSTEM_SERVICE_KEY: originalEnv.key, ECOSYSTEM_URL: originalEnv.url, ASSISTANT_ENABLED: originalEnv.assistant, FILE_STORAGE_ROOT: originalEnv.storage });
    for (const [name, value] of Object.entries(originalEnv)) void name, void value;
    clearTenantConfigCache();
    await tenant.close();
    await admin.end();
  });

  it("nạp cấu hình đã giải mã; tenant tạm ngưng vẫn nạp (chỉ xem, ADR D48); tenant không tồn tại hoặc đã lưu trữ thì lỗi", async () => {
    clearTenantConfigCache();
    expect(await loadTenantConfig(A, prisma)).toMatchObject({ ecosystemServiceKey: "key-A", patientApiUrl: "http://patient-a", assistantEnabled: true, storagePrefix: A });
    expect(await loadTenantConfig(C, prisma)).toMatchObject({ storagePrefix: C });
    await expect(loadTenantConfig(D, prisma)).rejects.toBeInstanceOf(TenantNotFoundError);
    await expect(loadTenantConfig(randomUUID(), prisma)).rejects.toBeInstanceOf(TenantNotFoundError);
  });

  it("ứng dụng chỉ đọc được bảng tenants, không sửa được", async () => {
    const raw = new Client({ connectionString: appUrl() });
    await raw.connect();
    await expect(raw.query("UPDATE tenants SET name = 'x'")).rejects.toThrow(/permission denied/);
    await raw.end();
  });

  it("tenantEnv: khóa dịch vụ chỉ từ cấu hình tenant, không rơi về khóa chung; tenant chưa có khóa thì tắt Ecosystem", async () => {
    await withTenant(A, async () => {
      expect(tenantEnv().ECOSYSTEM_SERVICE_KEY).toBe("key-A");
      expect(tenantEnv().PATIENT_API_URL).toBe("http://patient-a");
      expect(tenantEnv().ASSISTANT_ENABLED).toBe("true");
    }, prisma);
    await withTenant(B, async () => {
      expect(tenantEnv().ECOSYSTEM_SERVICE_KEY).toBeUndefined();
      expect(tenantEnv().ASSISTANT_ENABLED).toBe("false"); // tenant không đặt thì theo mặc định môi trường
      expect(getEntitlementClient()).toBeNull();
    }, prisma);
    expect(tenantEnv().ECOSYSTEM_SERVICE_KEY).toBe("khoa-chung-trong-env"); // ngoài ngữ cảnh tenant (database riêng) vẫn đọc env như cũ
  });

  it("client entitlement tách theo tenant", async () => {
    const a = await withTenant(A, async () => getEntitlementClient(), prisma);
    const a2 = await withTenant(A, async () => getEntitlementClient(), prisma);
    expect(a).not.toBeNull();
    expect(a2).toBe(a);
    expect(getEntitlementClient()).not.toBe(a);
  });

  it("kho tệp: đường vật lý có tiền tố tenant, khóa logic không đổi, tenant khác không đọc/xóa được", async () => {
    const body = Buffer.from("anh-A");
    const stored = await withTenant(A, () => getFileStorage().put({ key: "visits/x.png", body, contentType: "image/png" }), prisma);
    expect(stored.key).toBe("visits/x.png");
    expect((await withTenant(A, () => getFileStorage().get("visits/x.png"), prisma))?.toString()).toBe("anh-A");
    expect(await withTenant(B, () => getFileStorage().get("visits/x.png"), prisma)).toBeNull();
    await withTenant(B, () => getFileStorage().delete("visits/x.png"), prisma);
    expect((await withTenant(A, () => getFileStorage().get("visits/x.png"), prisma))?.toString()).toBe("anh-A");
    expect(await getFileStorage().get("visits/x.png")).toBeNull(); // database riêng/ngoài ngữ cảnh không thấy tệp có tiền tố
    expect(runWithTenant(A, () => getFileStorage().getPublicUrl?.("visits/x.png"))).toBe("/api/files/visits%2Fx.png");
  });
});
