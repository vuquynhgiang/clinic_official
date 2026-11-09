import { describe, expect, it } from "vitest";
import { parseStatusParam } from "@/shared/query-list";

describe("parseStatusParam", () => {
  const allowed = ["DRAFT", "CONFIRMED", "CLOSED"] as const;
  it("thiếu hoặc rỗng → không lọc", () => {
    expect(parseStatusParam(null, allowed)).toEqual([]);
    expect(parseStatusParam("", allowed)).toEqual([]);
  });
  it("đọc danh sách trạng thái hợp lệ", () => {
    expect(parseStatusParam("DRAFT,CLOSED", allowed)).toEqual(["DRAFT", "CLOSED"]);
  });
  it("giá trị lạ → null", () => {
    expect(parseStatusParam("DRAFT,HACK", allowed)).toBeNull();
  });
});
