"use client";

import { AutoComplete, Button, Input, Typography } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import { useEffect, useRef, useState } from "react";
import { formatDateOnlyVi } from "@/shared/clinic-date";
import type { NationalDrugView } from "@/server/medicine/application/national-drug-service";

const { Text } = Typography;

/** Ô tra danh mục thuốc dùng chung (Cục QLD): gõ tên, hoạt chất hoặc số đăng ký rồi chọn để điền sẵn form thuốc. */
export function NationalDrugSearch({ onPick }: { onPick: (drug: NationalDrugView) => void }) {
  const [text, setText] = useState("");
  const [items, setItems] = useState<NationalDrugView[]>([]);
  const [loading, setLoading] = useState(false);
  const requestRef = useRef(0);

  useEffect(() => {
    const query = text.trim();
    const requestId = ++requestRef.current;
    if (query.length < 2) return; // danh sách hiển thị tự rỗng (xem `visible`)
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/catalogs/national-drugs?search=${encodeURIComponent(query)}&limit=20`);
        const body = await response.json() as { items?: NationalDrugView[] };
        if (requestId === requestRef.current) setItems(response.ok ? body.items ?? [] : []);
      } catch { if (requestId === requestRef.current) setItems([]); }
      finally { if (requestId === requestRef.current) setLoading(false); }
    }, 250);
    return () => clearTimeout(timer);
  }, [text]);

  const visible = text.trim().length >= 2 ? items : [];

  return (
    <AutoComplete
      value={text}
      onChange={setText}
      onSelect={(id: string) => { const drug = visible.find((item) => item.id === id); if (drug) { onPick(drug); setText(""); setItems([]); } }}
      options={visible.map((drug) => ({
        value: drug.id,
        label: (
          <span className="cell-stack">
            <span>{drug.name}{drug.strength ? ` · ${drug.strength}` : ""}{drug.withdrawn ? " · đã rút SĐK" : drug.expired ? " · SĐK hết hạn" : ""}</span>
            <Text type="secondary" style={{ fontSize: 12 }}>SĐK {drug.registrationNumber ?? "—"}{drug.activeIngredient ? ` · ${drug.activeIngredient}` : ""}{drug.packaging ? ` · ${drug.packaging}` : ""}</Text>
          </span>
        ),
      }))}
      notFoundContent={text.trim().length >= 2 && !loading ? "Không tìm thấy trong danh mục quốc gia" : null}
      popupMatchSelectWidth={520}
    >
      <Input prefix={<SearchOutlined />} placeholder="Tên thuốc, hoạt chất hoặc số đăng ký" allowClear />
    </AutoComplete>
  );
}

/** Thông tin tham khảo của thuốc chuẩn đã liên kết (dòng chữ muted, không chép vào thuốc của phòng khám). */
export function NationalDrugInfo({ drug, onUnlink }: { drug: NationalDrugView; onUnlink?: () => void }) {
  const company = (name: string | null, country: string | null) => (name ? `${name}${country ? ` (${country})` : ""}` : null);
  const lines = [
    `Liên kết danh mục quốc gia: SĐK ${drug.registrationNumber ?? "—"}${drug.decisionNumber ? ` · QĐ ${drug.decisionNumber}` : ""}`,
    drug.packaging && `Quy cách: ${drug.packaging}`,
    company(drug.registrantCompany, drug.registrantCountry) && `Công ty đăng ký: ${company(drug.registrantCompany, drug.registrantCountry)}`,
    company(drug.manufacturerCompany, drug.manufacturerCountry) && `Công ty sản xuất: ${company(drug.manufacturerCompany, drug.manufacturerCountry)}`,
    drug.expiresOn && `Hiệu lực SĐK đến ${formatDateOnlyVi(drug.expiresOn)}${drug.expired ? " (đã hết hạn)" : ""}`,
    drug.withdrawn && "Số đăng ký đã bị rút.",
  ].filter(Boolean) as string[];
  return (
    <div style={{ marginTop: 4 }}>
      {lines.map((line) => <Text key={line} type="secondary" style={{ display: "block", fontSize: 12 }}>{line}</Text>)}
      {onUnlink && <Button type="link" size="small" style={{ padding: 0, height: "auto", fontSize: 12 }} onClick={onUnlink}>Gỡ liên kết</Button>}
    </div>
  );
}
