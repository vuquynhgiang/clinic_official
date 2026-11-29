/**
 * Đơn vị nhập trên dòng phiếu nhập kho. Sổ kho và dòng phiếu LUÔN lưu theo đơn vị nhỏ nhất (đơn vị kê đơn, mặc định Cái):
 * `quantity` và `purchasePrice` (giá một đơn vị nhỏ nhất, số nguyên). Người dùng có thể gõ theo đơn vị cơ sở (vd Hộp, như hóa đơn
 * nhà cung cấp): 2 Hộp × quy đổi 100 = 200 viên; giá Hộp 50.000 / 100 = 500 đ/viên. Giá chia không tròn thì làm tròn và báo lệch.
 */
export type EntryUnit = "base" | "small";
export type Entry = { entryUnit: EntryUnit; entryQuantity: number; entryPrice: number };
export type Stored = { quantity: number; purchasePrice: number; rounded: boolean; storedTotal: number; enteredTotal: number };

const factor = (conversion: number | undefined) => (conversion && conversion > 1 ? Math.trunc(conversion) : 1);

/** Quy về đơn vị nhỏ nhất để lưu. */
export function toStored(entry: Entry, conversion: number | undefined): Stored {
  const k = entry.entryUnit === "base" ? factor(conversion) : 1;
  const quantity = Math.max(0, Math.trunc(entry.entryQuantity || 0)) * k;
  const exact = (entry.entryPrice || 0) / k;
  const purchasePrice = Math.max(0, Math.round(exact));
  return { quantity, purchasePrice, rounded: purchasePrice !== exact, storedTotal: quantity * purchasePrice, enteredTotal: Math.trunc(entry.entryQuantity || 0) * (entry.entryPrice || 0) };
}

/** Đổi đơn vị nhập mà giữ nguyên số lượng thực (đổi sang đơn vị cơ sở mà không chia hết thì làm tròn lên số hộp gần nhất). */
export function switchEntryUnit(entry: Entry, conversion: number | undefined, to: EntryUnit): Entry {
  if (entry.entryUnit === to) return entry;
  const k = factor(conversion);
  const stored = toStored(entry, conversion);
  if (to === "small") return { entryUnit: "small", entryQuantity: stored.quantity, entryPrice: stored.purchasePrice };
  return { entryUnit: "base", entryQuantity: Math.max(1, Math.round(stored.quantity / k)), entryPrice: stored.purchasePrice * k };
}

type UnitInfo = { conversionUnit?: number; purchasePrice?: number; unitBase?: string; prescribingUnit?: string | null };

/** Đơn vị nhỏ nhất hiển thị của thuốc: đơn vị kê đơn, chưa khai thì "Cái". */
export const smallUnitOf = (medicine: UnitInfo | undefined) => medicine?.prescribingUnit?.trim() || "Cái";

/** Có cho chọn đơn vị cơ sở không: quy đổi > 1, hoặc đơn vị cơ sở khác đơn vị nhỏ nhất (vd Hộp 1 Chai: 1 Hộp = 1 Chai). */
export const hasBaseUnitChoice = (medicine: UnitInfo | undefined) => Boolean(medicine?.unitBase) && (factor(medicine?.conversionUnit) > 1 || medicine?.unitBase !== smallUnitOf(medicine));

/** Dòng mới: thuốc có đơn vị cơ sở riêng thì mặc định nhập theo đơn vị cơ sở (như hóa đơn), giá lấy từ giá mua của danh mục (theo đơn vị cơ sở). */
export function defaultEntry(medicine: UnitInfo | undefined): Entry {
  return { entryUnit: hasBaseUnitChoice(medicine) ? "base" : "small", entryQuantity: 1, entryPrice: Math.max(0, medicine?.purchasePrice ?? 0) };
}
