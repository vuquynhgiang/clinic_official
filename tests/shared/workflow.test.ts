import { describe, expect, it } from "vitest";
import { presetWorkflow, stageViolations, type Stages } from "@/shared/workflow";

describe("quy trình theo chặng", () => {
  it("ba mẫu của phòng khám: Express (mặc định hiện tại), Gọn, Đầy đủ theo gói", () => {
    expect(presetWorkflow("CLINIC", "EXPRESS", false)).toEqual({ express: true, stages: { RECEPTION: false, DOCTOR: true, PARACLINICAL: false, CASHIER: true, DISPENSING: true, SALES: false } });
    expect(presetWorkflow("CLINIC", "LEAN", true).stages).toMatchObject({ RECEPTION: true, DOCTOR: true, CASHIER: true, DISPENSING: false, PARACLINICAL: false });
    expect(presetWorkflow("CLINIC", "FULL", false).stages.PARACLINICAL).toBe(false);
    expect(presetWorkflow("CLINIC", "FULL", true).stages.PARACLINICAL).toBe(true);
    expect(presetWorkflow("CLINIC", "FULL", true).express).toBe(false);
  });

  it("phòng khám bắt buộc Khám và cấm Bán hàng; nhà thuốc ngược lại", () => {
    const base: Stages = { RECEPTION: false, DOCTOR: true, PARACLINICAL: false, CASHIER: false, DISPENSING: false, SALES: false };
    expect(stageViolations("CLINIC", base)).toEqual([]);
    expect(stageViolations("CLINIC", { ...base, DOCTOR: false })).toEqual([{ code: "ERR_STAGE_REQUIRED", stage: "DOCTOR" }]);
    expect(stageViolations("CLINIC", { ...base, SALES: true })).toEqual([{ code: "ERR_STAGE_NOT_ALLOWED", stage: "SALES" }]);
    expect(stageViolations("PHARMACY", { ...base, DOCTOR: true, SALES: true }).map((item) => item.stage)).toEqual(["DOCTOR"]);
  });
});
