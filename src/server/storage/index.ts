import path from "node:path";
import { LocalFileStorage } from "./local-file-storage";
import { R2FileStorage } from "./r2-file-storage";
import type { FileStorageService, FileUpload, StoredFile } from "./file-storage";
import { currentTenantConfig } from "@/server/tenancy/tenant-context";

let storage: FileStorageService | undefined;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var for R2 file storage: ${name}`);
  return value;
}

/**
 * Kho tệp của một tenant ở database dùng chung: khóa logic lưu trong DB không đổi, nhưng đường dẫn vật lý có tiền tố tenant
 * (`<tiền tố>/<khóa>`), nên tenant này không đọc/ghi/xóa được tệp của tenant kia và việc chuyển dữ liệu không phải đổi khóa trong DB.
 */
class PrefixedFileStorage implements FileStorageService {
  constructor(private readonly inner: FileStorageService, private readonly prefix: string) {}
  private full(key: string) { return `${this.prefix}/${key}`; }
  async put(input: FileUpload): Promise<StoredFile> { const stored = await this.inner.put({ ...input, key: this.full(input.key) }); return { ...stored, key: input.key }; }
  get(key: string) { return this.inner.get(this.full(key)); }
  delete(key: string) { return this.inner.delete(this.full(key)); }
  // Local: URL trỏ vào /api/files/<khóa logic> (route đó tự thêm tiền tố khi đọc); R2: URL công khai trỏ thẳng vào đường dẫn vật lý.
  getPublicUrl(key: string) { return this.inner.getPublicUrl ? this.inner.getPublicUrl(this.inner instanceof LocalFileStorage ? key : this.full(key)) : ""; }
}

export function getFileStorage(): FileStorageService {
  const base = getBaseStorage();
  const prefix = currentTenantConfig()?.storagePrefix;
  return prefix ? new PrefixedFileStorage(base, prefix) : base;
}

function getBaseStorage(): FileStorageService {
  if (storage) return storage;
  const provider = process.env.FILE_STORAGE_PROVIDER ?? "local";
  if (provider === "local") {
    const root = process.env.FILE_STORAGE_ROOT ?? path.join(process.cwd(), "storage", "files");
    storage = new LocalFileStorage(root);
    return storage;
  }
  if (provider === "r2") {
    storage = new R2FileStorage({
      accountId: requireEnv("R2_ACCOUNT_ID"),
      bucket: requireEnv("R2_BUCKET"),
      accessKeyId: requireEnv("R2_ACCESS_KEY_ID"),
      secretAccessKey: requireEnv("R2_SECRET_ACCESS_KEY"),
      publicBaseUrl: process.env.R2_PUBLIC_BASE_URL,
    });
    return storage;
  }
  throw new Error(`Unsupported file storage provider: ${provider}`);
}

export type { FileStorageService, FileUpload, StoredFile } from "./file-storage";
