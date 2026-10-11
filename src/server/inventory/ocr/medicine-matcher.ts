export type MatchableMedicine = { id: string; name: string };
export type MedicineMatch = { medicineId: string; name: string; score: number; confidence: "high" | "review" };

/** Hậu tố đóng gói/hãng hay xuất hiện trên hóa đơn, không giúp nhận diện thuốc. */
const PACKAGING_NOISE = /\b(h|hop|hộp|vi|vỉ|chai|lọ|tuýp|tube|g[oó]i)\s*\/?\s*\d+\s*(v|viên|vi|ml|g|gói|ống)?\b/gi;

export function normalizeMedicineName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(PACKAGING_NOISE, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function trigrams(value: string): Set<string> {
  const padded = `  ${value} `;
  const set = new Set<string>();
  for (let index = 0; index < padded.length - 2; index += 1) set.add(padded.slice(index, index + 3));
  return set;
}

/** Hệ số Dice trên trigram, tương đương ý tưởng pg_trgm similarity. */
export function trigramSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const left = trigrams(a);
  const right = trigrams(b);
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared += 1;
  return (2 * shared) / (left.size + right.size);
}

function score(rawNormalized: string, medicineNormalized: string): number {
  if (!rawNormalized || !medicineNormalized) return 0;
  const similarity = trigramSimilarity(rawNormalized, medicineNormalized);
  // Hóa đơn thường chèn hoạt chất/hãng giữa tên và hàm lượng: mọi token của tên DB có mặt trong hóa đơn là tín hiệu mạnh.
  const rawTokens = new Set(rawNormalized.split(" "));
  const medicineTokens = medicineNormalized.split(" ");
  const contained = medicineTokens.every((token) => rawTokens.has(token)) ? 0.8 + similarity * 0.2 : 0;
  return Math.max(similarity, contained);
}

export const AUTO_MATCH_THRESHOLD = 0.6;
/** Từ ngưỡng này mới coi là chắc chắn; thấp hơn thì người dùng phải xác nhận. */
export const HIGH_CONFIDENCE_THRESHOLD = 0.85;

export function matchMedicine(rawName: string, medicines: MatchableMedicine[]): MedicineMatch | null {
  const normalized = normalizeMedicineName(rawName);
  let best: MedicineMatch | null = null;
  for (const medicine of medicines) {
    const value = score(normalized, normalizeMedicineName(medicine.name));
    if (value >= AUTO_MATCH_THRESHOLD && (!best || value > best.score)) best = { medicineId: medicine.id, name: medicine.name, score: value, confidence: value >= HIGH_CONFIDENCE_THRESHOLD ? "high" : "review" };
  }
  return best;
}
