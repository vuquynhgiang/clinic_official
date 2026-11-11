"use client";

import { Button, Input, Select, Space } from "antd";
import { ArrowDownOutlined, ArrowUpOutlined, CloseOutlined } from "@ant-design/icons";
import { PRINT_DOCS, SIGNERS, type PrintDocType, type PrintSigner, type SignerKey } from "@/shared/print-templates";

const move = <T,>(list: T[], index: number, delta: number): T[] => {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
};

/** Danh sách người ký cuối phiếu của một loại phiếu: đổi chức danh in, thứ tự, thêm bớt (tối đa 4). Dùng ở mẫu in và ở cấu hình riêng của dịch vụ. */
export function SignersEditor({ docType, value, onChange, locked }: { docType: PrintDocType; value: PrintSigner[]; onChange: (signers: PrintSigner[]) => void; locked: boolean }) {
  const allowed = PRINT_DOCS[docType].signers;
  const unused = (Object.keys(SIGNERS) as SignerKey[]).filter((key) => allowed.includes(key) && !value.some((signer) => signer.key === key));
  return (
    <div>
      {value.length === 0 && <div style={{ color: "var(--muted)", fontSize: 13 }}>Chưa có người ký: phiếu không in khối chữ ký.</div>}
      <div style={{ display: "grid", gap: 8 }}>
        {value.map((signer, index) => (
          <div key={signer.key} style={{ display: "grid", gridTemplateColumns: "150px minmax(0, 1fr) auto", gap: 6, alignItems: "center" }}>
            <div><div>{SIGNERS[signer.key].label}</div><div style={{ color: "var(--muted)", fontSize: 11 }}>{SIGNERS[signer.key].hint}</div></div>
            <Input value={signer.label} maxLength={60} disabled={locked} aria-label={`Chức danh in cho ${SIGNERS[signer.key].label}`} onChange={(event) => onChange(value.map((item, position) => position === index ? { ...item, label: event.target.value } : item))} />
            <Space size={0}>
              <Button size="small" type="text" icon={<ArrowUpOutlined />} aria-label="Đưa người ký lên" disabled={locked || index === 0} onClick={() => onChange(move(value, index, -1))} />
              <Button size="small" type="text" icon={<ArrowDownOutlined />} aria-label="Đưa người ký xuống" disabled={locked || index === value.length - 1} onClick={() => onChange(move(value, index, 1))} />
              <Button size="small" type="text" danger icon={<CloseOutlined />} aria-label="Bỏ người ký" disabled={locked} onClick={() => onChange(value.filter((_item, position) => position !== index))} />
            </Space>
          </div>
        ))}
      </div>
      {unused.length > 0 && value.length < 4 && !locked && (
        <Select<SignerKey> style={{ marginTop: 8, minWidth: 220 }} placeholder="Thêm người ký" value={null} onChange={(key) => onChange([...value, { key, label: SIGNERS[key].label }])} options={unused.map((key) => ({ value: key, label: SIGNERS[key].label }))} />
      )}
    </div>
  );
}
