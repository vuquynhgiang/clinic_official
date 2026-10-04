"use client";

import Link from "next/link";
import { useState } from "react";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import { Alert, Button, Card, Col, Flex, Row, Space, Tabs, Tag, Typography } from "antd";
import { ClinicTable } from "@/app/components/clinic-table";
import { ClockCircleOutlined, ExclamationCircleOutlined, ExportOutlined } from "@ant-design/icons";

const { Text, Title } = Typography;

type RevisitReminder = { visitId: string; patientId: string; patientCode: string; patientName: string; phoneRaw: string | null; visitDate: string; revisitDate: string; group: "DUE_TODAY" | "OVERDUE"; overdueDays: number };
type RevisitReminderResult = { clinicDate: string; dueToday: RevisitReminder[]; overdue: RevisitReminder[]; total: number };

export function RemindersManagement({ initial, initialError = "" }: { initial: RevisitReminderResult | null; initialError?: string }) {
  const [result, setResult] = useState(initial);
  const [error, setError] = useState(initialError);
  const [retrying, setRetrying] = useState(false);

  async function retry() {
    setRetrying(true); setError("");
    try {
      const response = await fetch("/api/reminders/revisits");
      const body = await response.json() as RevisitReminderResult & { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Không thể tải danh sách nhắc lịch.");
      setResult(body);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể tải danh sách nhắc lịch."); }
    finally { setRetrying(false); }
  }

  if (!result) return (
    <div style={{ display: "grid", gap: 20 }}>
      <div style={{ border: "1px solid var(--line)", borderRadius: 18, background: "var(--surface)", padding: "16px 24px" }}>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <div>
            <Title level={2} style={{ margin: 0, fontSize: 20 }}>Nhắc lịch tái khám</Title>
            <Text type="secondary">Không thể tải dữ liệu nhắc lịch.</Text>
          </div>
        </Flex>
        {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}
        <Button type="primary" onClick={() => void retry()} loading={retrying}>Thử lại</Button>
      </div>
    </div>
  );

  const columns = [
    { title: "Bệnh nhân", width: 220, render: (_: unknown, r: RevisitReminder) => <Space orientation="vertical" size={0}><Text strong>{r.patientName}</Text><Text type="secondary" style={{ fontSize: 12 }}>{r.patientCode}{r.phoneRaw ? ` · ${r.phoneRaw}` : ""}</Text></Space> },
    { title: "Lượt khám hẹn tái khám", dataIndex: "visitDate", width: 160, render: (v: string) => formatDateOnlyVi(v) },
    { title: "Ngày hẹn tái khám", dataIndex: "revisitDate", width: 160, render: (v: string) => formatDateOnlyVi(v) },
    { title: "Trạng thái", width: 160, render: (_: unknown, r: RevisitReminder) => r.group === "OVERDUE" ? <Tag color="error">Quá hạn {r.overdueDays} ngày</Tag> : <Tag color="processing">Cần nhắc hôm nay</Tag> },
    { title: "Thao tác", width: 140, align: "center" as const, render: (_: unknown, r: RevisitReminder) => (
      <Link href={`/visits?visitId=${r.visitId}`} title="Mở lượt khám">
        <Button size="small" icon={<ExportOutlined />} type="link">Mở lượt khám</Button>
      </Link>
    ) }
  ];

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {error && <Alert type="error" title={error} showIcon closable onClose={() => setError("")} style={{ marginBottom: 0 }} />}

      <div style={{ border: "1px solid var(--line)", borderRadius: 18, background: "var(--surface)", padding: "16px 24px" }}>
        <Flex align="flex-end" justify="space-between" gap={16} style={{ marginBottom: 20 }} wrap>
          <div>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: "var(--muted)" }}>THEO DÕI</p>
            <Title level={2} style={{ margin: 0, fontSize: 20 }}>Nhắc lịch tái khám</Title>
          </div>
        </Flex>

        <Row gutter={16} style={{ marginBottom: 24 }}>
          <Col span={12}>
            <Card size="small" variant="borderless" style={{ background: "color-mix(in srgb, var(--primary) 10%, var(--surface))", borderLeft: "4px solid var(--primary)" }}>
              <Space align="start">
                <ClockCircleOutlined style={{ color: "var(--primary)", fontSize: 24, marginTop: 4 }} />
                <div>
                  <Text type="secondary" style={{ display: "block", marginBottom: 4 }}>Cần nhắc hôm nay</Text>
                  <Title level={3} style={{ margin: 0 }}>{result.dueToday.length}</Title>
                  <Text type="secondary" style={{ fontSize: 12 }}>Ngày hẹn tái khám còn đúng 2 ngày nữa</Text>
                </div>
              </Space>
            </Card>
          </Col>
          <Col span={12}>
            <Card size="small" variant="borderless" style={{ background: "color-mix(in srgb, var(--danger) 10%, var(--surface))", borderLeft: "4px solid var(--danger)" }}>
              <Space align="start">
                <ExclamationCircleOutlined style={{ color: "var(--danger)", fontSize: 24, marginTop: 4 }} />
                <div>
                  <Text type="secondary" style={{ display: "block", marginBottom: 4 }}>Quá hạn</Text>
                  <Title level={3} style={{ margin: 0 }}>{result.overdue.length}</Title>
                  <Text type="secondary" style={{ fontSize: 12 }}>Đã quá ngày hẹn mà chưa quay lại khám</Text>
                </div>
              </Space>
            </Card>
          </Col>
        </Row>

        <Tabs
          defaultActiveKey="due-today"
          items={[
            {
              key: "due-today",
              label: `Cần nhắc hôm nay (${result.dueToday.length})`,
              children: (
                <ClinicTable
                  dataSource={result.dueToday}
                  rowKey="visitId"
                  columns={columns}
                  pagination={{ pageSize: 10, showSizeChanger: false, placement: ["bottomCenter"] }}
                  locale={{ emptyText: "Không có bệnh nhân cần nhắc hôm nay." }}
                  scroll={{ x: 800 }}
                />
              )
            },
            {
              key: "overdue",
              label: `Quá hạn (${result.overdue.length})`,
              children: (
                <ClinicTable
                  dataSource={result.overdue}
                  rowKey="visitId"
                  columns={columns}
                  pagination={{ pageSize: 10, showSizeChanger: false, placement: ["bottomCenter"] }}
                  locale={{ emptyText: "Không có lịch tái khám quá hạn." }}
                  scroll={{ x: 800 }}
                />
              )
            }
          ]}
        />
      </div>
    </div>
  );
}
