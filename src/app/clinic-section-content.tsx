"use client";

import { ToolOutlined } from "@ant-design/icons";
import { Card, Flex, Result, Tag, Typography } from "antd";

const { Paragraph, Text, Title } = Typography;

type SectionCopy = {
  eyebrow: string;
  title: string;
  description: string;
};

export function ClinicSectionContent({ section, copy }: { section: string; copy: SectionCopy }) {
  return (
    <>
      <Flex className="section-heading" justify="space-between" align="flex-start" gap={24} wrap>
        <div>
          <Text className="eyebrow">{copy.eyebrow}</Text>
          <Title level={1}>{copy.title}</Title>
          <Paragraph className="muted">{copy.description}</Paragraph>
        </div>
        <Tag className="coming-badge">Đang xây dựng</Tag>
      </Flex>

      <section aria-labelledby={`${section}-title`}>
        <Card className="empty-workspace" styles={{ body: { padding: 0 } }}>
          <Result
            icon={<ToolOutlined />}
            title={<h2 id={`${section}-title`}>Khu vực sẵn sàng</h2>}
            subTitle="Điều hướng đã hoạt động. Dữ liệu thật sẽ được nối vào story nghiệp vụ tương ứng."
          />
        </Card>
      </section>
    </>
  );
}