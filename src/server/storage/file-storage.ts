export type StoredFile = {
  key: string;
  size: number;
  contentType: string;
};

export type FileUpload = {
  key: string;
  body: Buffer;
  contentType: string;
};

export interface FileStorageService {
  put(input: FileUpload): Promise<StoredFile>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  getPublicUrl?(key: string): string;
}
