/**
 * Tiền phải thu của một lượt khám = phí khám + tiền toa (chỉ toa theo quy trình cũ, xem billedPrescriptionAmount) + tiền cận lâm sàng (chỉ định chưa hủy). Đây là công thức DUY NHẤT
 * phía TypeScript: mọi nơi cần "tổng tiền phiếu" hay "phải thu" gọi hàm này, không tự cộng. Phía SQL dùng view `visit_amounts`; test đối chiếu hai bên.
 */
export type VisitAmountParts = { serviceFee: number; prescriptionAmount: number; paraclinicalAmount: number };

/**
 * Phần tiền toa nằm trong tiền phải thu của phiếu khám. Toa mới (`billedWithVisit = false`) tính tiền riêng ở phiếu bán thuốc tại quầy dược nên không vào đây;
 * chỉ toa của phiếu đã hoàn thành theo quy trình cũ (trừ kho và tính tiền cùng phiếu) giữ nguyên cách tính.
 */
export function billedPrescriptionAmount(prescription: { totalAmount: number; billedWithVisit: boolean } | null | undefined): number {
  return prescription?.billedWithVisit ? prescription.totalAmount : 0;
}

export function visitAmountDue(parts: VisitAmountParts): number {
  return parts.serviceFee + parts.prescriptionAmount + parts.paraclinicalAmount;
}
