import type { DisplayStatus, Ticket } from "./queue-types";

/** Các cột kéo thả sắp xếp được; cột Xong luôn theo giờ hoàn thành. */
export const REORDERABLE: readonly DisplayStatus[] = ["WAITING", "IN_PROGRESS", "IN_PARACLINICAL", "AWAITING_PAYMENT"];

export type DropKind = "reorder" | "call" | "uncall" | "pay" | "cancel";
export type DropDecision = { kind: DropKind; label: string } | { kind: "blocked"; reason: string };
export type DropPermissions = { manage: boolean; collect: boolean };

/**
 * Thả thẻ vào một cột có nghĩa gì. Chỉ các chuyển chặng mà một thao tác thật làm được mới cho phép (gọi số, hoàn gọi số, thu tiền);
 * các chặng còn lại suy ra từ dữ liệu (chỉ định cận lâm sàng, hoàn thành phiếu khám trừ kho) nên không chuyển bằng kéo thả và báo lý do.
 */
export function dropDecision(ticket: Ticket, target: DisplayStatus, can: DropPermissions): DropDecision {
  const from = ticket.status;
  if (from === target) return can.manage && REORDERABLE.includes(from) ? { kind: "reorder", label: "Thả để đổi thứ tự" } : { kind: "blocked", reason: "" };
  if (target === "CANCELLED") {
    if (from !== "WAITING" && from !== "IN_PROGRESS") return { kind: "blocked", reason: "Chỉ hủy số được khi bệnh nhân chưa sang cận lâm sàng hoặc thu ngân." };
    return can.manage ? { kind: "cancel", label: "Thả để hủy số" } : { kind: "blocked", reason: "Bạn chưa có quyền hủy số." };
  }
  if (from === "CANCELLED") return { kind: "blocked", reason: "Số đã hủy không khôi phục được." };
  if (from === "WAITING" && target === "IN_PROGRESS") return can.manage ? { kind: "call", label: "Thả để gọi vào khám" } : { kind: "blocked", reason: "Bạn chưa có quyền gọi số." };
  if (from === "IN_PROGRESS" && target === "WAITING") {
    if (ticket.openOrders > 0 || ticket.resultedOrders > 0) return { kind: "blocked", reason: "Phiếu đã có chỉ định cận lâm sàng nên không đưa về chờ khám được." };
    return can.manage ? { kind: "uncall", label: "Thả để hoàn gọi số" } : { kind: "blocked", reason: "Bạn chưa có quyền hoàn gọi số." };
  }
  if (from === "AWAITING_PAYMENT" && target === "DONE") return can.collect ? { kind: "pay", label: "Thả để thu tiền" } : { kind: "blocked", reason: "Bạn chưa có quyền thu tiền." };
  if (from === "IN_PROGRESS" && target === "IN_PARACLINICAL") return { kind: "blocked", reason: "Bệnh nhân sang cận lâm sàng khi bác sĩ chỉ định trong phiếu khám." };
  if (from === "IN_PARACLINICAL" && target === "IN_PROGRESS") return { kind: "blocked", reason: "Bệnh nhân quay lại phòng khám khi mọi chỉ định đã có kết quả hoặc bị hủy." };
  if (from === "IN_PROGRESS" && (target === "AWAITING_PAYMENT" || target === "DONE")) return { kind: "blocked", reason: "Hoàn thành phiếu khám (trừ kho) để chuyển sang bước tiếp theo." };
  if (from === "WAITING") return { kind: "blocked", reason: "Gọi vào khám trước." };
  return { kind: "blocked", reason: "Không chuyển ngược được bằng kéo thả. Dùng menu ⋯ của thẻ." };
}
