"use client";

import { useRef, useState } from "react";
import { Alert, Button, Empty, Flex, Modal, Popconfirm, Skeleton, Table, Tag, Tooltip, Typography } from "antd";
import { CheckOutlined, EyeOutlined } from "@ant-design/icons";
import { ModalTitle } from "@/app/components/modal-title";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import type { PendingDocumentDetail, PendingDocumentSummary, PendingKind } from "@/server/assistant/domain/pending-types";

const { Text } = Typography;
const KIND_LABEL: Record<PendingKind, string> = { RECEIPT: "Phiếu nhập", COUNT: "Phiếu kiểm kê", TRANSFER: "Phiếu chuyển kho", DISPATCH: "Phiếu xuất" };
const KIND_COLOR: Record<PendingKind, string> = { RECEIPT: "green", DISPATCH: "red", TRANSFER: "blue", COUNT: "purple" };
const vnd = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value)} ₫`;

async function readError(response: Response, fallback: string): Promise<string> {
  try { return ((await response.json()) as { error?: { message?: string } }).error?.message ?? fallback; } catch { return fallback; }
}

/**
 * Thẻ danh sách phiếu kho chờ xác nhận: xem tổng tiền, bấm vào phiếu để xem chi tiết và duyệt ngay trong khung chat.
 * Duyệt = xác nhận phiếu qua service nghiệp vụ hiện có (ghi ledger); chỉ xảy ra khi người dùng bấm nút, kèm hỏi lại.
 */
export function PendingDocumentsCard({ title, note, items: initial }: { title: string; note?: string; items: PendingDocumentSummary[] }) {
  const [items, setItems] = useState(initial);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<PendingDocumentSummary | null>(null);
  const [detail, setDetail] = useState<PendingDocumentDetail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [loadingDetail, setLoadingDetail] = useState(false);
  const keys = useRef(new Map<string, string>()); // mỗi phiếu một khóa cố định: bấm lặp không duyệt hai lần

  async function open(item: PendingDocumentSummary) {
    setViewing(item); setDetail(null); setDetailError(""); setLoadingDetail(true);
    try {
      const response = await fetch(`/api/assistant/pending-documents/${item.kind.toLowerCase()}/${item.id}`);
      if (!response.ok) throw new Error(await readError(response, "Không thể tải chi tiết phiếu."));
      setDetail(((await response.json()) as { document: PendingDocumentDetail }).document);
    } catch (caught) { setDetailError(caught instanceof Error ? caught.message : "Không thể tải chi tiết phiếu."); }
    finally { setLoadingDetail(false); }
  }

  async function approve(item: PendingDocumentSummary) {
    setBusyId(item.id); setError("");
    if (!keys.current.has(item.id)) keys.current.set(item.id, crypto.randomUUID());
    try {
      const response = await fetch(`/api/assistant/pending-documents/${item.kind.toLowerCase()}/${item.id}/confirm`, { method: "POST", headers: { "Idempotency-Key": keys.current.get(item.id) as string } });
      if (!response.ok) throw new Error(await readError(response, "Không thể duyệt phiếu."));
      setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, status: "CONFIRMED" } : entry)));
      setViewing((current) => (current?.id === item.id ? { ...current, status: "CONFIRMED" } : current));
      setDetail((current) => (current?.id === item.id ? { ...current, status: "CONFIRMED" } : current));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không thể duyệt phiếu."); }
    finally { setBusyId(null); }
  }

  const approveButton = (item: PendingDocumentSummary, size: "small" | "middle" = "small") => (
    <Popconfirm title={`Duyệt phiếu ${item.code}?`} description="Thao tác này ghi nhận phiếu và cập nhật tồn kho thật." okText="Duyệt" cancelText="Quay lại" onConfirm={() => void approve(item)} disabled={busyId !== null}>
      <Button type="primary" size={size} icon={<CheckOutlined />} loading={busyId === item.id} disabled={busyId !== null && busyId !== item.id} onClick={(event) => event.stopPropagation()}>Duyệt</Button>
    </Popconfirm>
  );
  const statusTag = (item: PendingDocumentSummary) => (item.status === "CONFIRMED" ? <Tag color="success">Đã duyệt</Tag> : <Tag>Đã xử lý</Tag>);
  const pendingTotal = items.filter((item) => item.status === "DRAFT" && item.totalAmount !== null).reduce((sum, item) => sum + (item.totalAmount ?? 0), 0);
  const hasAmount = items.some((item) => item.totalAmount !== null);

  return (
    <div className="assistant-card">
      <Text strong className="assistant-card-title">{title}</Text>
      <Table<PendingDocumentSummary> className="assistant-minimal-table"
        size="small" pagination={false} style={{ marginTop: 8 }} scroll={{ x: "max-content" }} rowKey="id" dataSource={items}
        onRow={(item) => ({ onClick: () => void open(item), style: { cursor: "pointer" } })}
        columns={[
          { title: "Loại phiếu", key: "kind", render: (_: unknown, item) => <Tag color={KIND_COLOR[item.kind]} style={{ margin: 0 }}>{KIND_LABEL[item.kind]}</Tag> },
          { title: "Mã phiếu", key: "code", render: (_: unknown, item) => <Tooltip title="Xem chi tiết"><span>{item.code}</span></Tooltip> },
          { title: "Ngày", key: "date", render: (_: unknown, item) => formatDateOnlyVi(item.date) },
          { title: "Số dòng", key: "lines", align: "right" as const, render: (_: unknown, item) => item.lineCount },
          { title: "Tổng tiền", key: "total", align: "right" as const, render: (_: unknown, item) => (item.totalAmount === null ? "—" : vnd(item.totalAmount)) },
          { title: "", key: "action", width: 100, align: "right" as const, render: (_: unknown, item) => (item.status === "DRAFT" ? approveButton(item) : statusTag(item)) },
        ]}
      />
      {hasAmount && pendingTotal > 0 ? <Text type="secondary" style={{ display: "block", marginTop: 8 }}>Tổng giá trị phiếu nhập đang chờ: <Text strong>{vnd(pendingTotal)}</Text></Text> : null}
      {note ? <Text type="secondary" style={{ display: "block", marginTop: 4 }}>{note}</Text> : null}
      {error ? <Alert style={{ marginTop: 8 }} type="error" showIcon message={error} closable onClose={() => setError("")} /> : null}

      <Modal
        open={viewing !== null} onCancel={() => setViewing(null)} width={820} destroyOnHidden
        title={<ModalTitle icon={<EyeOutlined />}>{viewing ? <span>{viewing.code} <Tag color={KIND_COLOR[viewing.kind]} style={{ marginLeft: 6 }}>{KIND_LABEL[viewing.kind]}</Tag></span> : "Chi tiết phiếu"}</ModalTitle>}
        footer={(
          <Flex justify="flex-end" gap={8}>
            <Button onClick={() => setViewing(null)}>Đóng</Button>
            {viewing && viewing.status === "DRAFT" ? approveButton(viewing, "middle") : viewing ? statusTag(viewing) : null}
          </Flex>
        )}
      >
        {loadingDetail ? <Skeleton active /> : detailError ? <Alert type="error" showIcon message={detailError} /> : detail ? (
          <div>
            <Flex gap={24} wrap style={{ marginBottom: 12 }}>
              <div><Text type="secondary">Ngày</Text><div><Text strong>{formatDateOnlyVi(detail.date)}</Text></div></div>
              {detail.meta.map((item) => <div key={item.label}><Text type="secondary">{item.label}</Text><div><Text strong>{item.value}</Text></div></div>)}
            </Flex>
            {detail.rows.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Phiếu chưa có dòng nào." /> : (
              <Table className="assistant-minimal-table"
                size="small" pagination={false} scroll={{ x: "max-content" }} rowKey="__rowKey" dataSource={detail.rows.map((row, index) => ({ ...row, __rowKey: String(index) }))}
                columns={detail.columns.map((column) => ({
                  title: column.label, dataIndex: column.key, align: column.align,
                  render: (value: string | number | null) => (value === null || value === undefined || value === "" ? "—" : typeof value === "number" ? new Intl.NumberFormat("vi-VN").format(value) : value),
                }))}
              />
            )}
            {detail.totalAmount !== null ? <Flex justify="flex-end" style={{ marginTop: 12 }}><Text>Tổng tiền: <Text strong style={{ fontSize: 16 }}>{vnd(detail.totalAmount)}</Text></Text></Flex> : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
