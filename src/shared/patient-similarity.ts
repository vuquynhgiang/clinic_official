/**
 * Gợi ý hồ sơ bệnh nhân gần giống khi đang tạo mới (hàm thuần, dùng cả server lẫn test). So tên không dấu, không phân biệt hoa thường, kết hợp ngày sinh,
 * số điện thoại và giấy tờ định danh để chấm điểm; giấy tờ trùng là tín hiệu mạnh nhất.
 */
export const foldVi = (value: string): string => value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/\s+/g, " ").trim();

export type SimilarityQuery = { name: string; birthDate?: string | null; phone?: string | null; nationalId?: string | null; healthId?: string | null; insuranceNumber?: string | null };
export type SimilarityTarget = { fullName: string; birthDate: string | null; birthYear: number | null; phoneNormalized: string | null; nationalId: string | null; healthId: string | null; insuranceNumber: string | null };
export type SimilarityResult = { score: number; level: "strong" | "likely" | "weak"; reasons: string[] };

const digits = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");
const phoneKey = (value: string | null | undefined) => { const d = digits(value); return d.startsWith("84") ? d.slice(2) : d.replace(/^0/, ""); };

/** Điểm tên: 0 đến 60. Khớp đủ cụm từ cao nhất, rồi đến mọi từ gõ vào đều có trong tên (theo tiền tố), rồi tỷ lệ từ trùng. */
export function nameScore(query: string, target: string): number {
  const q = foldVi(query);
  const t = foldVi(target);
  if (!q || !t) return 0;
  if (q === t) return 60;
  const qTokens = q.split(" ");
  const tTokens = t.split(" ");
  if (t.includes(q) || q.includes(t)) return 50;
  const matched = qTokens.filter((token) => tTokens.some((other) => other.startsWith(token) || token.startsWith(other))).length;
  if (matched === qTokens.length) return 45;
  const ratio = matched / Math.max(qTokens.length, tTokens.length);
  return ratio >= 0.5 ? Math.round(30 * ratio) + 10 : 0;
}

export function scoreSimilarity(query: SimilarityQuery, target: SimilarityTarget): SimilarityResult {
  let score = 0;
  const reasons: string[] = [];
  const idMatch = (a: string | null | undefined, b: string | null | undefined, label: string) => {
    if (a && b && a.replace(/\s/g, "").toUpperCase() === b.replace(/\s/g, "").toUpperCase()) { score += 80; reasons.push(`Trùng ${label}`); }
  };
  idMatch(query.nationalId, target.nationalId, "CCCD");
  idMatch(query.healthId, target.healthId, "mã định danh y tế");
  idMatch(query.insuranceNumber, target.insuranceNumber, "số thẻ BHYT");
  const name = nameScore(query.name, target.fullName);
  if (name > 0) { score += name; if (name >= 45) reasons.push(name === 60 ? "Trùng họ tên" : "Họ tên giống"); }
  if (query.birthDate && target.birthDate && query.birthDate === target.birthDate) { score += 30; reasons.push("Trùng ngày sinh"); }
  else if (query.birthDate && target.birthYear && Number(query.birthDate.slice(0, 4)) === target.birthYear) { score += 10; }
  const qp = phoneKey(query.phone);
  if (qp.length >= 8 && qp === phoneKey(target.phoneNormalized)) { score += 40; reasons.push("Trùng số điện thoại"); }
  return { score, level: score >= 90 ? "strong" : score >= 60 ? "likely" : "weak", reasons };
}
