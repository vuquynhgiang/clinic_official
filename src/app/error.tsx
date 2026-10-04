"use client";

import { useEffect } from "react";
import { Button, Typography } from "antd";
import { WarningOutlined } from "@ant-design/icons";

const { Title, Text } = Typography;

// Bắt lỗi runtime cho các route nằm ngoài route group (clinic) — hiện tại là /login (và bất
// kỳ route gốc mới nào sau này). (clinic)/error.tsx xử lý riêng cho khu vực có ClinicShell.
export default function RootError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error("root_page_render_error", { digest: error.digest, message: error.message });
  }, [error]);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "100vh", textAlign: "center", padding: 24 }}>
      <WarningOutlined style={{ fontSize: 40, color: "var(--danger)", marginBottom: 16 }} />
      <Title level={4} style={{ marginBottom: 8 }}>Không thể tải trang này</Title>
      <Text type="secondary" style={{ maxWidth: 420, marginBottom: 24 }}>
        Đã có lỗi không mong muốn xảy ra. Vui lòng thử lại.
        {error.digest && <><br />Mã lỗi: {error.digest}</>}
      </Text>
      <Button type="primary" onClick={() => retry()}>Thử lại</Button>
    </div>
  );
}
