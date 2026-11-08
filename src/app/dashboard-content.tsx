"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRightOutlined } from "@ant-design/icons";
import { Typography } from "antd";

const { Text } = Typography;

export type DashboardTask = { key: string; label: string; href: string; tag: string; tagColor: "error" | "processing" };


/** Danh sách việc cần làm (nhắc tái khám, lô thuốc hết hạn) — hiển thị ở tab "Cần làm" của Trợ lý AI. */
export function DashboardTasks({ tasks }: { tasks: DashboardTask[] }) {
  if (tasks.length === 0) return <Text type="secondary" style={{ display: "block", padding: "24px 8px" }}>Chưa có việc cần xử lý hôm nay.</Text>;
  // Dùng chung style dòng gợi ý của Trợ lý AI (tab Tồn kho): tiêu đề bên trái, nhãn dạng viên thuốc có logo, mũi tên chéo.
  return (
    <div role="list" className="assistant-suggestions">
      {tasks.map((task) => (
        <Link key={task.key} href={task.href} role="listitem" className="assistant-suggestion">
          <span className="assistant-suggestion-title">{task.label}</span>
          <span className="assistant-chip"><Image src="/th-clinic-logo.png" alt="" width={16} height={13} />{task.tag}</span>
          <ArrowRightOutlined rotate={-45} aria-hidden style={{ color: "var(--muted)" }} />
        </Link>
      ))}
    </div>
  );
}
