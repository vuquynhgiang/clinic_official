// Upload file ảnh đính kèm lượt khám (đã migrate sẵn vào storage/files/visits/ local bởi
// scripts/migrate-old-data/07-migrate-attachments.mjs) lên Cloudflare R2, dùng đúng storage_key
// đã lưu trong database — chỉ đồng bộ file vật lý, không đổi dữ liệu DB.
import "dotenv/config";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { S3Client, PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";

const STORAGE_ROOT = path.join(process.cwd(), "storage", "files");
const VISITS_DIR = path.join(STORAGE_ROOT, "visits");

const accountId = process.env.R2_ACCOUNT_ID;
const bucket = process.env.R2_BUCKET;
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
if (!accountId || !bucket || !accessKeyId || !secretAccessKey) {
  throw new Error("Thiếu R2_ACCOUNT_ID/R2_BUCKET/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY trong .env.");
}

const client = new S3Client({
  region: "auto",
  endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId, secretAccessKey },
});

function contentTypeFor(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "application/octet-stream";
}

async function collectFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await collectFiles(full)));
    else files.push(full);
  }
  return files;
}

const files = await collectFiles(VISITS_DIR);
console.log(`Tìm thấy ${files.length} file trong storage/files/visits/.`);

let uploaded = 0;
let skipped = 0;
let failed = 0;

for (const filePath of files) {
  const key = path.relative(STORAGE_ROOT, filePath).replaceAll("\\", "/");
  try {
    const exists = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key })).then(() => true).catch(() => false);
    if (exists) {
      skipped += 1;
      continue;
    }
    const body = await readFile(filePath);
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentTypeFor(filePath) }));
    uploaded += 1;
    console.log(`[uploaded] ${key}`);
  } catch (error) {
    failed += 1;
    console.warn(`[failed] ${key}: ${error.message}`);
  }
}

console.log(`\nUpload mới: ${uploaded}, bỏ qua (đã có trên R2): ${skipped}, lỗi: ${failed}`);
