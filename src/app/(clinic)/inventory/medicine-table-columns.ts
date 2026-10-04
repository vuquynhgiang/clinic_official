export type MedicineColumnKey = "barcode" | "name" | "type" | "unit" | "conversion" | "purchase" | "sale" | "reorder" | "status" | "actions";
export const defaultMedicineColumns: MedicineColumnKey[] = ["barcode", "name", "type", "unit", "conversion", "purchase", "sale", "reorder", "status", "actions"];
const legacyMedicineColumns: MedicineColumnKey[] = ["name", "unit", "conversion", "purchase", "sale", "reorder", "status", "actions"];

export function parseMedicineColumnOrder(value: string | null): MedicineColumnKey[] {
  if (!value) return defaultMedicineColumns;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (Array.isArray(parsed) && parsed.length === defaultMedicineColumns.length && new Set(parsed).size === defaultMedicineColumns.length && parsed.every((key) => defaultMedicineColumns.includes(key as MedicineColumnKey))) return parsed as MedicineColumnKey[];
    if (Array.isArray(parsed) && parsed.length === legacyMedicineColumns.length && new Set(parsed).size === legacyMedicineColumns.length && parsed.every((key) => legacyMedicineColumns.includes(key as MedicineColumnKey))) return ["barcode", ...parsed] as MedicineColumnKey[];
  } catch { /* corrupted preference falls back to default */ }
  return defaultMedicineColumns;
}

export function reorderMedicineColumns(columns: MedicineColumnKey[], dragged: MedicineColumnKey, target: MedicineColumnKey) {
  if (dragged === target) return columns;
  const next = [...columns]; const from = next.indexOf(dragged); const to = next.indexOf(target);
  next.splice(from, 1); next.splice(to, 0, dragged);
  return next;
}
