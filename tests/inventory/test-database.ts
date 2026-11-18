import type { PrismaClient } from "@/generated/prisma/client";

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
    databaseName !== "thclinic_test"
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
  await prisma.icd10Code.deleteMany();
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
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "inventory_ledger"');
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
}
