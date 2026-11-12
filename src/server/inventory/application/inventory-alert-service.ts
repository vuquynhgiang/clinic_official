import type { MedicineBaseUnitLabel } from "@/shared/medicine-units";
import { parseAcknowledgeAlert, type InventoryAlertSeverity } from "../domain/inventory-alert-command";

export type ExpiryAlert = {
  kind: "EXPIRY";
  id: string;
  medicineId: string;
  medicineName: string;
  unitBase: MedicineBaseUnitLabel;
  lotId: string;
  lotNumber: string;
  expiryDate: string;
  daysUntilExpiry: number;
  severity: InventoryAlertSeverity;
  severityLabel: string;
  qtyOnHand: number;
  locations: Array<{ id: string; code: string; qtyOnHand: number }>;
  acknowledged: boolean;
};

export type LowStockAlert = {
  kind: "LOW_STOCK";
  id: string;
  medicineId: string;
  medicineName: string;
  unitBase: MedicineBaseUnitLabel;
  qtyOnHand: number;
  reorderThreshold: number;
  medicineActive: boolean;
};

export type InventoryAlertResult = {
  clinicDate: string;
  generatedAt: Date;
  expiryAlerts: ExpiryAlert[];
  lowStockAlerts: LowStockAlert[];
  total: number;
};

export type InventoryAlertRepository = {
  listAlerts(doctorId: string, now: Date): Promise<InventoryAlertResult>;
  acknowledgeAlert(input: { doctorId: string; lotId: string; severity: InventoryAlertSeverity; acknowledgedAt: Date }): Promise<{ lotId: string; severity: InventoryAlertSeverity; acknowledgedAt: Date }>;
};

export async function listInventoryAlerts(repository: InventoryAlertRepository, doctorId: string, now = new Date()) {
  return repository.listAlerts(doctorId, now);
}

export async function acknowledgeInventoryAlert(input: unknown, repository: InventoryAlertRepository, doctorId: string, now = new Date()) {
  const command = parseAcknowledgeAlert(input);
  return repository.acknowledgeAlert({ ...command, doctorId, acknowledgedAt: now });
}
