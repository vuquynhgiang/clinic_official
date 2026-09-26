import path from "node:path";
import { LocalFileStorage } from "./local-file-storage";
import type { FileStorageService } from "./file-storage";

let storage: FileStorageService | undefined;

export function getFileStorage(): FileStorageService {
  if (storage) return storage;
  const root = process.env.FILE_STORAGE_ROOT ?? path.join(process.cwd(), "storage", "files");
  const provider = process.env.FILE_STORAGE_PROVIDER ?? "local";
  if (provider !== "local") throw new Error(`Unsupported file storage provider: ${provider}`);
  storage = new LocalFileStorage(root);
  return storage;
}

export type { FileStorageService, FileUpload, StoredFile } from "./file-storage";
