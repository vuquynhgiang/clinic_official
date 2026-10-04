import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import type { FileStorageService, FileUpload, StoredFile } from "./file-storage";

function safeKey(key: string) {
  const normalized = key.replaceAll("\\", "/").replace(/^\/+/, "");
  if (!normalized || normalized.split("/").some((part) => part === ".." || part === ".")) throw new Error("Invalid storage key.");
  return normalized;
}

export type R2Config = {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl?: string;
};

export class R2FileStorage implements FileStorageService {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicBaseUrl?: string;

  constructor(config: R2Config) {
    this.bucket = config.bucket;
    this.publicBaseUrl = config.publicBaseUrl;
    this.client = new S3Client({
      region: "auto",
      endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }

  async put(input: FileUpload): Promise<StoredFile> {
    const key = safeKey(input.key);
    // Giữ nguyên bán chất "immutable write" của LocalFileStorage (flag "wx" — lỗi nếu đã tồn
    // tại): mọi nơi gọi put() trong codebase luôn tự sinh key duy nhất (Date.now() + UUID),
    // nên trùng key nghĩa là có bug ở tầng gọi, không phải race condition hợp lệ cần ghi đè.
    const existing = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key })).then(() => true).catch(() => false);
    if (existing) throw new Error(`Storage key already exists: ${key}`);
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: input.body, ContentType: input.contentType }));
    return { key, size: input.body.byteLength, contentType: input.contentType };
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: safeKey(key) }));
      if (!result.Body) return null;
      const chunks: Uint8Array[] = [];
      for await (const chunk of result.Body as AsyncIterable<Uint8Array>) chunks.push(chunk);
      return Buffer.concat(chunks);
    } catch (error) {
      if ((error as { name?: string }).name === "NoSuchKey") return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: safeKey(key) }));
  }

  getPublicUrl(key: string): string {
    const safe = safeKey(key);
    if (this.publicBaseUrl) return `${this.publicBaseUrl.replace(/\/+$/, "")}/${safe}`;
    return `/api/files/${encodeURIComponent(safe)}`;
  }
}
