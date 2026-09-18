const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("Test bị chặn: DATABASE_URL chưa được cấu hình.");
}

const databaseUrl = new URL(connectionString);
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const databaseName = decodeURIComponent(databaseUrl.pathname.slice(1));

if (
  databaseUrl.protocol !== "postgresql:" ||
  !localHosts.has(databaseUrl.hostname) ||
  databaseName !== "thclinic_test"
) {
  throw new Error(
    "Test bị chặn: DATABASE_URL phải trỏ tới PostgreSQL local có tên thclinic_test.",
  );
}

console.log("Đã xác nhận database test local thclinic_test.");
