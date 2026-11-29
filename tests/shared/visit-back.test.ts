import { describe, expect, it } from "vitest";
import { patientHistoryPath, resolveVisitBack, visitLinkFrom } from "@/shared/visit-back";

describe("nút quay lại trên phiếu khám", () => {
  const id = "3f1c2b4a-1d2e-4f50-9a8b-0c1d2e3f4a5b";

  it("mở từ popup lịch sử khám của bệnh nhân thì quay lại đúng popup đó", () => {
    const link = visitLinkFrom("v1", patientHistoryPath(id));
    const from = new URL(link, "http://x").searchParams.get("from");
    expect(resolveVisitBack(from)).toEqual({ href: `/patients?history=${id}`, label: "Lịch sử khám" });
  });

  it("không chuyển hướng tùy ý: id sai dạng, tham số lạ hoặc trang ngoài danh sách thì về danh sách phiếu khám", () => {
    for (const from of ["/patients?history=abc", `/patients?history=${id}&x=1`, `//evil.com/patients?history=${id}`, "https://evil.com", "/khac"]) {
      expect(resolveVisitBack(from)).toEqual({ href: "/visits", label: "Phiếu khám" });
    }
    expect(resolveVisitBack("/patients")).toEqual({ href: "/patients", label: "Bệnh nhân" });
  });
});
