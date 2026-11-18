import { describe, expect, it } from "vitest";
import { MAX_IMAGES_PER_MEDICINE, MAX_THUMBNAIL_BYTES, pickThumbnails } from "@/server/patient-app/medicine-thumbnails";

const file = (size: number) => Buffer.alloc(size, 7);

describe("pickThumbnails", () => {
  it("mỗi thuốc nhiều ảnh theo thứ tự (mặc định đứng đầu), dạng data URI JPEG", async () => {
    const result = await pickThumbnails([{ medicineId: "a", keys: ["a1", "a2"] }, { medicineId: "b", keys: ["b1"] }], async (key) => (key === "a2" ? file(10) : file(4)));
    expect([...result.keys()]).toEqual(["a", "b"]);
    expect(result.get("a")).toEqual([`data:image/jpeg;base64,${file(4).toString("base64")}`, `data:image/jpeg;base64,${file(10).toString("base64")}`]);
    expect(result.get("b")).toHaveLength(1);
  });
  it("bỏ qua ảnh quá lớn, tệp không đọc được hoặc rỗng; ảnh hợp lệ kế tiếp của cùng thuốc vẫn được dùng", async () => {
    const result = await pickThumbnails([{ medicineId: "big", keys: ["big"] }, { medicineId: "missing", keys: ["missing"] }, { medicineId: "boom", keys: ["boom"] }, { medicineId: "empty", keys: ["empty"] }, { medicineId: "ok", keys: ["missing", "ok"] }], async (key) => {
      if (key === "big") return file(MAX_THUMBNAIL_BYTES + 1);
      if (key === "missing") return null;
      if (key === "boom") throw new Error("hỏng");
      if (key === "empty") return Buffer.alloc(0);
      return file(100);
    });
    expect([...result.keys()]).toEqual(["ok"]);
    expect(result.get("ok")).toHaveLength(1);
  });
  it("hạn mức chung: thuốc nào cũng có ảnh đầu trước, ảnh phụ chỉ thêm khi còn chỗ; mỗi thuốc tối đa 4 ảnh", async () => {
    const list = [{ medicineId: "m0", keys: ["a", "b", "c", "d", "e", "f"] }, { medicineId: "m1", keys: ["x", "y"] }];
    const full = await pickThumbnails(list, async () => file(3000), 1_000_000);
    expect(full.get("m0")).toHaveLength(MAX_IMAGES_PER_MEDICINE);
    expect(full.get("m1")).toHaveLength(2);
    // Hạn mức chỉ đủ 3 ảnh: m0 và m1 mỗi thuốc một ảnh đầu, ảnh phụ chỉ thêm một cái.
    const tight = await pickThumbnails(list, async () => file(3000), 13_000);
    expect(tight.get("m0")?.length).toBe(2);
    expect(tight.get("m1")?.length).toBe(1);
    expect([...tight.values()].flat().reduce((sum, uri) => sum + uri.length, 0)).toBeLessThanOrEqual(13_000);
  });
});
