import { randomInt } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { buildPrescriptionCode, splitByPrescriptionGroup } from "@/shared/national-prescription";
import { PRESCRIPTION_GROUPS, type PrescriptionGroup } from "@/shared/medicine-national";

const isGroup = (value: string): value is PrescriptionGroup => (PRESCRIPTION_GROUPS as readonly string[]).includes(value);
const randomDigits = () => String(randomInt(0, 10_000_000)).padStart(7, "0");

/**
 * Cấp mã đơn thuốc quốc gia (một mã cho mỗi nhóm kê đơn có thuốc) trong cùng transaction hoàn thành phiếu khám.
 * Chỉ chạy khi cờ quốc gia bật và đã đủ mã bảo hiểm cơ sở; nhóm đã có mã còn hiệu lực thì giữ nguyên. Gồm cả dòng "mua ngoài" vì đó vẫn là thuốc được kê.
 */
export async function issueNationalPrescriptionCodes(transaction: Prisma.TransactionClient, prescriptionId: string, lines: Array<{ medicine: { prescriptionGroup: string } }>): Promise<string[]> {
  const settings = await transaction.nationalRxSettings.findUnique({ where: { id: 1 } });
  const insuranceCode = settings?.facilityInsuranceCode?.trim() ?? "";
  if (!settings?.enabled || !settings.facilityLinkCode?.trim() || !insuranceCode) return [];

  const existing = await transaction.nationalPrescription.findMany({ where: { prescriptionId, status: "ACTIVE" }, select: { groupCode: true } });
  const have = new Set(existing.map((row) => row.groupCode));
  const issued: string[] = [];
  for (const entry of splitByPrescriptionGroup(lines, (line) => (isGroup(line.medicine.prescriptionGroup) ? line.medicine.prescriptionGroup : "c"))) {
    if (have.has(entry.group)) continue;
    // Mã đã dùng (kể cả mã VOID) không được cấp lại. Kiểm tra trước khi chèn để không làm hỏng transaction bằng vi phạm unique.
    let code = "";
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const candidate = buildPrescriptionCode(insuranceCode, randomDigits(), entry.group);
      if (!(await transaction.nationalPrescription.findUnique({ where: { code: candidate }, select: { id: true } }))) { code = candidate; break; }
    }
    if (!code) throw new Error("Không cấp được mã đơn thuốc quốc gia duy nhất.");
    await transaction.nationalPrescription.create({ data: { prescriptionId, groupCode: entry.group, code } });
    issued.push(code);
  }
  return issued;
}

/** Mở lại hoặc hủy phiếu khám: mọi mã còn hiệu lực chuyển VOID, giữ lại để truy vết. Hoàn thành lại sẽ cấp mã mới. */
export async function voidNationalPrescriptionCodes(transaction: Prisma.TransactionClient, prescriptionId: string): Promise<string[]> {
  const active = await transaction.nationalPrescription.findMany({ where: { prescriptionId, status: "ACTIVE" }, select: { id: true, code: true } });
  if (active.length === 0) return [];
  await transaction.nationalPrescription.updateMany({ where: { id: { in: active.map((row) => row.id) } }, data: { status: "VOID", voidedAt: new Date() } });
  return active.map((row) => row.code);
}
