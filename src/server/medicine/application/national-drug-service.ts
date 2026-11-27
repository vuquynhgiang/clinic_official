import type { PrismaClient } from "@/generated/prisma/client";
import { suggestConversion, type ConversionSuggestion } from "@/shared/packaging";

/**
 * Tra cứu danh mục thuốc dùng chung (bản sao chỉ đọc `national_drugs`, đồng bộ từ Ecosystem). Dùng để điền sẵn khi thêm thuốc và
 * hiển thị thông tin tham khảo (công ty, quy cách...) qua liên kết `medicines.national_drug_id`, không chép vào thuốc của phòng khám.
 */
export type NationalDrugView = {
  id: string;
  registrationNumber: string | null;
  name: string;
  activeIngredient: string | null;
  strength: string | null;
  dosageForm: string | null;
  packaging: string | null;
  registrantCompany: string | null;
  registrantCountry: string | null;
  manufacturerCompany: string | null;
  manufacturerCountry: string | null;
  decisionNumber: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  withdrawn: boolean;
  /** Số đăng ký đã hết hạn tính đến hôm nay (ngày lịch, so chuỗi YYYY-MM-DD). */
  expired: boolean;
  suggestion: ConversionSuggestion | null;
};

type Row = Awaited<ReturnType<PrismaClient["nationalDrug"]["findFirstOrThrow"]>>;
const dateOnly = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);

export function toNationalDrugView(row: Row, today: string): NationalDrugView {
  const expiresOn = dateOnly(row.expiresOn);
  return {
    id: row.id, registrationNumber: row.registrationNumber, name: row.name, activeIngredient: row.activeIngredient, strength: row.strength,
    dosageForm: row.dosageForm, packaging: row.packaging, registrantCompany: row.registrantCompany, registrantCountry: row.registrantCountry,
    manufacturerCompany: row.manufacturerCompany, manufacturerCountry: row.manufacturerCountry, decisionNumber: row.decisionNumber,
    issuedOn: dateOnly(row.issuedOn), expiresOn, withdrawn: row.withdrawn, expired: !!expiresOn && expiresOn < today,
    suggestion: suggestConversion(row.packaging),
  };
}

/** Tìm theo số đăng ký (đầu chuỗi), tên thuốc hoặc hoạt chất (chứa, không phân biệt hoa thường). Chỉ thuốc đang dùng. */
export async function searchNationalDrugs(prisma: PrismaClient, query: string, today: string, limit = 20): Promise<NationalDrugView[]> {
  const text = query.trim();
  if (text.length < 2) return [];
  const rows = await prisma.nationalDrug.findMany({
    where: {
      isActive: true,
      OR: [
        { registrationNumber: { startsWith: text.replace(/\s+/g, "").toUpperCase() } },
        { name: { contains: text, mode: "insensitive" } },
        { activeIngredient: { contains: text, mode: "insensitive" } },
      ],
    },
    orderBy: [{ withdrawn: "asc" }, { name: "asc" }],
    take: Math.min(Math.max(limit, 1), 50),
  });
  return rows.map((row) => toNationalDrugView(row, today));
}

export async function getNationalDrug(prisma: PrismaClient, id: string, today: string): Promise<NationalDrugView | null> {
  const row = await prisma.nationalDrug.findUnique({ where: { id } });
  return row ? toNationalDrugView(row, today) : null;
}

/** Thuốc chuẩn có đúng số đăng ký này (để tự liên kết khi nhập danh mục bằng file). */
export async function findNationalDrugByRegistration(prisma: PrismaClient, registrationNumber: string | null | undefined): Promise<{ id: string } | null> {
  if (!registrationNumber) return null;
  return prisma.nationalDrug.findFirst({ where: { registrationNumber: registrationNumber.replace(/\s+/g, "").toUpperCase(), isActive: true }, select: { id: true } });
}
