"use client";

import { useRef, useState } from "react";
import { AutoComplete, Button, Input, Tag } from "antd";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";

export type DiagnosisItem = { icdCode: string; icdName: string; conclusion: string };
type Option = { value: string; label: string; name: string };
const MAX = 20;
const CODE_PATTERN = /^[A-Z]\d{2}(\.\d{1,2})?$/;
const normalize = (value: string) => value.replace(/\s+/g, "").toUpperCase();

/**
 * Chẩn đoán theo ICD-10 của một lần khám: nhiều dòng, dòng đầu là chẩn đoán chính. Gõ mã hoặc tên bệnh để chọn từ danh mục (tên tự điền);
 * chưa có danh mục thì vẫn nhập tay được mã đúng dạng ICD-10 kèm tên bệnh.
 */
export function DiagnosisEditor({ value, onChange, editing }: { value: DiagnosisItem[]; onChange: (next: DiagnosisItem[]) => void; editing: boolean }) {
  const [options, setOptions] = useState<Option[]>([]);
  const request = useRef(0);

  async function search(text: string) {
    const id = ++request.current;
    if (!text.trim()) { setOptions([]); return; }
    const response = await fetchWithRefresh(`/api/catalogs/icd10?search=${encodeURIComponent(text)}&limit=15`).catch(() => null);
    if (!response?.ok || id !== request.current) return;
    const items = ((await response.json()).items ?? []) as Array<{ code: string; name: string }>;
    setOptions(items.map((item) => ({ value: item.code, label: `${item.code} - ${item.name}`, name: item.name })));
  }
  const update = (index: number, patch: Partial<DiagnosisItem>) => onChange(value.map((item, position) => position === index ? { ...item, ...patch } : item));

  if (!editing) {
    if (value.length === 0) return <span className="vp-empty">—</span>;
    return (
      <div style={{ display: "grid", gap: 6 }}>
        {value.map((item, index) => (
          <div key={item.icdCode}>
            <Tag color={index === 0 ? "processing" : "default"} style={{ marginInlineEnd: 6 }}>{item.icdCode}</Tag><strong>{item.icdName}</strong>{index === 0 && <span style={{ color: "var(--muted)", fontSize: 12 }}> (chính)</span>}
            {item.conclusion && <div style={{ color: "var(--muted)", fontSize: 13, whiteSpace: "pre-wrap" }}>{item.conclusion}</div>}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {value.map((item, index) => {
        const code = normalize(item.icdCode);
        return (
          <div key={index} style={{ display: "grid", gridTemplateColumns: "150px minmax(0, 1.4fr) minmax(0, 1fr) auto", gap: 8, alignItems: "start" }}>
            <AutoComplete
              value={item.icdCode} options={options} placeholder="Mã ICD-10" status={item.icdCode && !CODE_PATTERN.test(code) ? "error" : undefined} aria-label={`Mã ICD-10 dòng ${index + 1}`}
              onSearch={(text) => { update(index, { icdCode: text.toUpperCase() }); void search(text); }}
              onSelect={(selected, option) => update(index, { icdCode: selected, icdName: (option as Option).name })}
              onBlur={() => update(index, { icdCode: code })}
            />
            <Input variant="borderless" value={item.icdName} maxLength={500} placeholder="Tên bệnh" aria-label={`Tên bệnh dòng ${index + 1}`} onChange={(event) => update(index, { icdName: event.target.value })} />
            <Input variant="borderless" value={item.conclusion} maxLength={2000} placeholder="Kết luận" aria-label={`Kết luận dòng ${index + 1}`} onChange={(event) => update(index, { conclusion: event.target.value })} />
            <Button type="text" danger icon={<DeleteOutlined />} aria-label={`Bỏ chẩn đoán dòng ${index + 1}`} onClick={() => onChange(value.filter((_item, position) => position !== index))} />
          </div>
        );
      })}
      <div>
        <Button icon={<PlusOutlined />} disabled={value.length >= MAX} onClick={() => onChange([...value, { icdCode: "", icdName: "", conclusion: "" }])}>Thêm chẩn đoán</Button>
        {value.length > 0 && <span style={{ color: "var(--muted)", fontSize: 12, marginLeft: 8 }}>Dòng đầu là chẩn đoán chính.</span>}
      </div>
    </div>
  );
}
