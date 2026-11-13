/** Phân bổ vị trí của dòng phiếu nhập: dùng chung cho hai view "theo thuốc" và "theo vị trí" (cùng một dữ liệu). */
export type Allocation = { locationId: string; quantity: number };
export type AllocatedLine = { quantity: string; allocations: Allocation[] };

export const allocatedQty = (allocations: Allocation[]): number => allocations.reduce((sum, item) => sum + (item.quantity || 0), 0);
export const lineQty = (line: Pick<AllocatedLine, "quantity">): number => Math.max(0, Number(line.quantity) || 0);
export const remainingQty = (line: AllocatedLine): number => lineQty(line) - allocatedQty(line.allocations);

/** Đổi số lượng của dòng: dòng chỉ có một vị trí và đang chia đủ thì số lượng vị trí đi theo; ngược lại cắt bớt phần vượt (từ vị trí cuối). */
export function withLineQuantity<T extends AllocatedLine>(line: T, quantity: number): T {
  const before = lineQty(line);
  if (line.allocations.length === 1 && allocatedQty(line.allocations) === before) return { ...line, quantity: String(quantity), allocations: [{ ...line.allocations[0]!, quantity }] };
  let excess = allocatedQty(line.allocations) - quantity;
  const allocations = [...line.allocations];
  for (let index = allocations.length - 1; index >= 0 && excess > 0; index -= 1) {
    const cut = Math.min(excess, allocations[index]!.quantity);
    allocations[index] = { ...allocations[index]!, quantity: allocations[index]!.quantity - cut };
    excess -= cut;
  }
  return { ...line, quantity: String(quantity), allocations: allocations.filter((item) => item.quantity > 0) };
}

/** Đặt số lượng của dòng tại một vị trí (thêm mới nếu chưa có); số lượng ≤ 0 thì bỏ vị trí đó. */
export function setAllocation(allocations: Allocation[], locationId: string, quantity: number): Allocation[] {
  const rest = allocations.filter((item) => item.locationId !== locationId);
  if (!(quantity > 0)) return rest;
  const existing = allocations.findIndex((item) => item.locationId === locationId);
  if (existing < 0) return [...rest, { locationId, quantity }];
  return allocations.map((item) => item.locationId === locationId ? { ...item, quantity } : item);
}

/** Số lượng tối đa nhập được cho một vị trí của dòng: phần còn lại cộng phần đang xếp ở vị trí đó. */
export function maxAt(line: AllocatedLine, locationId: string): number {
  return lineQty(line) - allocatedQty(line.allocations.filter((item) => item.locationId !== locationId));
}

/** Xếp phần chưa chia của mọi dòng vào một vị trí (cộng dồn nếu dòng đã có vị trí đó). */
export function fillRemaining<T extends AllocatedLine>(lines: T[], locationId: string): T[] {
  return lines.map((line) => {
    const remaining = remainingQty(line);
    if (remaining <= 0) return line;
    const current = line.allocations.find((item) => item.locationId === locationId)?.quantity ?? 0;
    return { ...line, allocations: setAllocation(line.allocations, locationId, current + remaining) };
  });
}

/** Gom theo vị trí cho view "theo vị trí": mỗi vị trí kèm các dòng (chỉ số) và số lượng xếp ở đó. */
export function groupByLocation(lines: AllocatedLine[]): Map<string, Array<{ lineIndex: number; quantity: number }>> {
  const groups = new Map<string, Array<{ lineIndex: number; quantity: number }>>();
  lines.forEach((line, lineIndex) => line.allocations.forEach((item) => groups.set(item.locationId, [...(groups.get(item.locationId) ?? []), { lineIndex, quantity: item.quantity }])));
  return groups;
}

/** Dòng đã chia đủ vị trí chưa (điều kiện xác nhận phiếu). */
export const isFullyAllocated = (line: AllocatedLine): boolean => lineQty(line) > 0 && remainingQty(line) === 0;
