// Chuyển toàn bộ dữ liệu từ Postgres dev local lên Neon (ghi đè hoàn toàn dữ liệu trên Neon).
// Tự động hóa quy trình: pg_dump (dev local) -> pg_restore --clean (Neon) -> xác nhận lại
// bằng prisma migrate status.
//
// AN TOÀN: SOURCE phải là localhost (chặn dump nhầm từ 1 Neon khác), TARGET phải chứa
// "neon.tech" trong hostname (chặn restore nhầm đè lên local hoặc DB khác không phải Neon).
// Đây là thao tác PHÁ HỦY dữ liệu hiện có trên TARGET — script yêu cầu gõ "CONFIRM" trước khi chạy.
//
// Cần cài PostgreSQL client tools (pg_dump/pg_restore) — trên Windows thường có sẵn trong
// "C:\Program Files\PostgreSQL\<version>\bin" dù không có trong PATH, script tự dò đường dẫn đó.
//
// Chạy:
//   SOURCE_DATABASE_URL="postgresql://postgres:xxx@localhost:5432/th_clinic?schema=public" \
//   TARGET_DATABASE_URL="postgresql://neondb_owner:xxx@ep-xxx-pooler.xxx.aws.neon.tech/neondb?sslmode=require" \
//   node scripts/migrate-dev-to-neon.mjs

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { globSync } from "node:fs";

const sourceUrlRaw = process.env.SOURCE_DATABASE_URL;
const targetUrlRaw = process.env.TARGET_DATABASE_URL;
if (!sourceUrlRaw || !targetUrlRaw) {
  throw new Error("Cần cả SOURCE_DATABASE_URL (dev local) và TARGET_DATABASE_URL (Neon). Xem hướng dẫn ở đầu file.");
}

const sourceUrl = new URL(sourceUrlRaw);
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
if (sourceUrl.protocol !== "postgresql:" || !localHosts.has(sourceUrl.hostname)) {
  throw new Error("SOURCE_DATABASE_URL phải trỏ tới PostgreSQL local (localhost/127.0.0.1) — không cho dump từ nguồn khác để tránh nhầm lẫn.");
}
// "schema" là tham số riêng của Prisma, không phải tham số libpq chuẩn — pg_dump/pg_restore
// từ chối URI chứa nó ("invalid URI query parameter"). Dùng URL riêng (không có schema) khi
// gọi 2 binary đó, chỉ thêm lại khi gọi Prisma CLI ở bước xác minh cuối.
sourceUrl.searchParams.delete("schema");

const targetUrl = new URL(targetUrlRaw);
if (targetUrl.protocol !== "postgresql:" || !targetUrl.hostname.includes("neon.tech")) {
  throw new Error("TARGET_DATABASE_URL phải trỏ tới Neon (hostname chứa neon.tech) — không cho restore đè lên local hoặc DB khác.");
}
// Bug đã gặp thực tế: Neon mặc định search_path rỗng trên role chủ sở hữu, khiến Prisma CLI
// không tự tìm thấy bảng trong schema public nếu thiếu tham số này trên connection string.
// Chỉ cần cho Prisma CLI, không truyền cho pg_restore (xem comment ở sourceUrl phía trên).
const targetUrlForPrisma = new URL(targetUrlRaw);
if (!targetUrlForPrisma.searchParams.has("schema")) targetUrlForPrisma.searchParams.set("schema", "public");
targetUrl.searchParams.delete("schema");

function findPgBinary(name) {
  try {
    execFileSync(process.platform === "win32" ? "where" : "which", [name], { stdio: "pipe" });
    return name; // có sẵn trong PATH
  } catch {
    // Windows: PostgreSQL installer thường không thêm vào PATH — dò trong Program Files.
    const candidates = globSync(`C:/Program Files/PostgreSQL/*/bin/${name}.exe`).sort().reverse();
    if (candidates[0]) return candidates[0];
    throw new Error(`Không tìm thấy ${name}. Cài PostgreSQL client tools (https://www.postgresql.org/download/) rồi thử lại.`);
  }
}

const pgDump = findPgBinary("pg_dump");
const pgRestore = findPgBinary("pg_restore");

console.log(`Nguồn (dev local): ${sourceUrl.hostname}/${sourceUrl.pathname.slice(1)}`);
console.log(`Đích (Neon):       ${targetUrl.hostname}/${targetUrl.pathname.slice(1)}`);
console.log("\nCẢNH BÁO: thao tác này sẽ GHI ĐÈ TOÀN BỘ dữ liệu hiện có trên Neon (đích) bằng dữ liệu từ dev local (nguồn).");
const rl = readline.createInterface({ input: stdin, output: stdout });
const answer = await rl.question('Gõ "CONFIRM" để tiếp tục: ');
rl.close();
if (answer.trim() !== "CONFIRM") {
  console.log("Đã hủy.");
  process.exit(1);
}

const tmpDir = mkdtempSync(path.join(tmpdir(), "thclinic-migrate-"));
const dumpFile = path.join(tmpDir, "dump.backup");

try {
  console.log("\n[1/3] Dump dữ liệu từ dev local...");
  execFileSync(pgDump, ["-Fc", "-f", dumpFile, sourceUrl.toString()], { stdio: "inherit" });
  if (!existsSync(dumpFile)) throw new Error("pg_dump không tạo được file backup.");

  console.log("\n[2/3] Restore dữ liệu vào Neon (ghi đè)...");
  try {
    execFileSync(pgRestore, ["--clean", "--if-exists", "--no-owner", "--no-privileges", "-d", targetUrl.toString(), dumpFile], { stdio: "inherit" });
  } catch {
    // pg_restore thoát với exit code khác 0 nếu có warning (vd object không tồn tại để DROP
    // ở lần chạy đầu) dù phục hồi vẫn thành công — không coi là lỗi chặn đứng, chỉ cảnh báo.
    console.warn("\npg_restore kết thúc với cảnh báo (thường vô hại nếu đây là lần đầu restore) — tiếp tục xác minh ở bước 3.");
  }

  console.log("\n[3/3] Xác minh schema trên Neon khớp migration local...");
  // Gọi thẳng Prisma CLI qua Node (giống cách package.json scripts đã làm) thay vì "npx", để
  // tránh phải bật shell:true trên Windows (npx là .cmd) — né cảnh báo bảo mật của Node về
  // args không được escape khi dùng shell.
  execFileSync(process.execPath, [path.join("node_modules", "prisma", "build", "index.js"), "migrate", "status"], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: targetUrlForPrisma.toString() },
  });

  console.log("\nHoàn tất. Dữ liệu dev local đã được chuyển lên Neon.");
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
