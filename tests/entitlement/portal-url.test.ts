import { describe, expect, it } from "vitest";
import { ecosystemPortalLink, PORTAL_PATHS } from "@/server/entitlement/portal-url";

const env = (value?: string) => ({ ECOSYSTEM_PORTAL_URL: value } as unknown as NodeJS.ProcessEnv);

describe("ecosystemPortalLink", () => {
  it("ghép địa chỉ cổng với đường dẫn trang, bỏ dấu / thừa", () => {
    expect(ecosystemPortalLink(PORTAL_PATHS.staff, env("http://localhost:3001"))).toBe("http://localhost:3001/clinic/settings/staff");
    expect(ecosystemPortalLink("/clinic/settings/company", env(" https://admin.thclinic.vn/ "))).toBe("https://admin.thclinic.vn/clinic/settings/company");
    expect(ecosystemPortalLink("clinic/x", env("https://a.vn/portal//"))).toBe("https://a.vn/portal/clinic/x");
  });
  it("chưa đặt, rỗng, sai định dạng hoặc không phải http(s) thì không có liên kết", () => {
    for (const value of [undefined, "", "   ", "khong-phai-url", "javascript:alert(1)", "ftp://x.vn"]) expect(ecosystemPortalLink("/x", env(value)), String(value)).toBeNull();
  });
});
