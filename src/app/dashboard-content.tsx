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

function formatMoney(value: number) { return new Intl.NumberFormat("vi-VN").format(value); }

export type DashboardTask = { key: string; label: string; href: string; tag: string; tagColor: "error" | "processing" };

export function DashboardContent({ todayVisitCount, expiringMedicineCount, revisitReminderCount, todayRevenue, tasks }: { todayVisitCount: number; expiringMedicineCount: number; revisitReminderCount: number; todayRevenue: number; tasks: DashboardTask[] }) {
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
          <Col xs={24} sm={12} xl={6}>
            <Card className="overview-card" styles={{ body: { display: "flex", flexDirection: "column", height: "100%", padding: 20 } }}>
              <Space className="card-label" size={9}>
                <span className="card-icon" aria-hidden="true"><DollarOutlined /></span>
                <span>Doanh thu hôm nay</span>
              </Space>
              <Text strong style={{ fontSize: 28 }}>{formatMoney(todayRevenue)} ₫</Text>
              <Paragraph>{todayVisitCount > 0 ? "Phí dịch vụ và toa thuốc của lượt khám trong ngày." : "Chưa có lượt khám nào hôm nay."}</Paragraph>
              <Link href="/visits">Mở phiếu khám <RightOutlined aria-hidden="true" /></Link>
            </Card>
          </Col>
        </Row>
      </section>

      <Row className="dashboard-panels" gutter={[16, 16]}>
        <Col className="dashboard-panel-column" span={24}>
          <Card className="panel dashboard-panel" styles={{ body: { display: "flex", flexDirection: "column", height: "100%", padding: 20 } }}>
            <Flex className="panel-heading dashboard-panel-heading" justify="space-between" align="center" gap={12}>
              <div><Text className="eyebrow">CẦN XỬ LÝ</Text><Title className="dashboard-panel-title" level={2}>Công việc trong ngày</Title></div>
              <Tag className="neutral-badge">{tasks.length} mục</Tag>
            </Flex>
            {tasks.length === 0 ? (
              <Empty className="dashboard-empty" image={<CheckCircleOutlined />} description={<Space orientation="vertical" size={4}><Text strong>Chưa có công việc</Text><Text type="secondary">Các việc cần xử lý sẽ xuất hiện ở đây.</Text></Space>} />
            ) : (
              <Space orientation="vertical" style={{ width: "100%" }} size={0}>
                {tasks.map((task, index) => (
                  <Link key={task.key} href={task.href} style={{ display: "block" }}>
                    <Flex align="center" justify="space-between" gap={12} style={{ padding: "12px 0", borderTop: index === 0 ? "none" : "1px solid var(--line)" }}>
                      <Flex align="center" gap={10}>
                        <Tag color={task.tagColor} style={{ margin: 0 }}>{task.tag}</Tag>
                        <Text>{task.label}</Text>
                      </Flex>
                      <RightOutlined aria-hidden="true" style={{ color: "var(--muted)" }} />
                    </Flex>
                  </Link>
                ))}
              </Space>
            )}
          </Card>
        </Col>
      </Row>
    </>
  );
}
