import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getBrandRoute, PUT as putBrandRoute } from "@/app/api/settings/brand/route";
import { DELETE as deleteLogoRoute, POST as postLogoRoute } from "@/app/api/settings/brand/logo/route";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient, disconnectPrisma } from "@/server/db/prisma";
import { getBranding, setBrandColor, setBrandLogo } from "@/server/settings/application/branding";
import { resetTestDatabase } from "../inventory/test-database";

vi.mock("@/server/auth/application/session-guard", () => ({ getCurrentDoctor: vi.fn() }));

const prisma = getPrismaClient();
let doctorId = "";
beforeEach(async () => {
  await resetTestDatabase(prisma);
  const doctor = await prisma.doctorAccount.create({ data: { username: "chu", displayName: "Chủ", passwordHash: "x", isOwner: true } });
  doctorId = doctor.id;
  vi.mocked(getCurrentDoctor).mockResolvedValue({ id: doctor.id, username: doctor.username, displayName: doctor.displayName, sessionId: "s", isOwner: true, roles: [] });
});
afterAll(async () => { await resetTestDatabase(prisma); await disconnectPrisma(); });

const memoryStorage = () => { const files = new Map<string, Buffer>(); return { files, put: async ({ key, body }: { key: string; body: Buffer }) => { files.set(key, body); } }; };

describe("nhận diện thương hiệu theo phòng khám", () => {
  it("mặc định trống; đổi màu (chuẩn hóa chữ thường), về mặc định bằng null; màu sai bị từ chối; có audit", async () => {
    expect(await getBranding(prisma)).toEqual({ color: null, logoUrl: null, name: null });
    expect((await setBrandColor(prisma, "#1677FF", doctorId)).color).toBe("#1677ff");
    await expect(setBrandColor(prisma, "đỏ", doctorId)).rejects.toThrow(/#rrggbb/);
    await expect(setBrandColor(prisma, undefined, doctorId)).rejects.toThrow(/#rrggbb/);
    expect((await setBrandColor(prisma, null, doctorId)).color).toBeNull();
    expect(await prisma.auditEvent.count({ where: { action: "BRAND_COLOR_UPDATED" } })).toBe(2);
  });

  it("logo: chỉ nhận ảnh, tối đa 2 MB; có logo thì trả đường dẫn kèm phiên bản; xóa thì về mặc định", async () => {
    const storage = memoryStorage();
    await expect(setBrandLogo(prisma, storage, new File(["x"], "a.gif", { type: "image/gif" }), doctorId)).rejects.toThrow(/PNG, JPG, WebP hoặc SVG/);
    await expect(setBrandLogo(prisma, storage, new File([new Uint8Array(2 * 1024 * 1024 + 1)], "a.png", { type: "image/png" }), doctorId)).rejects.toThrow(/2 MB/);
    const saved = await setBrandLogo(prisma, storage, new File([new Uint8Array([137, 80, 78, 71])], "logo.png", { type: "image/png" }), doctorId);
    expect(saved.logoUrl).toMatch(/^\/api\/settings\/brand\/logo\?v=\d+$/);
    expect([...storage.files.keys()]).toEqual([expect.stringMatching(/^branding\/logo-\d+\.png$/)]);
    const response = await deleteLogoRoute(new Request("http://localhost/api/settings/brand/logo", { method: "DELETE" }));
    expect((await response.json()).logoUrl).toBeNull();
  });

  it("route: đọc được khi đăng nhập; đổi màu qua PUT; tải logo sai định dạng trả 400", async () => {
    expect(await (await getBrandRoute()).json()).toEqual({ color: null, logoUrl: null, name: null });
    await prisma.tenantSettings.create({ data: { id: 1, businessName: "  Phòng khám Ánh Dương  ", stages: {} } });
    expect((await getBranding(prisma)).name).toBe("Phòng khám Ánh Dương"); // tên tự đặt ưu tiên hơn tên trên hệ thống
    const put = await putBrandRoute(new Request("http://localhost/api/settings/brand", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ color: "#7048e8" }) }));
    expect(put.status).toBe(200);
    expect((await put.json()).color).toBe("#7048e8");
    const form = new FormData(); form.append("logo", new File(["x"], "a.txt", { type: "text/plain" }));
    expect((await postLogoRoute(new Request("http://localhost/api/settings/brand/logo", { method: "POST", body: form }))).status).toBe(400);
  });
});
