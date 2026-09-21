export type PatientColumnKey = "patientCode" | "fullName" | "phoneRaw" | "gender" | "birth" | "status" | "actions";
export const defaultPatientColumns: PatientColumnKey[] = ["patientCode", "fullName", "phoneRaw", "gender", "birth", "status", "actions"];

export function parsePatientColumnOrder(value: string | null): PatientColumnKey[] {
  if (!value) return defaultPatientColumns;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (Array.isArray(parsed) && parsed.length === defaultPatientColumns.length && new Set(parsed).size === defaultPatientColumns.length && parsed.every((key) => defaultPatientColumns.includes(key as PatientColumnKey))) return parsed as PatientColumnKey[];
  } catch { /* corrupted preference falls back to default */ }
  return defaultPatientColumns;
}

export function reorderPatientColumns(columns: PatientColumnKey[], dragged: PatientColumnKey, target: PatientColumnKey) {
  if (dragged === target) return columns;
  const next = [...columns];
  const from = next.indexOf(dragged);
  const to = next.indexOf(target);
  if (from < 0 || to < 0) return columns;
  next.splice(from, 1);
  next.splice(to, 0, dragged);
  return next;
}
