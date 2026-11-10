/**
 * Tiền phải thu của một lượt khám = phí khám + tiền toa (toa đã loại dòng mua ngoài) + tiền cận lâm sàng (chỉ định chưa hủy). Đây là công thức DUY NHẤT
 * phía TypeScript: mọi nơi cần "tổng tiền phiếu" hay "phải thu" gọi hàm này, không tự cộng. Phía SQL dùng view `visit_amounts`; test đối chiếu hai bên.
 */
export type VisitAmountParts = { serviceFee: number; prescriptionAmount: number; paraclinicalAmount: number };

export function visitAmountDue(parts: VisitAmountParts): number {
  return parts.serviceFee + parts.prescriptionAmount + parts.paraclinicalAmount;
}
