import { describe, expect, it } from "vitest";
import { getSearchConfig, registerSearch, type SearchConfig } from "@/app/components/page-search/search-store";

const config = (placeholder: string): SearchConfig => ({ placeholder, groups: [], state: { query: "", filters: {} }, onChange: () => {} });
const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

describe("search-store", () => {
  it("đăng ký rồi hủy thì cấu hình được xóa sau một lượt", async () => {
    const unregister = registerSearch(config("a"));
    expect(getSearchConfig()?.placeholder).toBe("a");
    unregister();
    await flush(); await flush();
    expect(getSearchConfig()).toBeNull();
  });

  it("thay cấu hình ngay sau khi hủy (trang render lại) thì không bị nháy về null", async () => {
    const first = registerSearch(config("a"));
    first();
    registerSearch(config("b"));
    await flush(); await flush();
    expect(getSearchConfig()?.placeholder).toBe("b");
  });

  it("React Strict Mode: effect chạy, hủy, rồi chạy lại với CÙNG cấu hình thì vẫn còn đăng ký", async () => {
    const same = config("strict");
    const first = registerSearch(same);
    first();
    registerSearch(same);
    await flush(); await flush();
    expect(getSearchConfig()).toBe(same);
  });
});
