import { Client } from "pg";
import type { PrismaClient } from "@/generated/prisma/client";
import { requireTenantId } from "@/server/tenancy/tenant-context";

/** Chế độ nhiều tenant: chỉ xóa sổ cái của tenant đang chạy (kết nối quản trị, tắt trigger append-only trong phiên); ứng dụng không có quyền TRUNCATE. */
async function deleteTenantLedger(): Promise<void> {
  const admin = new Client({ connectionString: process.env.TENANCY_ADMIN_URL });
  await admin.connect();
  try {
    await admin.query("SET session_replication_role = replica");
    await admin.query("DELETE FROM inventory_ledger WHERE tenant_id = $1", [requireTenantId()]);
  } finally {
    await admin.end();
  }
}

/**
 * Tỉnh mẫu cho test. Tỉnh/xã là danh mục dùng chung: ở database dùng chung chỉ quản trị nền tảng được ghi (vai trò ứng dụng
 * chỉ đọc), nên test nạp bằng kết nối quản trị như ngoài thực tế; database riêng dùng Prisma như trước.
 */
export async function createTestProvince(prisma: PrismaClient, code: string, name: string): Promise<{ id: string }> {
  if (process.env.TENANCY_TEST !== "shared") return prisma.province.create({ data: { code, name }, select: { id: true } });
  const admin = new Client({ connectionString: process.env.TENANCY_ADMIN_URL });
  await admin.connect();
  try {
    return (await admin.query("INSERT INTO provinces (id, code, name, updated_at) VALUES (gen_random_uuid(), $1, $2, now()) ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, updated_at = now() RETURNING id", [code, name])).rows[0];
  } finally {
    await admin.end();
  }
}

export async function deleteTestProvinces(prisma: PrismaClient, codePrefix: string): Promise<void> {
  if (process.env.TENANCY_TEST !== "shared") { await prisma.province.deleteMany({ where: { code: { startsWith: codePrefix } } }); return; }
  const admin = new Client({ connectionString: process.env.TENANCY_ADMIN_URL });
  await admin.connect();
  try {
    await admin.query("DELETE FROM provinces p WHERE p.code LIKE $1 AND NOT EXISTS (SELECT 1 FROM patients x WHERE x.province_id = p.id)", [`${codePrefix}%`]);
  } finally {
    await admin.end();
  }
}

export function assertSafeTestDatabase(): void {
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
    databaseName !== (process.env.TENANCY_TEST === "shared" ? "thclinic_tenancy_test" : "thclinic_test")
  ) {
    throw new Error(
      "Test bị chặn: DATABASE_URL phải trỏ tới PostgreSQL local có tên thclinic_test.",
    );
  }
}

export async function resetTestDatabase(prisma: PrismaClient): Promise<void> {
  assertSafeTestDatabase();
  await prisma.authSession.deleteMany();
  await prisma.auditEvent.deleteMany();
  await prisma.queueTicket.deleteMany();
  await prisma.tenantSettings.deleteMany();
  await prisma.printIdentity.deleteMany();
  await prisma.nationalRxSettings.deleteMany();
  // ICD-10 là danh mục dùng chung: ở database dùng chung vai trò ứng dụng không được ghi (và các file test chạy song song dùng chung nó).
  if (process.env.TENANCY_TEST !== "shared") await prisma.icd10Code.deleteMany();
  await prisma.treatmentForm.updateMany({ data: { active: false } });
  await prisma.treatmentForm.updateMany({ where: { code: { in: ["01", "02", "05", "07", "08"] } }, data: { active: true } }); // trạng thái nạp sẵn của migration
  await prisma.printTemplate.deleteMany();
  await prisma.printTemplateVersion.deleteMany();
  await prisma.printIdentityVersion.deleteMany();
  await prisma.rolePermissionOverride.deleteMany();
  await prisma.reportWidget.deleteMany();
  await prisma.reportDashboard.deleteMany();
  await prisma.reportDefinition.deleteMany();
  await prisma.queueNumberSequence.deleteMany();
  await prisma.appointmentCreateRequest.deleteMany();
  await prisma.appointment.deleteMany();
  await prisma.visitCreateRequest.deleteMany();
  await prisma.visitPayment.deleteMany();
  await prisma.pharmacySaleLine.deleteMany();
  await prisma.pharmacySale.deleteMany();
  await prisma.pharmacySaleSequence.deleteMany();
  await prisma.nationalPrescription.deleteMany();
  await prisma.prescriptionDispenseRequest.deleteMany();
  await prisma.prescriptionLine.deleteMany();
  await prisma.prescription.deleteMany();
  await prisma.paraclinicalOrder.deleteMany();
  await prisma.paraclinicalService.deleteMany();
  await prisma.visit.deleteMany();
  await prisma.patientAppLink.deleteMany();
  await prisma.patientAppSyncState.deleteMany();
  await prisma.patientCreateRequest.deleteMany();
  await prisma.patient.deleteMany();
  await prisma.patientCodeSequence.deleteMany();
  await prisma.doctorAccount.deleteMany();
  await prisma.inventoryCountDocument.deleteMany();
  await prisma.inventoryTransferDocument.deleteMany();
  await prisma.inventoryDispatchDocument.deleteMany();
  await prisma.inventoryReceipt.deleteMany();
  await prisma.supplier.deleteMany();
  await prisma.inventoryDocumentCodeSequence.deleteMany();
  // Ledger chặn DELETE bằng trigger append-only; chỉ test reset mới được TRUNCATE.
  if (process.env.TENANCY_TEST === "shared") await deleteTenantLedger();
  else await prisma.$executeRawUnsafe('TRUNCATE TABLE "inventory_ledger"');
  await prisma.inventoryOperationRequest.deleteMany();
  await prisma.inventoryAdjustmentRequest.deleteMany();
  await prisma.inventoryAlertAcknowledgement.deleteMany();
  await prisma.stockByLocation.deleteMany();
  await prisma.lot.deleteMany();
  await prisma.medicineSpecification.deleteMany();
  await prisma.storageClimateLog.deleteMany();
  await prisma.location.deleteMany();
  // Cây kho tự tham chiếu (ON DELETE RESTRICT): xóa từ tầng lá lên khu vực.
  for (const kind of ["LEVEL", "SHELF", "AISLE", "ZONE"]) await prisma.storageNode.deleteMany({ where: { kind } });
  await prisma.warehouse.deleteMany();
  await prisma.branch.deleteMany();
  await prisma.medicine.deleteMany();
  await prisma.medicineCodeCounter.deleteMany();
  await prisma.medicineBulkRequest.deleteMany();
  await prisma.tenantBranding.deleteMany();
}
