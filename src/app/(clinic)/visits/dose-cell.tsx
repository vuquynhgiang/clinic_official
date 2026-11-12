"use client";

import { useState } from "react";
import { Button, Checkbox, InputNumber, Popover, Select, Space, Typography } from "antd";
import { DOSE_SLOTS, MEAL_RELATIONS, describeDose, type DoseSlot, type DoseSlotKey } from "@/shared/national-prescription";
import type { PageLine } from "./prescription-section";

const { Text } = Typography;
export type DosePatch = Partial<Pick<PageLine, "dosePerTime" | "timesPerDay" | "days" | "doseSchedule" | "mealRelation" | "asNeeded">>;

/** Soạn lịch uống theo buổi: ô nào có liều thì buổi đó được dùng; để trống là bỏ buổi. */
function ScheduleEditor({ initial, disabled, onSave }: { initial: DoseSlot[] | null; disabled: boolean; onSave: (slots: DoseSlot[] | null) => void }) {
  const [open, setOpen] = useState(false);
  const [doses, setDoses] = useState<Partial<Record<DoseSlotKey, number | null>>>({});
  const begin = () => setDoses(Object.fromEntries((initial ?? []).map((slot) => [slot.slot, slot.dose])));
  const slots = DOSE_SLOTS.flatMap((slot) => { const dose = doses[slot.key]; return dose && dose > 0 ? [{ slot: slot.key, dose }] : []; });
  return (
    <Popover
      trigger="click" open={open} onOpenChange={(next) => { if (next) begin(); setOpen(next); }} title="Liều từng buổi"
      content={(
        <div style={{ display: "grid", gap: 8, width: 230 }}>
          {DOSE_SLOTS.map((slot) => (
            <div key={slot.key} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span>{slot.label}</span>
              <InputNumber variant="underlined" min={0.01} precision={2} style={{ width: 90 }} placeholder="Liều" value={doses[slot.key] ?? null} onChange={(value) => setDoses((previous) => ({ ...previous, [slot.key]: value }))} aria-label={`Liều buổi ${slot.label.toLowerCase()}`} />
            </div>
          ))}
          <Space style={{ justifyContent: "flex-end" }}>
            {initial && initial.length > 0 && <Button size="small" onClick={() => { onSave(null); setOpen(false); }}>Về liều đều</Button>}
            <Button size="small" type="primary" disabled={slots.length === 0} onClick={() => { onSave(slots); setOpen(false); }}>Lưu</Button>
          </Space>
        </div>
      )}
    >
      <a role="button" aria-disabled={disabled} style={disabled ? { pointerEvents: "none", opacity: 0.5 } : undefined}>{initial && initial.length > 0 ? "Sửa lịch" : "Chia theo buổi"}</a>
    </Popover>
  );
}

/**
 * Ô "Liều dùng" của dòng toa. Liều đều: liều × lần × ngày. Liều không đều: "Chia theo buổi" (sáng/trưa/chiều/tối mỗi buổi một liều) × ngày.
 * Kèm quan hệ với bữa ăn và "khi cần". Mỗi thay đổi gọi `onChange` với phần thay đổi; số lượng tự tính ở nơi gọi.
 */
export function DoseCell({ line, editing, busy, onChange }: { line: PageLine; editing: boolean; busy: boolean; onChange: (patch: DosePatch) => void }) {
  const hasSchedule = Boolean(line.doseSchedule && line.doseSchedule.length > 0);
  if (!editing) return <Text>{describeDose(line, line.unit, null) || "—"}</Text>;
  const number = (key: "dosePerTime" | "timesPerDay" | "days", placeholder: string, precision: number) => (
    <InputNumber key={`${line.id}-${key}-${line[key] ?? ""}`} variant="underlined" min={precision ? 0.01 : 1} precision={precision} placeholder={placeholder} defaultValue={line[key] ?? undefined} disabled={busy} style={{ width: 62 }} aria-label={`${placeholder} ${line.medicineName}`}
      onBlur={(event) => { const raw = event.target.value.trim().replace(",", "."); const value = raw === "" ? null : Number(raw); if (value !== line[key] && (value === null || value > 0)) onChange({ [key]: value }); }} />
  );
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <Space size={4} wrap>
        {hasSchedule
          ? <Text style={{ fontSize: 13 }}>{describeDose({ doseSchedule: line.doseSchedule }, line.unit, null).replace(/^Dùng /, "")}</Text>
          : <>{number("dosePerTime", "Liều", 2)}<Text type="secondary">×</Text>{number("timesPerDay", "Lần", 0)}</>}
        <Text type="secondary">×</Text>{number("days", "Ngày", 0)}
      </Space>
      <Space size={8} wrap style={{ fontSize: 12 }}>
        <Select
          size="small" variant="underlined" allowClear placeholder="Trước/sau ăn" style={{ width: 130 }} disabled={busy} value={line.mealRelation ?? undefined} aria-label={`Quan hệ bữa ăn ${line.medicineName}`}
          options={MEAL_RELATIONS.map((item) => ({ value: item.key, label: item.label }))} onChange={(value) => onChange({ mealRelation: value ?? null })}
        />
        <ScheduleEditor initial={line.doseSchedule} disabled={busy} onSave={(slots) => onChange(slots ? { doseSchedule: slots } : { doseSchedule: null })} />
        <Checkbox checked={line.asNeeded} disabled={busy} onChange={(event) => onChange({ asNeeded: event.target.checked })}>Khi cần</Checkbox>
      </Space>
    </div>
  );
}
