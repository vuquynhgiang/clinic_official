import sharp from "sharp";

const THUMBNAIL_SIZE = 100;
const THUMBNAIL_CONTENT_TYPE = "image/jpeg";

export async function generateThumbnail(body: Buffer, contentType: string): Promise<{ body: Buffer; contentType: string } | null> {
  if (!contentType.startsWith("image/")) return null;
  const thumbnail = await sharp(body).resize(THUMBNAIL_SIZE, THUMBNAIL_SIZE, { fit: "cover" }).jpeg({ quality: 75 }).toBuffer();
  return { body: thumbnail, contentType: THUMBNAIL_CONTENT_TYPE };
}

export function thumbnailStorageKey(storageKey: string): string {
  const lastDot = storageKey.lastIndexOf(".");
  const base = lastDot === -1 ? storageKey : storageKey.slice(0, lastDot);
  return `${base}-thumb.jpg`;
}
