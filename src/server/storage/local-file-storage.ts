import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FileStorageService, FileUpload, StoredFile } from "./file-storage";

function safeKey(key: string) {
  const normalized = key.replaceAll("\\", "/").replace(/^\/+/, "");
  if (!normalized || normalized.split("/").some((part) => part === ".." || part === ".")) throw new Error("Invalid storage key.");
  return normalized;
}

export class LocalFileStorage implements FileStorageService {
  constructor(private readonly root: string) {}

  private resolve(key: string) {
    const relative = safeKey(key);
    const target = path.resolve(this.root, relative);
    const root = path.resolve(this.root);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) throw new Error("Invalid storage key.");
    return target;
  }

  async put(input: FileUpload): Promise<StoredFile> {
    const target = this.resolve(input.key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, input.body, { flag: "wx" });
    const file = await stat(target);
    return { key: safeKey(input.key), size: file.size, contentType: input.contentType };
  }

  async get(key: string) {
    try { return await readFile(this.resolve(key)); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
  }

  async delete(key: string) { await rm(this.resolve(key), { force: true }); }
  getPublicUrl(key: string) { return `/api/files/${encodeURIComponent(safeKey(key))}`; }
}
