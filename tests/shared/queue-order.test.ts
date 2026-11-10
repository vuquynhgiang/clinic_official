import { describe, expect, it } from "vitest";
import { applyOrder, sortColumn } from "@/shared/queue-order";

const t = (id: string, number: number, position: number | null = null) => ({ id, number, position });

describe("queue-order", () => {
  it("chưa xếp thì theo số thứ tự", () => {
    expect(sortColumn([t("c", 3), t("a", 1), t("b", 2)]).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
  it("đã xếp lên trước theo vị trí, người mới chưa xếp xuống cuối theo số", () => {
    expect(sortColumn([t("a", 1, 2), t("b", 2, 1), t("c", 3), t("d", 4)]).map((x) => x.id)).toEqual(["b", "a", "c", "d"]);
  });
  it("applyOrder gán vị trí 1..n cho các id đưa vào, giữ nguyên phần còn lại", () => {
    const next = applyOrder([t("a", 1), t("b", 2), t("c", 3)], ["c", "a"]);
    expect(next).toEqual([t("a", 1, 2), t("b", 2, null), t("c", 3, 1)]);
  });
});
