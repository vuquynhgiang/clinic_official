/** Dữ liệu thuốc cho đơn thuốc quốc gia. */

export const PRESCRIPTION_GROUPS = ["c", "h", "n", "y"] as const;
export type PrescriptionGroup = (typeof PRESCRIPTION_GROUPS)[number];
export const PRESCRIPTION_GROUP_LABEL: Record<PrescriptionGroup, string> = {
  c: "Thuốc thường", h: "Hướng thần và tiền chất", n: "Gây nghiện", y: "Y học cổ truyền",
};

/** Gợi ý đơn vị kê đơn và đường dùng (vẫn nhập được giá trị khác). */
export const PRESCRIBING_UNIT_SUGGESTIONS = ["Viên", "Gói", "Chai", "Lọ", "Ống", "Tuýp", "Vỉ", "Hộp", "Ống tiêm", "Túi", "Miếng", "Thang"] as const;
export const ADMINISTRATION_ROUTE_SUGGESTIONS = ["Uống", "Tiêm bắp", "Tiêm tĩnh mạch", "Tiêm dưới da", "Tiêm trong da", "Bôi ngoài da", "Nhỏ mắt", "Nhỏ mũi", "Nhỏ tai", "Xịt mũi", "Hít", "Ngậm dưới lưỡi", "Đặt âm đạo", "Đặt hậu môn", "Truyền tĩnh mạch"] as const;

/** Cổng tra cứu số đăng ký của Cục Quản lý Dược, dùng để đối chiếu hoạt chất và hàm lượng với số đăng ký in trên hộp. */
export const REGISTRATION_LOOKUP_URL = "https://dichvucong.dav.gov.vn/congbothuoc/index";

/** Số đăng ký lưu hành: viết hoa, bỏ khoảng trắng. Chấp nhận dạng cũ (VD-12345-19, VN2-123-13, QLĐB-123-12, GC-123-12) và dạng 12 chữ số; tối đa 20 ký tự theo đặc tả. */
export const normalizeRegistrationNumber = (value: string): string => value.replace(/\s+/g, "").toUpperCase();
export const REGISTRATION_NUMBER_PATTERN = /^[0-9A-ZĐ][0-9A-ZĐ.\-/]{2,19}$/;
export const isValidRegistrationNumber = (value: string): boolean => REGISTRATION_NUMBER_PATTERN.test(value);

/** Mã tạm tự sinh khi chưa có số đăng ký thật: `TAM-` + 8 ký tự từ id thuốc. Chỉ để chạy thử luồng; tuyệt đối không gửi lên hệ thống quốc gia thật. */
export const TEMP_REGISTRATION_PREFIX = "TAM-";
export const isTemporaryRegistration = (value: string | null | undefined): boolean => (value ?? "").toUpperCase().startsWith(TEMP_REGISTRATION_PREFIX);
export const temporaryRegistrationFor = (medicineId: string): string => `${TEMP_REGISTRATION_PREFIX}${medicineId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

type GapInput = { medicineType: string; registrationNumber: string | null; activeIngredient: string | null; prescribingUnit: string | null };
const MEDICAL_DEVICE = "Dụng cụ y tế";

/**
 * Dữ liệu còn thiếu để kê thuốc vào đơn quốc gia: số đăng ký, hoạt chất và đơn vị kê đơn. Dụng cụ y tế không đưa vào đơn thuốc nên không tính.
 * Hàm lượng, dạng bào chế và đường dùng khuyến khích nhập nhưng không bắt buộc.
 */
export function medicineNationalGaps(medicine: GapInput): string[] {
  if (medicine.medicineType === MEDICAL_DEVICE) return [];
  const gaps: string[] = [];
  if (!medicine.registrationNumber?.trim()) gaps.push("số đăng ký");
  else if (isTemporaryRegistration(medicine.registrationNumber)) gaps.push("số đăng ký thật (đang dùng mã tạm)");
  if (!medicine.activeIngredient?.trim()) gaps.push("hoạt chất");
  if (!medicine.prescribingUnit?.trim()) gaps.push("đơn vị kê đơn");
  return gaps;
}
