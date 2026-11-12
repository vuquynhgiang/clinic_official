"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/app/api-client";
import type { PatientSuggestion } from "@/server/clinical/application/patient-suggest";

export type SuggestionQuery = { name: string; birthDate: string; phone: string; nationalId: string; healthId: string; insuranceNumber: string };

/**
 * Gợi ý hồ sơ đang có gần giống khi gõ họ tên (và ngày sinh, SĐT, giấy tờ) lúc tạo bệnh nhân mới, hiện thành vài dòng chữ ngay dưới ô họ tên:
 * họ tên - giới tính - tuổi - số điện thoại. Chờ 300ms sau lần gõ cuối rồi gọi API. Bấm một dòng để mở hồ sơ đó thay vì tạo trùng.
 */
export function PatientSuggestions({ query, onPick, onDismiss }: { query: SuggestionQuery; onPick: (id: string) => void; onDismiss: () => void }) {
  const [items, setItems] = useState<PatientSuggestion[]>([]);
  const [forQuery, setForQuery] = useState("");
  const key = JSON.stringify(query);
  const enough = query.name.trim().length >= 2 || Boolean(query.nationalId || query.healthId || query.insuranceNumber) || query.phone.replace(/\D/g, "").length >= 8;

  useEffect(() => {
    if (!enough) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const params = new URLSearchParams();
      for (const [field, value] of Object.entries(query)) if (value.trim()) params.set(field, value.trim());
      const response = await apiFetch<{ items: PatientSuggestion[] }>(`/api/clinical/patients/suggest?${params.toString()}`);
      if (!cancelled && response.ok) { setItems(response.data.items); setForQuery(key); }
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
    // key đã gói toàn bộ query; query là object mới mỗi lần render nên không đưa vào deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enough]);

  const shown = enough && forQuery === key ? items : [];
  if (shown.length === 0) return null;
  return (
    <div role="region" aria-label="Hồ sơ có thể trùng" style={{ display: "grid", gap: 2, padding: "0 0 4px" }}>
      <span style={{ color: "var(--muted)", fontSize: 12 }}>
        Đã có hồ sơ giống, bấm để mở nếu đúng người · <a role="button" onClick={onDismiss}>Tạo mới, là người khác</a>
      </span>
      {shown.map((item) => (
        <a key={item.id} role="button" onClick={() => onPick(item.id)} style={{ color: "var(--ink)", fontSize: 14 }}>
          <strong>{item.fullName}</strong> - {item.gender}{item.ageYears !== null ? ` - ${item.ageYears} tuổi` : ""}{item.phone ? ` - ${item.phone}` : ""}
        </a>
      ))}
    </div>
  );
}
