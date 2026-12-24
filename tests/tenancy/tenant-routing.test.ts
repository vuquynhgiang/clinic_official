import { randomBytes, randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signTenantHeader, verifyTenantHeader } from "@/server/tenancy/tenant-header";
import { clearTenantResolutionCache, normalizeHost, normalizeLoginUsername, resolveTenant, resolveTenantByHost } from "@/server/tenancy/tenant-resolution";
import { createTenantPrisma } from "@/server/tenancy/tenant-prisma";
import { adminUrl, appUrl, buildTenancyDatabase } from "./tenancy-database";

const SECRET = { TENANT_HEADER_SECRET: randomBytes(32).toString("base64") };

describe("header tenant đã ký", () => {
  const tenantId = randomUUID();
  it("ký rồi kiểm chứng khứ hồi; sai chữ ký, sai tenant, sai bí mật, sai định dạng đều bị từ chối", () => {
    const header = signTenantHeader(tenantId, SECRET);
    expect(verifyTenantHeader(header, SECRET)).toBe(tenantId);
    expect(verifyTenantHeader(`${randomUUID()}.${header.split(".")[1]}`, SECRET)).toBeNull(); // đổi tenant, giữ chữ ký
    expect(verifyTenantHeader(`${tenantId}.AAAA`, SECRET)).toBeNull();
    expect(verifyTenantHeader(header, { TENANT_HEADER_SECRET: randomBytes(32).toString("base64") })).toBeNull();
    expect(verifyTenantHeader(tenantId, SECRET)).toBeNull(); // client tự gửi UUID trần
    expect(verifyTenantHeader(`${header}.x`, SECRET)).toBeNull();
    expect(verifyTenantHeader("", SECRET)).toBeNull();
    expect(verifyTenantHeader(null, SECRET)).toBeNull();
  });
  it("thiếu bí mật thì lỗi to, không ký bằng khóa rỗng", () => {
    expect(() => signTenantHeader(tenantId, {})).toThrow();
  });
});

describe("chuẩn hóa host", () => {
  it("bỏ cổng, viết thường, bỏ dấu chấm cuối; từ chối ký tự lạ", () => {
    expect(normalizeHost("PhongKham-A.TH.vn:3000")).toBe("phongkham-a.th.vn");
    expect(normalizeHost("a.vn.")).toBe("a.vn");
    expect(normalizeHost("a b.vn")).toBeNull();
    expect(normalizeHost("a.vn/../x")).toBeNull();
    expect(normalizeHost("")).toBeNull();
    expect(normalizeHost(null)).toBeNull();
  });
});

describe("tra tenant theo tên miền và tên đăng nhập có @tên-miền", () => {
  const A = randomUUID();
  const B = randomUUID();
  const S = randomUUID();
  const R = randomUUID();
  const admin = new Client({ connectionString: adminUrl() });
  const tenant = createTenantPrisma(appUrl(), 5);
  const prisma = tenant.client;

  beforeAll(async () => {
    await buildTenancyDatabase();
    await admin.connect();
    await admin.query("INSERT INTO tenants (id, name, storage_prefix, updated_at) VALUES ($1::uuid,'A',$1::text,now()), ($2::uuid,'B',$2::text,now())", [A, B]);
    await admin.query("INSERT INTO tenants (id, name, status, storage_prefix, updated_at) VALUES ($1::uuid,'S','SUSPENDED',$1::text,now()), ($2::uuid,'R','ARCHIVED',$2::text,now())", [S, R]);
    await admin.query("INSERT INTO tenant_domains (host, owner_tenant_id) VALUES ('a.example.vn',$1),('www.phongkham-a.vn',$1),('b.example.vn',$2),('s.example.vn',$3),('r.example.vn',$4)", [A, B, S, R]);
  }, 180_000);
  afterAll(async () => { await tenant.close(); await admin.end(); });

  it("host của tenant hoạt động hoặc tạm ngưng -> tenant kèm trạng thái; nhiều tên miền cùng một tenant; host lạ hoặc tenant đã lưu trữ -> null", async () => {
    clearTenantResolutionCache();
    expect(await resolveTenantByHost("A.example.vn:443", prisma)).toBe(A);
    expect(await resolveTenantByHost("www.phongkham-a.vn", prisma)).toBe(A);
    expect(await resolveTenantByHost("b.example.vn", prisma)).toBe(B);
    expect(await resolveTenantByHost("khong-co.example.vn", prisma)).toBeNull();
    expect(await resolveTenant("a.example.vn", prisma)).toEqual({ tenantId: A, status: "ACTIVE" });
    expect(await resolveTenant("s.example.vn", prisma)).toEqual({ tenantId: S, status: "SUSPENDED" });
    expect(await resolveTenantByHost("r.example.vn", prisma)).toBeNull();
    expect(await resolveTenantByHost(null, prisma)).toBeNull();
  });

  it("tên miền là duy nhất toàn hệ thống và chỉ có chữ thường", async () => {
    await expect(admin.query("INSERT INTO tenant_domains (host, owner_tenant_id) VALUES ('a.example.vn',$1)", [B])).rejects.toThrow(/duplicate key/);
    await expect(admin.query("INSERT INTO tenant_domains (host, owner_tenant_id) VALUES ('Hoa.example.vn',$1)", [B])).rejects.toThrow(/lowercase/);
  });

  it("tên đăng nhập: cắt @tên-miền của chính tenant; tên miền của tenant khác hoặc không khớp thì giữ nguyên để không đăng nhập được", async () => {
    expect(await normalizeLoginUsername("bs2@a.example.vn", A, prisma)).toBe("bs2");
    expect(await normalizeLoginUsername("bs2@WWW.phongkham-a.vn", A, prisma)).toBe("bs2");
    expect(await normalizeLoginUsername("bs2", A, prisma)).toBe("bs2");
    expect(await normalizeLoginUsername("bs2@b.example.vn", A, prisma)).toBe("bs2@b.example.vn"); // tên miền tenant B gõ vào tenant A
    expect(await normalizeLoginUsername("bs2@khac.vn", A, prisma)).toBe("bs2@khac.vn");
    expect(await normalizeLoginUsername("@a.example.vn", A, prisma)).toBe("@a.example.vn");
    // dạng ngắn tên@slug: slug là nhãn đầu của tên miền thuộc chính tenant đang truy cập
    expect(await normalizeLoginUsername("bs2@a", A, prisma)).toBe("bs2");
    expect(await normalizeLoginUsername("bs2@A", A, prisma)).toBe("bs2");
    expect(await normalizeLoginUsername("bs2@b", A, prisma)).toBe("bs2@b"); // slug của tenant B gõ vào tenant A
    expect(await normalizeLoginUsername("bs2@khong-co", A, prisma)).toBe("bs2@khong-co");
  });

  it("ứng dụng chỉ đọc được tenant_domains", async () => {
    const raw = new Client({ connectionString: appUrl() });
    await raw.connect();
    await expect(raw.query("DELETE FROM tenant_domains")).rejects.toThrow(/permission denied/);
    await raw.end();
  });
});

