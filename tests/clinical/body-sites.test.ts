import { describe, expect, it } from "vitest";
import { parseVisitInput, parseVisitUpdateInput, visitRequestHash, VisitDomainError } from "@/server/clinical/domain/visit-command";
import { BODY_REGIONS, bodySiteLabel, normalizeBodySites, validateBodySite } from "@/shared/body-regions";

const patientId = "11111111-1111-4111-8111-111111111111";

describe("danh mục vùng cơ thể", () => {
  it("mã vùng là duy nhất và có 9 vùng bụng", () => {
    expect(new Set(BODY_REGIONS.map((region) => region.code)).size).toBe(BODY_REGIONS.length);
    expect(BODY_REGIONS.filter((region) => region.group === "ABDOMEN")).toHaveLength(9);
  });

  it("khớp phải có bên, cột sống và bụng không có bên", () => {
    expect(validateBodySite({ regionCode: "KNEE", side: "LEFT" })).toBeNull();
    expect(validateBodySite({ regionCode: "KNEE", side: "NONE" })).toContain("trái hoặc phải");
    expect(validateBodySite({ regionCode: "LUMBAR_SPINE", side: "NONE" })).toBeNull();
    expect(validateBodySite({ regionCode: "LUMBAR_SPINE", side: "LEFT" })).toContain("không chia trái/phải");
    expect(validateBodySite({ regionCode: "ABD_EPIGASTRIC", side: "NONE" })).toBeNull();
    expect(validateBodySite({ regionCode: "FOO", side: "NONE" })).toContain("không có trong danh mục");
  });

  it("normalize bỏ trùng và sắp theo danh mục rồi theo bên", () => {
    expect(normalizeBodySites([
      { regionCode: "LUMBAR_SPINE", side: "NONE" },
      { regionCode: "KNEE", side: "RIGHT" },
      { regionCode: "KNEE", side: "LEFT" },
      { regionCode: "KNEE", side: "RIGHT" },
      { regionCode: "SHOULDER", side: "LEFT" },
    ])).toEqual([
      { regionCode: "SHOULDER", side: "LEFT" },
      { regionCode: "KNEE", side: "LEFT" },
      { regionCode: "KNEE", side: "RIGHT" },
      { regionCode: "LUMBAR_SPINE", side: "NONE" },
    ]);
  });

  it("nhãn hiển thị có bên cho khớp", () => {
    expect(bodySiteLabel({ regionCode: "KNEE", side: "RIGHT" })).toBe("Gối phải");
    expect(bodySiteLabel({ regionCode: "ABD_EPIGASTRIC", side: "NONE" })).toBe("Thượng vị");
  });
});

describe("bodySites trong input lượt khám", () => {
  it("tạo: thiếu hoặc null là mảng rỗng, hợp lệ được chuẩn hóa", () => {
    expect(parseVisitInput({ patientId }).bodySites).toEqual([]);
    expect(parseVisitInput({ patientId, bodySites: null }).bodySites).toEqual([]);
    expect(parseVisitInput({ patientId, bodySites: [{ regionCode: "KNEE", side: "RIGHT" }, { regionCode: "ABD_UMBILICAL" }] }).bodySites)
      .toEqual([{ regionCode: "KNEE", side: "RIGHT" }, { regionCode: "ABD_UMBILICAL", side: "NONE" }]);
  });

  it("sửa: vắng mặt giữ nguyên (undefined), mảng rỗng và null thay bằng rỗng", () => {
    const base = { patientId, visitDate: "2026-10-12" };
    expect(parseVisitUpdateInput(base).bodySites).toBeUndefined();
    expect(parseVisitUpdateInput({ ...base, bodySites: [] }).bodySites).toEqual([]);
    expect(parseVisitUpdateInput({ ...base, bodySites: null }).bodySites).toEqual([]);
  });

  it("từ chối vị trí sai danh mục, thiếu bên hoặc quá nhiều", () => {
    expect(() => parseVisitInput({ patientId, bodySites: [{ regionCode: "KNEE" }] })).toThrow(VisitDomainError);
    expect(() => parseVisitInput({ patientId, bodySites: [{ regionCode: "NOPE", side: "NONE" }] })).toThrow(/không có trong danh mục/);
    expect(() => parseVisitInput({ patientId, bodySites: Array.from({ length: 31 }, () => ({ regionCode: "OTHER" })) })).toThrow(/Tối đa 30/);
  });

  it("hash tạo phiếu không đổi khi không có vị trí, đổi khi có (idempotency cũ vẫn khớp)", () => {
    const without = visitRequestHash(parseVisitInput({ patientId }), "2026-10-12");
    expect(without).not.toContain("bodySites");
    const withSites = visitRequestHash(parseVisitInput({ patientId, bodySites: [{ regionCode: "KNEE", side: "LEFT" }] }), "2026-10-12");
    expect(withSites).toContain("bodySites");
    expect(withSites).not.toBe(without);
  });
});
