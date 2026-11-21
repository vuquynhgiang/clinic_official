import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { createTenantPrisma, type TenantPrisma } from "@/server/tenancy/tenant-prisma";

const globalForPrisma = globalThis as unknown as {
  thClinicPrisma?: PrismaClient;
  thClinicTenantPrisma?: TenantPrisma;
};

export function getPrismaClient(): PrismaClient {
  if (globalForPrisma.thClinicTenantPrisma) {
    return globalForPrisma.thClinicTenantPrisma.client;
  }

  if (globalForPrisma.thClinicPrisma) {
    return globalForPrisma.thClinicPrisma;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required.");
  }

  // Chế độ database dùng chung nhiều tenant (RLS); mặc định tắt: mỗi tenant một database như hiện nay.
  if (process.env.TENANCY_MODE === "shared") {
    globalForPrisma.thClinicTenantPrisma ??= createTenantPrisma(connectionString);
    return globalForPrisma.thClinicTenantPrisma.client;
  }

  const adapter = new PrismaPg({ connectionString });
  const client = new PrismaClient({ adapter });

  globalForPrisma.thClinicPrisma = client;

  return client;
}

export async function disconnectPrisma(): Promise<void> {
  if (globalForPrisma.thClinicTenantPrisma) {
    await globalForPrisma.thClinicTenantPrisma.close();
    delete globalForPrisma.thClinicTenantPrisma;
  }

  if (globalForPrisma.thClinicPrisma) {
    await globalForPrisma.thClinicPrisma.$disconnect();
    delete globalForPrisma.thClinicPrisma;
  }
}
