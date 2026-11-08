import { Card, Skeleton, Space } from "antd";

// Hiển thị khi Next.js đang render lại một trang trong route group (clinic) — thay cho
// màn hình trắng mặc định của trình duyệt trong lúc chờ Server Component mới render xong.
export default function ClinicLoading() {
  return (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      <Skeleton active paragraph={{ rows: 1 }} title={{ width: 220 }} />
      <Card>
        <Skeleton active paragraph={{ rows: 8 }} title={false} />
      </Card>
    </Space>
  );
}
