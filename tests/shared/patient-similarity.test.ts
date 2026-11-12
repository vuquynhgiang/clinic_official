import { describe, expect, it } from "vitest";
import { foldVi, nameScore, scoreSimilarity, type SimilarityTarget } from "@/shared/patient-similarity";

const target = (over: Partial<SimilarityTarget> = {}): SimilarityTarget => ({ fullName: "Nguyễn Văn An", birthDate: "1990-08-15", birthYear: null, phoneNormalized: "0912345678", nationalId: null, healthId: null, insuranceNumber: null, ...over });

describe("so khớp tên không dấu", () => {
  it("bỏ dấu và hoa thường", () => {
    expect(foldVi("  Nguyễn  ĐĂNG Khoa ")).toBe("nguyen dang khoa");
    expect(nameScore("nguyen van an", "Nguyễn Văn An")).toBe(60);
    expect(nameScore("nguyen van", "Nguyễn Văn An")).toBe(50);
    expect(nameScore("van a", "Nguyễn Văn An")).toBeGreaterThanOrEqual(45);
    expect(nameScore("Trần Thị B", "Nguyễn Văn An")).toBe(0);
  });
});

describe("chấm điểm giống nhau", () => {
  it("giấy tờ trùng là tín hiệu mạnh nhất", () => {
    const r = scoreSimilarity({ name: "Khác Tên", nationalId: "001090012345" }, target({ nationalId: "001090012345" }));
    expect(r.score).toBeGreaterThanOrEqual(80);
    expect(r.reasons).toContain("Trùng CCCD");
  });
  it("tên giống + ngày sinh hoặc SĐT thì mạnh hơn chỉ tên", () => {
    const nameOnly = scoreSimilarity({ name: "nguyen van an" }, target());
    const withDob = scoreSimilarity({ name: "nguyen van an", birthDate: "1990-08-15" }, target());
    const withPhone = scoreSimilarity({ name: "nguyen van an", phone: "+84 912 345 678" }, target());
    expect(withDob.score).toBeGreaterThan(nameOnly.score);
    expect(withPhone.level).toBe("strong");
    expect(withPhone.reasons).toContain("Trùng số điện thoại");
    expect(nameOnly.level).toBe("likely");
  });
});
