import { Space, Tag } from "antd";

type VisitStatusLike = { status: "DRAFT" | "CONFIRMED" | "CANCELLED"; paraclinicalOpenOrders?: number; paraclinicalResultedOrders?: number };

/** Trạng thái phiếu khám kèm tiến độ cận lâm sàng: phiếu nháp còn chỉ định chưa có kết quả hiện "Đang cận lâm sàng", có kết quả hết thì thêm nhãn "Có kết quả CLS". */
export function VisitStatusTags({ visit }: { visit: VisitStatusLike }) {
  if (visit.status === "CONFIRMED") return <Tag color="green" style={{ marginInlineEnd: 0 }}>Hoàn thành</Tag>;
  if (visit.status === "CANCELLED") return <Tag style={{ marginInlineEnd: 0 }}>Đã hủy</Tag>;
  if ((visit.paraclinicalOpenOrders ?? 0) > 0) return <Tag color="processing" style={{ marginInlineEnd: 0 }}>Đang cận lâm sàng</Tag>;
  return <Space size={4} wrap><Tag color="warning" style={{ marginInlineEnd: 0 }}>Nháp</Tag>{(visit.paraclinicalResultedOrders ?? 0) > 0 && <Tag color="cyan" style={{ marginInlineEnd: 0 }}>Có kết quả CLS</Tag>}</Space>;
}
