import { Prisma, type PrismaClient } from "@/generated/prisma/client";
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
  /** Loại thuốc đoán từ dạng bào chế (có "tiêm" thì Thuốc tiêm). */
  medicineType: "Thuốc uống" | "Thuốc tiêm";
  /** Thuốc của phòng khám đã liên kết thuốc chuẩn này hoặc cùng số đăng ký (chỉ có khi tra kèm trạng thái danh mục). */
  inCatalog?: { code: string; name: string } | null;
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
    medicineType: /tiêm|tiem|injection/i.test(`${row.dosageForm ?? ""} ${row.packaging ?? ""}`) ? "Thuốc tiêm" : "Thuốc uống",
  };
}

/** Tìm theo số đăng ký (đầu chuỗi), tên thuốc hoặc hoạt chất (chứa, không phân biệt hoa thường). Chỉ thuốc đang dùng. */
export async function searchNationalDrugs(prisma: PrismaClient, query: string, today: string, limit = 20, options: { withCatalog?: boolean } = {}): Promise<NationalDrugView[]> {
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
  const views = rows.map((row) => toNationalDrugView(row, today));
  if (!options.withCatalog || views.length === 0) return views;
  // Đối chiếu với danh mục thuốc của phòng khám hiện tại (RLS theo tenant): đã liên kết hoặc cùng số đăng ký thì là "đã có".
  const existing = await prisma.medicine.findMany({
    where: { OR: [{ nationalDrugId: { in: views.map((view) => view.id) } }, { registrationNumber: { in: views.flatMap((view) => (view.registrationNumber ? [view.registrationNumber] : [])) } }] },
    select: { code: true, name: true, nationalDrugId: true, registrationNumber: true },
  });
  return views.map((view) => {
    const hit = existing.find((item) => item.nationalDrugId === view.id || (view.registrationNumber && item.registrationNumber === view.registrationNumber));
    return { ...view, inCatalog: hit ? { code: hit.code, name: hit.name } : null };
  });
}

/**
 * Thuốc chuẩn mà phòng khám hiện tại CHƯA có (chưa liên kết và không trùng số đăng ký với thuốc nào, kể cả đã ngừng), có phân trang;
 * `search` lọc thêm theo tên, hoạt chất (chứa) hoặc số đăng ký (đầu chuỗi). Dùng cho popup "Thêm từ danh mục quốc gia".
 * `medicines` được RLS lọc theo tenant nên NOT EXISTS chỉ xét thuốc của phòng khám đang đăng nhập.
 */
export async function listAvailableNationalDrugs(prisma: PrismaClient, options: { search?: string; page: number; pageSize: number; today: string }): Promise<{ items: NationalDrugView[]; total: number; page: number; pageSize: number }> {
  const pageSize = Math.min(Math.max(Math.trunc(options.pageSize) || 20, 1), 100);
  const page = Math.max(Math.trunc(options.page) || 1, 1);
  const text = (options.search ?? "").trim();
  const like = `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
  const registrationPrefix = `${text.replace(/\s+/g, "").toUpperCase().replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
  const where = Prisma.sql`nd.is_active
    AND NOT EXISTS (SELECT 1 FROM medicines m WHERE m.national_drug_id = nd.id OR (nd.registration_number IS NOT NULL AND m.registration_number = nd.registration_number))
    ${text ? Prisma.sql`AND (nd.name ILIKE ${like} OR nd.active_ingredient ILIKE ${like} OR nd.registration_number LIKE ${registrationPrefix})` : Prisma.empty}`;
  const [{ total }] = await prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`SELECT count(*)::int AS total FROM national_drugs nd WHERE ${where}`);
  const ids = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT nd.id FROM national_drugs nd WHERE ${where} ORDER BY nd.withdrawn, nd.name, nd.id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`);
  const rows = ids.length ? await prisma.nationalDrug.findMany({ where: { id: { in: ids.map((row) => row.id) } } }) : [];
  const items = ids.map(({ id }) => toNationalDrugView(rows.find((row) => row.id === id)!, options.today));
  return { items, total, page, pageSize };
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
