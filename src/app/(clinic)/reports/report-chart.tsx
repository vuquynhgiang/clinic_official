"use client";

import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CLINIC_TIME_ZONE, formatDateOnlyVi } from "@/shared/clinic-date";
import type { ReportFieldInfo, ReportRunResult } from "./report-templates";

// Màu đi qua token trong globals.css (tự đổi theo giao diện sáng/tối).
const PALETTE = ["var(--primary)", "var(--secondary)", "var(--accent)", "var(--warning)", "var(--danger)", "var(--primary-dark)"];

function labelOf(value: string | number | null, kind: string, field?: ReportFieldInfo): string {
  if (value === null || value === undefined) return "—";
  if (kind === "date") return formatDateOnlyVi(String(value));
  if (kind === "datetime") return new Intl.DateTimeFormat("vi-VN", { timeZone: CLINIC_TIME_ZONE, dateStyle: "short" }).format(new Date(String(value)));
  if (kind === "enum") return field?.options?.find((option) => option.value === value)?.label ?? String(value);
  return String(value);
}

const tooltipStyle = { background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, color: "var(--ink)" };
const tick = { fill: "var(--muted)", fontSize: 12 };

export function ReportChart({ chart, axisField, height = 300 }: { chart: NonNullable<ReportRunResult["chart"]>; axisField?: ReportFieldInfo; height?: number }) {
  const data = chart.points.map((point) => ({ name: labelOf(point.label, chart.axis.kind, axisField), value: point.value ?? 0 }));
  if (data.length === 0) return null;
  const format = (value: unknown) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value));
  return (
    <div role="img" aria-label={`Biểu đồ ${chart.value.label} theo ${chart.axis.label}`} style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 320, height }}>
        {chart.type === "pie" ? (
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" outerRadius={Math.round(height * 0.37)} innerRadius={Math.round(height * 0.18)} stroke="var(--surface)" label={(entry) => String(entry.name)}>
              {data.map((_, index) => <Cell key={index} fill={PALETTE[index % PALETTE.length]} />)}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} formatter={(value) => [format(value), chart.value.label]} />
          </PieChart>
        ) : chart.type === "line" ? (
          <LineChart data={data} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
            <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
            <XAxis dataKey="name" tick={tick} stroke="var(--line)" />
            <YAxis tick={tick} stroke="var(--line)" tickFormatter={format} />
            <Tooltip contentStyle={tooltipStyle} formatter={(value) => [format(value), chart.value.label]} />
            <Line type="monotone" dataKey="value" stroke="var(--primary)" strokeWidth={2} dot={{ r: 3, fill: "var(--primary)" }} />
          </LineChart>
        ) : (
          <BarChart data={data} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
            <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="name" tick={tick} stroke="var(--line)" />
            <YAxis tick={tick} stroke="var(--line)" tickFormatter={format} />
            <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--muted-surface)" }} formatter={(value) => [format(value), chart.value.label]} />
            <Bar dataKey="value" fill="var(--primary)" radius={[6, 6, 0, 0]} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
