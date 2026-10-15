"use client";

import { useEffect, useMemo, useState } from "react";
import { Collapse, Flex, Skeleton, Tag, Typography } from "antd";
import { bodySiteLabel, type BodySide, type BodySiteValue } from "@/shared/body-regions";
import { formatDateOnlyVi } from "@/shared/clinic-date";

const { Text } = Typography;

type HistoryVisit = { visitId: string; visitCode: string | null; visitDate: string; status: "DRAFT" | "CONFIRMED" | "CANCELLED"; diagnosis: string };
type HistoryItem = { regionCode: string; side: BodySide; label: string; count: number; lastVisitDate: string; daysSinceLast: number; visits: HistoryVisit[] };

const siteKey = (site: BodySiteValue) => `${site.regionCode}:${site.side}`;
const daysText = (days: number) => (days === 0 ? "hôm nay" : `${days} ngày trước`);

/**
 * Lịch sử theo vị trí cơ thể của một bệnh nhân: số lần, lần gần nhất, các lượt khám trước.
 * Chỉ hiển thị số liệu để bác sĩ tự đánh giá, không áp quy tắc giới hạn nào.
 * `excludeVisitId`: bỏ lượt khám đang sửa; `selected`: vị trí đang chọn trên form (được đánh dấu và đưa lên đầu).
 */
export function BodySiteHistory({ patientId, excludeVisitId, selected = [] }: { patientId: string | null; excludeVisitId?: string | null; selected?: BodySiteValue[] }) {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const requestKey = patientId ? `${patientId}|${excludeVisitId ?? ""}` : null;

  useEffect(() => {
    if (!patientId || !requestKey) return;
    const controller = new AbortController();
    const query = excludeVisitId ? `?excludeVisitId=${encodeURIComponent(excludeVisitId)}` : "";
    fetch(`/api/clinical/patients/${encodeURIComponent(patientId)}/body-sites${query}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as { items?: HistoryItem[]; error?: { message?: string } } | null;
        if (!response.ok || !body?.items) throw new Error(body?.error?.message ?? "Không thể tải lịch sử vị trí.");
        setItems(body.items); setError(""); setLoadedKey(requestKey);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setItems([]); setError(reason instanceof Error ? reason.message : "Không thể tải lịch sử vị trí."); setLoadedKey(requestKey);
      });
    return () => controller.abort();
  }, [patientId, excludeVisitId, requestKey]);

  const selectedKeys = useMemo(() => new Set(selected.map(siteKey)), [selected]);
  const ordered = useMemo(() => [...items].sort((a, b) => Number(selectedKeys.has(siteKey(b))) - Number(selectedKeys.has(siteKey(a)))), [items, selectedKeys]);

  if (!patientId) return <Text type="secondary" style={{ fontSize: 13 }}>Chọn bệnh nhân để xem lịch sử vị trí.</Text>;
  if (loadedKey !== requestKey) return <Skeleton active paragraph={{ rows: 1 }} title={false} />;
  if (error) return <Text type="danger" style={{ fontSize: 13 }}>{error}</Text>;
  if (ordered.length === 0) return <Text type="secondary" style={{ fontSize: 13 }}>Chưa có lịch sử vị trí trong các phiếu khám đã hoàn thành.</Text>;

  return (
    <Collapse
      size="small" ghost
      items={ordered.map((item) => ({
        key: siteKey(item),
        label: (
          <Flex gap={8} wrap align="center">
            <Text strong>{bodySiteLabel(item)}</Text>
            <Tag style={{ marginInlineEnd: 0 }}>{item.count} lần</Tag>
            <Text type="secondary" style={{ fontSize: 13 }}>gần nhất {formatDateOnlyVi(item.lastVisitDate)} ({daysText(item.daysSinceLast)})</Text>
            {selectedKeys.has(siteKey(item)) && <Tag color="processing" style={{ marginInlineEnd: 0 }}>Đang chọn</Tag>}
          </Flex>
        ),
        children: (
          <Flex vertical gap={4}>
            {item.visits.map((visit) => (
              <Flex key={visit.visitId} gap={8} wrap style={{ fontSize: 13 }}>
                <Text style={{ minWidth: 90 }}>{formatDateOnlyVi(visit.visitDate)}</Text>
                <Text type="secondary" style={{ minWidth: 110 }}>{visit.visitCode ?? "—"}</Text>
                <Text style={{ flex: 1, minWidth: 160 }}>{visit.diagnosis || <Text type="secondary">Chưa ghi chẩn đoán</Text>}</Text>
              </Flex>
            ))}
          </Flex>
        ),
      }))}
    />
  );
}
