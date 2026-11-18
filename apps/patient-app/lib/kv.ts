/** Kho khóa-giá trị cho token (không phụ thuộc React Native để test được). */
export type KeyValueStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};

export const memoryStore = (): KeyValueStore => {
  const data = new Map<string, string>();
  return { get: async (key) => data.get(key) ?? null, set: async (key, value) => { data.set(key, value); }, remove: async (key) => { data.delete(key); } };
};
