import path from "node:path";
import { LocalFileStorage } from "./local-file-storage";
import { R2FileStorage } from "./r2-file-storage";
import type { FileStorageService } from "./file-storage";

let storage: FileStorageService | undefined;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var for R2 file storage: ${name}`);
  return value;
}

export function getFileStorage(): FileStorageService {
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
