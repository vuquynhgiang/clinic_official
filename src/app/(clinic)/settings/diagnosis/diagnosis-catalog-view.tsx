"use client";

import { useMemo, useRef, useState } from "react";
import { Alert, App, Button, Switch, Tabs, Tag } from "antd";
import { UploadOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch, fetchWithRefresh } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { useStickyOffset } from "@/app/components/use-sticky-offset";
import { usePageSearch, type SearchConfig } from "@/app/components/page-search/search-store";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import type { IcdImportResult, IcdSearchItem, IcdSummary, TreatmentFormView } from "@/server/clinical/application/diagnosis-catalog";

/** Danh mục chung cho đơn thuốc quốc gia: hình thức điều trị (bật tắt từng mã) và ICD-10 (chương, tìm mã bệnh, nhập file CSV). */
/** `platformManaged`: database dùng chung, danh mục mã bệnh dùng chung cho mọi phòng khám, chỉ quản trị hệ thống cập nhật (ẩn nút nhập). */
export function DiagnosisCatalogView({ initialForms, initialSummary, platformManaged = false }: { initialForms: TreatmentFormView[]; initialSummary: IcdSummary; platformManaged?: boolean }) {
  const { message } = App.useApp();
  const locked = useWriteLocked("catalog.manage", useSubscriptionReadOnly());
  const [forms, setForms] = useState(initialForms);
  const [summary, setSummary] = useState(initialSummary);
  const [tab, setTab] = useState<"forms" | "icd">("forms");
  const [query, setQuery] = useState("");
  const [formQuery, setFormQuery] = useState("");
  const [formActive, setFormActive] = useState<"all" | "active" | "inactive">("all");
  const [results, setResults] = useState<IcdSearchItem[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<IcdImportResult | null>(null);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const headerOffset = useStickyOffset(".settings-top");

  async function toggle(form: TreatmentFormView, active: boolean) {
    const response = await apiFetch<{ item: TreatmentFormView }>(`/api/catalogs/treatment-forms/${form.code}`, { method: "PATCH", body: { active } });
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể cập nhật hình thức điều trị.")); return; }
    setForms((previous) => previous.map((item) => item.code === form.code ? response.data.item : item));
  }

  async function search(text: string) {
    setQuery(text);
    if (!text.trim()) { setResults(null); return; }
    const response = await apiFetch<{ items: IcdSearchItem[] }>(`/api/catalogs/icd10?search=${encodeURIComponent(text)}&limit=30`);
    if (response.ok) setResults(response.data.items);
  }

  async function importFile(file: File) {
    setImporting(true); setError(""); setReport(null);
    const form = new FormData();
    form.append("file", file);
    const response = await fetchWithRefresh("/api/catalogs/icd10/import", { method: "POST", body: form });
    setImporting(false);
    if (input.current) input.current.value = "";
    const body = await response.json().catch(() => null);
    if (!response.ok) { setError(body?.error?.message ?? "Không thể nhập danh mục mã bệnh."); return; }
    setReport(body.item as IcdImportResult);
    message.success("Đã nhập danh mục mã bệnh.");
    const refreshed = await fetch("/api/catalogs/icd10/summary").catch(() => null);
    if (refreshed?.ok) setSummary(await refreshed.json()); else window.location.reload();
  }

  // Ô tìm kiếm chung (icon cạnh chuông) đổi theo tab đang mở: tab Hình thức lọc tại chỗ, tab ICD-10 gọi API tìm mã.
  const searchConfig = useMemo<SearchConfig>((): SearchConfig => tab === "forms" ? {
    placeholder: "Mã hoặc tên hình thức điều trị",
    groups: [{ key: "active", options: [{ value: "active", label: "Đang dùng" }, { value: "inactive", label: "Không dùng" }] }],
    state: { query: formQuery, filters: { active: formActive === "all" ? [] : [formActive] } as Record<string, string[]> },
    onChange: (next) => { const picked = next.filters.active ?? []; setFormQuery(next.query); setFormActive(picked.length === 1 ? (picked[0] as "active" | "inactive") : "all"); },
  } : {
    placeholder: "Mã hoặc tên bệnh ICD-10",
    groups: [],
    state: { query, filters: {} },
    onChange: (next) => void search(next.query),
  }, [tab, formQuery, formActive, query]);
  usePageSearch(searchConfig);

  const visibleForms = forms.filter((form) => {
    const text = formQuery.trim().toLowerCase();
    return (!text || form.code.toLowerCase().includes(text) || form.name.toLowerCase().includes(text))
      && (formActive === "all" || (formActive === "active") === form.active);
  });

  const formsPanel = (
    <ClinicTable<TreatmentFormView>
      rowKey="code" dataSource={visibleForms} pagination={false} sticky={{ offsetHeader: headerOffset }} locale={{ emptyText: "Không có hình thức điều trị phù hợp." }}
      columns={[
        { title: "Mã", dataIndex: "code", width: 80 },
        { title: "Hình thức điều trị", dataIndex: "name" },
        { title: "Ghi chú", dataIndex: "note", render: (value: string | null) => <span style={{ color: "var(--muted)" }}>{value ?? "—"}</span> },
        { title: "Đang dùng", dataIndex: "active", width: 110, align: "center", render: (_value, form) => <Switch checked={form.active} disabled={locked} title={locked ? READ_ONLY_HINT : undefined} aria-label={`Dùng hình thức ${form.name}`} onChange={(checked) => void toggle(form, checked)} /> },
      ]}
    />
  );

  const icdPanel = (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 8 }}>
        <span style={{ color: "var(--muted)", fontSize: 13 }}>
          {summary.total === 0 ? (platformManaged ? "Chưa có mã bệnh nào. Danh mục mã bệnh dùng chung do quản trị hệ thống cập nhật; bác sĩ vẫn nhập tay được mã đúng dạng ICD-10." : "Chưa có mã bệnh nào. Nhập file CSV danh mục mã bệnh để chọn được chẩn đoán trên phiếu khám (bác sĩ vẫn nhập tay được mã đúng dạng ICD-10).") : <>Đã có <strong style={{ color: "var(--ink)" }}>{summary.total.toLocaleString("vi-VN")}</strong> mã bệnh{summary.unassigned > 0 ? `, ${summary.unassigned} mã chưa thuộc chương nào` : ""}.{platformManaged ? " Danh mục dùng chung, do quản trị hệ thống cập nhật." : ""}</>}
        </span>
        {!platformManaged && <span>
          <input ref={input} type="file" accept=".csv,text/csv" hidden style={{ display: "none" }} onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); }} />
          <Button icon={<UploadOutlined />} loading={importing} disabled={locked} title={locked ? READ_ONLY_HINT : "File CSV UTF-8 có cột Mã và Tên bệnh"} onClick={() => input.current?.click()}>Nhập file CSV</Button>
        </span>}
      </div>
      {report && (
        <Alert
          type={report.skipped > 0 ? "warning" : "success"} showIcon style={{ marginBottom: 8 }}
          title={`Đã nhập ${(report.added + report.updated).toLocaleString("vi-VN")} mã (mới ${report.added.toLocaleString("vi-VN")}, cập nhật ${report.updated.toLocaleString("vi-VN")}), bỏ qua ${report.skipped} dòng.`}
          description={report.errors.length > 0 ? <div>{report.errors.map((line) => <div key={line}>{line}</div>)}</div> : undefined}
        />
      )}
      {results !== null ? (
        <ClinicTable<IcdSearchItem> rowKey="code" dataSource={results} pagination={false} sticky={{ offsetHeader: headerOffset }} locale={{ emptyText: "Không có mã bệnh phù hợp." }} columns={[{ title: "Mã", dataIndex: "code", width: 100 }, { title: "Tên bệnh", dataIndex: "name" }]} />
      ) : (
        <ClinicTable<IcdSummary["chapters"][number]>
          rowKey="chapter" dataSource={summary.chapters} pagination={false} sticky={{ offsetHeader: headerOffset }}
          columns={[
            { title: "Chương", dataIndex: "chapter", width: 90 },
            { title: "Dải mã", dataIndex: "rangeCode", width: 120 },
            { title: "Tên chương", dataIndex: "name" },
            { title: "Số mã đã nhập", dataIndex: "count", width: 140, align: "right", render: (value: number) => value > 0 ? value.toLocaleString("vi-VN") : <Tag style={{ marginInlineEnd: 0 }}>Chưa có</Tag> },
          ]}
        />
      )}
    </div>
  );

  return (
    <div style={{ display: "grid", gap: 8 }}>
      {error && <Alert type="error" showIcon closable title={error} onClose={() => setError("")} />}

      <Tabs
        className="catalog-subtabs" activeKey={tab} onChange={(key) => setTab(key as "forms" | "icd")}
        items={[{ key: "forms", label: "Hình thức điều trị", children: formsPanel }, { key: "icd", label: "Mã bệnh ICD-10", children: icdPanel }]}
      />
      <style>{`.catalog-subtabs > .ant-tabs-nav .ant-tabs-nav-wrap { justify-content: flex-end; }`}</style>
    </div>
  );
}
