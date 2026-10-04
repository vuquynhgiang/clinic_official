import "dotenv/config";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "_data");
const OLD_DATA_DIR = path.join(ROOT, "old_data");
const STORAGE_ROOT = path.join(ROOT, "storage", "files");

const transactions = JSON.parse(readFileSync(path.join(DATA_DIR, "Transactions.json"), "utf-8"));
const legacyVisitIds = JSON.parse(readFileSync(path.join(DATA_DIR, "legacy-visit-ids.json"), "utf-8"));

const FORMAT_TO_MIME = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/jpeg" }; // gif thật trong dữ liệu gốc là jpeg mislabeled, xử lý như ảnh thường.

async function detectImage(buffer) {
  const metadata = await sharp(buffer).metadata();
  const mime = FORMAT_TO_MIME[metadata.format];
  if (!mime) return null;
  return { contentType: metadata.format === "jpeg" ? "image/jpeg" : mime };
}

async function generateThumbnail(buffer, contentType) {
  if (!contentType.startsWith("image/")) return null;
  const thumbnail = await sharp(buffer).resize(100, 100, { fit: "cover" }).jpeg({ quality: 75 }).toBuffer();
  return { body: thumbnail, contentType: "image/jpeg" };
}

function thumbnailStorageKey(storageKey) {
  const lastDot = storageKey.lastIndexOf(".");
  const base = lastDot === -1 ? storageKey : storageKey.slice(0, lastDot);
  return `${base}-thumb.jpg`;
}

async function putFile(key, body) {
  const target = path.join(STORAGE_ROOT, key);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, body);
}

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

try {
  console.log(`DATABASE_URL target: ${process.env.DATABASE_URL}`);

  await client.query(`CREATE TABLE IF NOT EXISTS _migrate_attachment_map (legacy_key text PRIMARY KEY, attachment_id uuid NOT NULL)`);

  const doctorRows = await client.query(`SELECT id, username FROM doctor_accounts WHERE username = 'vudieuhuongo'`);
  const fallbackUploaderId = doctorRows.rows[0]?.id;
  if (!fallbackUploaderId) throw new Error("Không tìm thấy doctor fallback để gán uploadedBy.");

  let created = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of transactions) {
    if (!row.ID || !row.Picture) continue;
    const legacyKey = `attachment:${row.ID}`;
    const existing = await client.query(`SELECT attachment_id FROM _migrate_attachment_map WHERE legacy_key = $1`, [legacyKey]);
    if (existing.rowCount > 0) {
      skipped += 1;
      continue;
    }
    const visitIds = legacyVisitIds[String(row.ID)];
    if (!visitIds) {
      console.warn(`[warn] bỏ qua ảnh của Transactions.ID="${row.ID}": không tìm thấy visit tương ứng.`);
      continue;
    }

    const sourcePath = path.join(OLD_DATA_DIR, row.Picture);
    let buffer;
    try {
      buffer = await readFile(sourcePath);
    } catch (error) {
      console.warn(`[warn] bỏ qua ảnh "${row.Picture}": không đọc được file (${error.message}).`);
      failed += 1;
      continue;
    }

    const detected = await detectImage(buffer);
    if (!detected) {
      console.warn(`[warn] bỏ qua ảnh "${row.Picture}": không nhận diện được định dạng ảnh.`);
      failed += 1;
      continue;
    }

    const originalName = path.basename(row.Picture);
    const ext = detected.contentType === "image/jpeg" ? "jpg" : detected.contentType.split("/")[1];
    const storageKey = `visits/${visitIds.visit_id}/attachment-${Date.now()}-${randomUUID()}.${ext}`;
    await putFile(storageKey, buffer);

    const thumbnail = await generateThumbnail(buffer, detected.contentType);
    const thumbnailKey = thumbnail ? thumbnailStorageKey(storageKey) : null;
    if (thumbnail && thumbnailKey) await putFile(thumbnailKey, thumbnail.body);

    const attachmentId = randomUUID();
    await client.query(
      `INSERT INTO visit_attachments (id, visit_id, storage_key, thumbnail_key, file_name, content_type, size, uploaded_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())`,
      [attachmentId, visitIds.visit_id, storageKey, thumbnailKey, originalName.slice(0, 255), detected.contentType, buffer.length, fallbackUploaderId],
    );
    await client.query(`INSERT INTO _migrate_attachment_map (legacy_key, attachment_id) VALUES ($1, $2)`, [legacyKey, attachmentId]);

    console.log(`[created] Transactions.ID="${row.ID}" -> attachment=${attachmentId} (${originalName})`);
    created += 1;
  }

  console.log(`\nTạo mới: ${created}, bỏ qua (đã migrate): ${skipped}, lỗi/không đọc được: ${failed}`);
} finally {
  await client.end();
}
