import type { PatientApi } from "./patient-api";
import type { PrescriptionItem, VisitItem } from "./records";

const PAGE = 100;
const MAX_PAGES = 5;

/** Tải toàn bộ (tối đa 500) lần khám hoặc toa của một hồ sơ, mới nhất trước. */
export async function fetchAllTimeline(patient: PatientApi, profileId: string, type: "VISIT"): Promise<VisitItem[]>;
export async function fetchAllTimeline(patient: PatientApi, profileId: string, type: "PRESCRIPTION"): Promise<PrescriptionItem[]>;
export async function fetchAllTimeline(patient: PatientApi, profileId: string, type: "VISIT" | "PRESCRIPTION"): Promise<Array<VisitItem | PrescriptionItem>> {
  const all: Array<VisitItem | PrescriptionItem> = [];
  let before: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result: Awaited<ReturnType<PatientApi["timeline"]>> = await patient.timeline(profileId, { type, limit: PAGE, before });
    for (const item of result.items) if (item.type === type) all.push(item as VisitItem | PrescriptionItem);
    before = result.next;
    if (!before) break;
  }
  return all;
}
