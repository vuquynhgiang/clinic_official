import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
  thClinicPrisma?: PrismaClient;
};

export function getPrismaClient(): PrismaClient {
  if (globalForPrisma.thClinicPrisma) {
    return globalForPrisma.thClinicPrisma;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required.");
  }

  const adapter = new PrismaPg({ connectionString });
  const client = new PrismaClient({ adapter });

  globalForPrisma.thClinicPrisma = client;

  return client;
}

export async function disconnectPrisma(): Promise<void> {
  if (globalForPrisma.thClinicPrisma) {
    await globalForPrisma.thClinicPrisma.$disconnect();
    delete globalForPrisma.thClinicPrisma;
  }
}
