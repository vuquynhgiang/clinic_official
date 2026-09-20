import { LotInputSchema, LocationLotDomainError } from "../domain/location-lot-command";

export type LocationLotRepository = {
  listLocations(): Promise<unknown[]>;
  initializeLocations(actorId: string): Promise<unknown[]>;
  disableLocation(id: string, actorId: string): Promise<unknown>;
  listLots(medicineId?: string): Promise<unknown[]>;
  createLot(input: { medicineId: string; lotNumber: string; expiredDate: Date; firstReceivedDate: Date }, actorId: string): Promise<unknown>;
};

export async function listLocations(repository: LocationLotRepository) { return repository.listLocations(); }
export async function initializeLocations(actorId: string, repository: LocationLotRepository) { return repository.initializeLocations(actorId); }
export async function disableLocation(id: string, actorId: string, repository: LocationLotRepository) { if (!id) throw new LocationLotDomainError("VALIDATION_ERROR", "Thiếu mã vị trí."); return repository.disableLocation(id, actorId); }
export async function listLots(medicineId: string | undefined, repository: LocationLotRepository) { return repository.listLots(medicineId); }
export async function createLot(input: unknown, actorId: string, repository: LocationLotRepository) {
  const parsed = LotInputSchema.safeParse(input);
  if (!parsed.success) throw new LocationLotDomainError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Dữ liệu lô không hợp lệ.");
  const firstReceivedDate = parsed.data.firstReceivedDate ?? new Date();
  if (parsed.data.expiredDate < firstReceivedDate) throw new LocationLotDomainError("VALIDATION_ERROR", "Hạn dùng phải sau ngày nhập đầu tiên.");
  return repository.createLot({ ...parsed.data, firstReceivedDate }, actorId);
}
