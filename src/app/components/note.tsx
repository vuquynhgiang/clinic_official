import type { CSSProperties, ReactNode } from "react";
import { Typography } from "antd";

const { Text } = Typography;

/** Ghi chú ngắn dạng dòng chữ muted thay cho khối Alert tô màu (quy ước giao diện trong AGENTS.md). `tone="danger"` chỉ để nhấn trạng thái xấu như phiếu đã hủy. */
export function Note({ children, tone = "secondary", style }: { children: ReactNode; tone?: "secondary" | "danger"; style?: CSSProperties }) {
  return <Text type={tone} style={{ display: "block", fontSize: 13, ...style }}>{children}</Text>;
}
