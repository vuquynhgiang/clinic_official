import { mobileFetch, mobileUploadFile } from "./api";

export type VisitAttachmentRecord = {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
  createdAt: string;
  thumbnailKey?: string | null;
  url: string;
  thumbnailUrl: string;
};

export function listVisitAttachments(visitId: string) {
  return mobileFetch<{ items: VisitAttachmentRecord[] }>(`/api/clinical/visits/${visitId}/attachments`);
}

export function uploadVisitAttachment(visitId: string, file: { uri: string; name: string; type: string }) {
  return mobileUploadFile<{ item: VisitAttachmentRecord }>(`/api/clinical/visits/${visitId}/attachments`, "file", file);
}

export function deleteVisitAttachment(visitId: string, attachmentId: string) {
  return mobileFetch<{ ok: true }>(`/api/clinical/visits/${visitId}/attachments/${attachmentId}`, { method: "DELETE" });
}

export function getVisitAttachmentPath(visitId: string, attachmentId: string, thumb = false): string {
  return `/api/clinical/visits/${visitId}/attachments/${attachmentId}${thumb ? "?size=thumb" : ""}`;
}
