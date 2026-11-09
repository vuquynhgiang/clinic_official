import { z } from "zod";

/** Tham số danh sách trên URL dạng "a,b,c" → mảng đã kiểm tra theo `schema`; rỗng/thiếu → []. Giá trị lạ làm lỗi validate. */
export function csvList<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((value) => {
    if (value === undefined || value === null || value === "") return [];
    if (Array.isArray(value)) return value;
    return String(value).split(",").map((item) => item.trim()).filter(Boolean);
  }, z.array(schema).max(10));
}

/** Đọc tham số `status=a,b` thành mảng trạng thái hợp lệ; giá trị lạ → null (route trả 400). */
export function parseStatusParam<T extends string>(value: string | null, allowed: readonly [T, ...T[]]): T[] | null {
  const result = csvList(z.enum(allowed)).safeParse(value ?? "");
  return result.success ? (result.data as T[]) : null;
}
