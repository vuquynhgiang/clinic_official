import { describe, expect, it } from "vitest";
import { DEFAULT_SERVICE_PRINT, effectiveImagesPerRow, resolveServicePrint } from "../../src/shared/paraclinical-print";

describe("cấu hình in riêng của dịch vụ cận lâm sàng", () => {
  it("thiếu hoặc hỏng thì dùng mặc định, hợp lệ thì dùng đúng", () => {
    expect(resolveServicePrint(null)).toEqual(DEFAULT_SERVICE_PRINT);
    expect(resolveServicePrint({ rác: 1 })).toEqual(DEFAULT_SERVICE_PRINT);
    expect(resolveServicePrint({ layout: "TEXT_ONLY", title: "T", maxImages: null, signers: null })).toMatchObject({ layout: "TEXT_ONLY", title: "T" });
  });
  it("cấu hình cũ chưa có số ảnh mỗi hàng và khung ảnh vẫn hợp lệ, nhận giá trị mặc định", () => {
    expect(resolveServicePrint({ layout: "IMAGES_BELOW", title: "", maxImages: 4, signers: null })).toMatchObject({ layout: "IMAGES_BELOW", maxImages: 4, imagesPerRow: null, imageFit: "CONTAIN" });
  });
  it("nhận số ảnh mỗi hàng 1 đến 4 và khung ảnh; giá trị ngoài khoảng thì rơi về mặc định", () => {
    expect(resolveServicePrint({ ...DEFAULT_SERVICE_PRINT, imagesPerRow: 3, imageFit: "COVER" })).toMatchObject({ imagesPerRow: 3, imageFit: "COVER" });
    expect(resolveServicePrint({ ...DEFAULT_SERVICE_PRINT, imagesPerRow: 5 })).toEqual(DEFAULT_SERVICE_PRINT);
    expect(resolveServicePrint({ ...DEFAULT_SERVICE_PRINT, imageFit: "STRETCH" })).toEqual(DEFAULT_SERVICE_PRINT);
  });
  it("chưa cấu hình số ảnh mỗi hàng thì tự động: 1 ảnh một cột, từ 2 ảnh hai cột", () => {
    expect(effectiveImagesPerRow({ imagesPerRow: null }, 1)).toBe(1);
    expect(effectiveImagesPerRow({ imagesPerRow: null }, 5)).toBe(2);
    expect(effectiveImagesPerRow({ imagesPerRow: 4 }, 1)).toBe(4);
  });
});
