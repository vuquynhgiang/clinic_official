"use client";

import Link from "next/link";
import {
  CalendarOutlined,
  CheckCircleOutlined,
  DollarOutlined,
  FileTextOutlined,
  MedicineBoxOutlined,
  RightOutlined,
} from "@ant-design/icons";
import { Card, Col, Empty, Flex, Row, Space, Tag, Typography } from "antd";

const { Paragraph, Text, Title } = Typography;

const otherDashboardItems = [
  { href: "/reports", icon: <DollarOutlined />, label: "Doanh thu hôm nay", description: "Chỉ tính lượt khám đã chốt.", linkLabel: "Mở báo cáo", primary: false },
] as const;

export function DashboardContent({ todayVisitCount, expiringMedicineCount, revisitReminderCount }: { todayVisitCount: number; expiringMedicineCount: number; revisitReminderCount: number }) {
  return (
    <>
      <section aria-label="Tổng quan phòng khám">
        <Row gutter={[16, 16]}>
          <Col xs={24} sm={12} xl={6}>
            <Card className="overview-card overview-card-primary" styles={{ body: { display: "flex", flexDirection: "column", height: "100%", padding: 20 } }}>
              <Space className="card-label" size={9}>
                <span className="card-icon" aria-hidden="true"><FileTextOutlined /></span>
                <span>Lượt khám hôm nay</span>
              </Space>
              <Text strong style={{ fontSize: 28 }}>{todayVisitCount}</Text>
              <Paragraph>{todayVisitCount > 0 ? "Số lượt khám đã tạo trong ngày." : "Chưa có lượt khám nào hôm nay."}</Paragraph>
              <Link href="/visits">Mở phiếu khám <RightOutlined aria-hidden="true" /></Link>
            </Card>
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <Card className="overview-card" styles={{ body: { display: "flex", flexDirection: "column", height: "100%", padding: 20 } }}>
              <Space className="card-label" size={9}>
                <span className="card-icon" aria-hidden="true"><MedicineBoxOutlined /></span>
                <span>Thuốc sắp hết hạn</span>
              </Space>
              <Text strong style={{ fontSize: 28 }}>{expiringMedicineCount}</Text>
              <Paragraph>{expiringMedicineCount > 0 ? "Số lô thuốc quá hạn hoặc còn hạn trong 90 ngày." : "Chưa có lô thuốc nào sắp hết hạn."}</Paragraph>
              <Link href="/inventory/alerts">Xem cảnh báo <RightOutlined aria-hidden="true" /></Link>
            </Card>
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <Card className="overview-card" styles={{ body: { display: "flex", flexDirection: "column", height: "100%", padding: 20 } }}>
              <Space className="card-label" size={9}>
                <span className="card-icon" aria-hidden="true"><CalendarOutlined /></span>
                <span>Lịch tái khám</span>
              </Space>
              <Text strong style={{ fontSize: 28 }}>{revisitReminderCount}</Text>
              <Paragraph>{revisitReminderCount > 0 ? "Số bệnh nhân cần nhắc hôm nay hoặc đã quá hạn." : "Chưa có bệnh nhân nào cần nhắc tái khám."}</Paragraph>
              <Link href="/reminders">Xem nhắc hẹn <RightOutlined aria-hidden="true" /></Link>
            </Card>
          </Col>
          {otherDashboardItems.map((item) => (
            <Col key={item.href} xs={24} sm={12} xl={6}>
              <Card className={`overview-card${item.primary ? " overview-card-primary" : ""}`} styles={{ body: { display: "flex", flexDirection: "column", height: "100%", padding: 20 } }}>
                <Space className="card-label" size={9}>
                  <span className="card-icon" aria-hidden="true">{item.icon}</span>
                  <span>{item.label}</span>
                </Space>
                <Text strong>Chưa có dữ liệu</Text>
                <Paragraph>{item.description}</Paragraph>
                <Link href={item.href}>{item.linkLabel} <RightOutlined aria-hidden="true" /></Link>
              </Card>
            </Col>
          ))}
        </Row>
      </section>

      <Row className="dashboard-panels" gutter={[16, 16]}>
        <Col className="dashboard-panel-column" xs={24} lg={15}>
          <Card className="panel dashboard-panel" styles={{ body: { display: "flex", flexDirection: "column", height: "100%", padding: 20 } }}>
            <Flex className="panel-heading dashboard-panel-heading" justify="space-between" align="center" gap={12}>
              <div><Text className="eyebrow">CẦN XỬ LÝ</Text><Title className="dashboard-panel-title" level={2}>Công việc trong ngày</Title></div>
              <Tag className="neutral-badge">0 mục</Tag>
            </Flex>
            <Empty className="dashboard-empty" image={<CheckCircleOutlined />} description={<Space orientation="vertical" size={4}><Text strong>Chưa có công việc</Text><Text type="secondary">Các việc cần xử lý sẽ xuất hiện ở đây.</Text></Space>} />
          </Card>
        </Col>
        <Col className="dashboard-panel-column" xs={24} lg={9}>
          <Card className="panel clinic-note dashboard-panel" styles={{ body: { display: "flex", flexDirection: "column", height: "100%", padding: 20 } }}>
            <Text className="eyebrow">TH CLINIC</Text>
            <Title className="dashboard-panel-title" level={2}>Nền tảng vận hành phòng khám</Title>
            <Paragraph>App shell đã sẵn sàng để kết nối các module nghiệp vụ theo từng epic.</Paragraph>
            <Link className="dashboard-cta" href="/patients">Bắt đầu với hồ sơ bệnh nhân <RightOutlined aria-hidden="true" /></Link>
          </Card>
        </Col>
      </Row>
    </>
  );
}
