import { buildTenancyDatabase } from "./tenancy-database";

/** Dựng database nhiều tenant một lần cho cả lượt chạy bộ test cũ ở chế độ `shared`. */
export default async function setup(): Promise<void> {
  await buildTenancyDatabase();
}