describe("proxy ở chế độ nhiều tenant", () => {
  const T = randomUUID();
  const S = randomUUID();
  const admin = new Client({ connectionString: adminUrl() });
  const saved = { mode: process.env.TENANCY_MODE, url: process.env.DATABASE_URL, secret: process.env.TENANT_HEADER_SECRET };

  beforeAll(async () => {
    await buildTenancyDatabase();
    await admin.connect();
    await admin.query("INSERT INTO tenants (id, name, storage_prefix, updated_at) VALUES ($1::uuid,'T',$1::text,now())", [T]);
    await admin.query("INSERT INTO tenants (id, name, status, storage_prefix, updated_at) VALUES ($1::uuid,'S','SUSPENDED',$1::text,now())", [S]);
    await admin.query("INSERT INTO tenant_domains (host, owner_tenant_id) VALUES ('t.example.vn',$1),('s2.example.vn',$2)", [T, S]);
    Object.assign(process.env, { TENANCY_MODE: "shared", DATABASE_URL: appUrl(), TENANT_HEADER_SECRET: SECRET.TENANT_HEADER_SECRET });
  }, 180_000);
  afterAll(async () => {
    for (const [name, value] of [["TENANCY_MODE", saved.mode], ["DATABASE_URL", saved.url], ["TENANT_HEADER_SECRET", saved.secret]] as const) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
    await admin.end();
  });

  it("host lạ -> 404; host của tenant -> đi tiếp kèm header tenant đã ký, header client tự gửi bị thay", async () => {
    const { proxy } = await import("@/proxy");
    const { NextRequest } = await import("next/server");
    const unknown = await proxy(new NextRequest("http://khong-co.example.vn/api/health", { headers: { host: "khong-co.example.vn" } }));
    expect(unknown.status).toBe(404);

    const forged = signTenantHeader(randomUUID(), SECRET);
    const known = await proxy(new NextRequest("http://t.example.vn/api/health", { headers: { host: "t.example.vn", "x-tenant-ctx": forged } }));
    expect(known.status).toBe(200);
    const forwarded = known.headers.get("x-middleware-request-x-tenant-ctx");
    expect(verifyTenantHeader(forwarded, SECRET)).toBe(T);
    expect(forwarded).not.toBe(forged);
  });

  it("tenant tạm ngưng: vào được, đọc đi tiếp; ghi bị chặn 403 dù không hỏi được Ecosystem (ADR D48)", async () => {
    const { proxy } = await import("@/proxy");
    const { NextRequest } = await import("next/server");
    const headers = { host: "s2.example.vn", cookie: "thclinic_session=token" };
    const read = await proxy(new NextRequest("http://s2.example.vn/api/health", { headers }));
    expect(read.status).toBe(200);
    const write = await proxy(new NextRequest("http://s2.example.vn/api/clinical/visits", { method: "POST", headers }));
    expect(write.status).toBe(403);
    expect((await write.json()).error.code).toBe("SUBSCRIPTION_READ_ONLY");
  });
});
