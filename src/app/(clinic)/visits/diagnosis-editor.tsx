"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Input, Select, Spin, Tag } from "antd";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { fetchWithRefresh } from "@/app/api-client";

export type DiagnosisItem = { icdCode: string; icdName: string; conclusion: string };
type IcdOption = { code: string; name: string };
const MAX = 20;

/** Ô chọn một mã ICD-10: gõ mã (vd "J00", "j0") hoặc tên bệnh (vd "viêm họng") để tìm trong danh mục, chọn là điền cả mã và tên. */
function IcdSelect({ value, onChange, takenCodes, label }: { value: DiagnosisItem; onChange: (next: IcdOption) => void; takenCodes: string[]; label: string }) {
  const [options, setOptions] = useState<IcdOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState("");
  const request = useRef(0);

  useEffect(() => {
    const query = text.trim();
    const id = ++request.current;
    if (!query) return;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetchWithRefresh(`/api/catalogs/icd10?search=${encodeURIComponent(query)}&limit=30`);
        const items = response.ok ? ((await response.json()).items ?? []) as IcdOption[] : [];
        if (id === request.current) setOptions(items);
      } catch { if (id === request.current) setOptions([]); }
      finally { if (id === request.current) setLoading(false); }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [text]);

  const shown = text.trim() ? options : [];
  return (
    <Select
      showSearch labelInValue variant="borderless" style={{ width: "100%" }} placeholder="Tìm mã hoặc tên bệnh ICD-10" aria-label={label}
      value={value.icdCode ? { value: value.icdCode, label: value.icdName ? `${value.icdCode} - ${value.icdName}` : value.icdCode } : undefined}
      filterOption={false} onSearch={setText} searchValue={text}
      onChange={(selected) => {
        const picked = options.find((option) => option.code === selected?.value);
        if (picked) onChange(picked);
        setText("");
      }}
      notFoundContent={loading ? <Spin size="small" /> : text.trim() ? "Không có mã phù hợp trong danh mục ICD-10." : "Gõ mã (vd J00) hoặc tên bệnh."}
      options={shown.map((option) => ({ value: option.code, label: `${option.code} - ${option.name}`, disabled: option.code !== value.icdCode && takenCodes.includes(option.code) }))}
      popupMatchSelectWidth={false} styles={{ popup: { root: { minWidth: 420, maxWidth: 640 } } }}
    />
  );
}

/**
 * Chẩn đoán theo ICD-10 của một lần khám: nhiều dòng, dòng đầu là chẩn đoán chính. Mỗi dòng chọn từ danh mục ICD-10 bằng ô tìm theo mã
 * hoặc tên bệnh (mã và tên luôn lấy đúng theo danh mục), kèm kết luận riêng của dòng. Mã đã chọn ở dòng khác thì không chọn lại được.
 */
export function DiagnosisEditor({ value, onChange, editing }: { value: DiagnosisItem[]; onChange: (next: DiagnosisItem[]) => void; editing: boolean }) {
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
  const taken = value.map((item) => item.icdCode).filter(Boolean);
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {value.map((item, index) => (
        <div key={index} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.6fr) minmax(0, 1fr) auto", gap: 8, alignItems: "start" }}>
          <IcdSelect value={item} takenCodes={taken} label={`Chẩn đoán ICD-10 dòng ${index + 1}`} onChange={(picked) => update(index, { icdCode: picked.code, icdName: picked.name })} />
          <Input variant="borderless" value={item.conclusion} maxLength={2000} placeholder="Kết luận" aria-label={`Kết luận dòng ${index + 1}`} onChange={(event) => update(index, { conclusion: event.target.value })} />
          <Button type="text" danger icon={<DeleteOutlined />} aria-label={`Bỏ chẩn đoán dòng ${index + 1}`} onClick={() => onChange(value.filter((_item, position) => position !== index))} />
        </div>
      ))}
      <div>
        <Button icon={<PlusOutlined />} disabled={value.length >= MAX} onClick={() => onChange([...value, { icdCode: "", icdName: "", conclusion: "" }])}>Thêm chẩn đoán</Button>
        {value.length > 0 && <span style={{ color: "var(--muted)", fontSize: 12, marginLeft: 8 }}>Dòng đầu là chẩn đoán chính.</span>}
      </div>
    </div>
  );
}
