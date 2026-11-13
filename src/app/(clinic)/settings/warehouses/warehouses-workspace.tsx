"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { App, Alert, Button, Form, Input, InputNumber, Modal, Select, Switch, Tabs, Tag, Tooltip, Tree, Typography, type TableColumnsType, type TreeDataNode } from "antd";
import { EditOutlined, PlusOutlined, StopOutlined, CheckCircleOutlined } from "@ant-design/icons";
import { apiErrorMessage, apiFetch } from "@/app/api-client";
import { ClinicTable } from "@/app/components/clinic-table";
import { ModalTitle } from "@/app/components/modal-title";
import { Note } from "@/app/components/note";
import { STD_FORM_PROPS } from "@/app/components/std-form";
import { useWriteLocked } from "@/app/components/permissions";
import { READ_ONLY_HINT, useSubscriptionReadOnly } from "@/app/components/subscription-read-only";
import { CHILD_KIND, CONDITION_INFO, MAX_HUMIDITY_PCT, NODE_LABEL, ZONE_INFO, ZONE_TYPES, zoneCondition, type NodeKind, type ZoneType } from "@/shared/storage-rules";

const { Text } = Typography;
type Branch = { id: string; code: string; name: string; active: boolean };
type Warehouse = { id: string; branchId: string; code: string; name: string; active: boolean };
type Node = { id: string; parentId: string | null; kind: NodeKind; code: string; name: string | null; zoneType: ZoneType | null; active: boolean };
type Position = { id: string; code: string; levelNodeId: string | null; positionCode: string | null; active: boolean; qtyOnHand: number };
type Tree = { nodes: Node[]; positions: Position[] };
type Climate = { id: string; measuredAt: string; zone: { id: string; code: string; zoneType: ZoneType | null } | null; temperatureC: number | null; humidityPct: number | null; note: string | null; temperatureOk: boolean | null; humidityOk: boolean | null };
type NodeTarget = { mode: "create"; parent: Node | null } | { mode: "edit"; node: Node };

const zoneOptions = ZONE_TYPES.map((type) => ({ value: type, label: `${ZONE_INFO[type].label} · ${ZONE_INFO[type].hint}` }));
const formatTime = (iso: string) => new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });

export function WarehousesWorkspace({ branches, initialWarehouses }: { branches: Branch[]; initialWarehouses: Warehouse[] }) {
  const { message } = App.useApp();
  const locked = useWriteLocked("org.manage", useSubscriptionReadOnly());
  const [warehouses, setWarehouses] = useState(initialWarehouses);
  const [branchId, setBranchId] = useState<string | undefined>(branches[0]?.id);
  const shown = useMemo(() => warehouses.filter((warehouse) => !branchId || warehouse.branchId === branchId), [warehouses, branchId]);
  const [warehouseId, setWarehouseId] = useState<string | undefined>(initialWarehouses.find((warehouse) => warehouse.branchId === branches[0]?.id)?.id);
  const current = shown.find((warehouse) => warehouse.id === warehouseId) ?? shown[0];
  const [tree, setTree] = useState<Tree>({ nodes: [], positions: [] });
  const [climate, setClimate] = useState<Climate[]>([]);

  const [whForm] = Form.useForm<{ name: string; code?: string; active?: boolean }>();
  const [whEditing, setWhEditing] = useState<Warehouse | "new" | null>(null);
  const [nodeForm] = Form.useForm<{ code?: string; name?: string; zoneType?: ZoneType; active?: boolean }>();
  const [nodeTarget, setNodeTarget] = useState<NodeTarget | null>(null);
  const [climateForm] = Form.useForm<{ zoneId?: string; temperatureC?: number | null; humidityPct?: number | null; note?: string }>();
  const [climateOpen, setClimateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadWarehouses = useCallback(async () => {
    const response = await apiFetch<{ items: Warehouse[] }>("/api/settings/warehouses");
    if (response.ok) setWarehouses(response.data.items);
  }, []);
  const loadTree = useCallback((id: string) => Promise.all([apiFetch<Tree>(`/api/settings/warehouses/${id}`), apiFetch<{ items: Climate[] }>(`/api/settings/warehouses/${id}/climate`)]).then(([treeResponse, climateResponse]) => {
    if (treeResponse.ok) setTree({ nodes: treeResponse.data.nodes, positions: treeResponse.data.positions });
    if (climateResponse.ok) setClimate(climateResponse.data.items);
  }), []);
  const currentId = current?.id;
  useEffect(() => { if (currentId) void loadTree(currentId); }, [currentId, loadTree]);

  const zones = tree.nodes.filter((node) => node.kind === "ZONE" && node.active);

  // --- Kho ---
  function openWarehouse(target: Warehouse | "new") {
    setError(""); setWhEditing(target); whForm.resetFields();
    whForm.setFieldsValue(target === "new" ? {} : { name: target.name, code: target.code, active: target.active });
  }
  async function submitWarehouse() {
    const values = await whForm.validateFields();
    setSaving(true); setError("");
    const response = whEditing === "new"
      ? await apiFetch<{ item: Warehouse }>("/api/settings/warehouses", { method: "POST", body: { branchId, name: values.name, ...(values.code ? { code: values.code } : {}) } })
      : await apiFetch(`/api/settings/warehouses/${(whEditing as Warehouse).id}`, { method: "PATCH", body: { name: values.name, active: values.active } });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể lưu kho.")); return; }
    setWhEditing(null); message.success("Đã lưu kho."); await loadWarehouses();
    if (whEditing === "new") setWarehouseId((response.data as { item: Warehouse }).item.id);
  }

  // --- Nút cây ---
  function openNode(target: NodeTarget) {
    setError(""); setNodeTarget(target); nodeForm.resetFields();
    nodeForm.setFieldsValue(target.mode === "edit" ? { name: target.node.name ?? "", zoneType: target.node.zoneType ?? undefined, active: target.node.active } : { zoneType: "GENERAL" });
  }
  async function submitNode() {
    if (!nodeTarget || !current) return;
    const values = await nodeForm.validateFields();
    setSaving(true); setError("");
    const response = nodeTarget.mode === "create"
      ? await apiFetch(`/api/settings/warehouses/${current.id}/nodes`, { method: "POST", body: { parentId: nodeTarget.parent?.id ?? null, ...(values.code ? { code: values.code } : {}), name: values.name ?? "", ...(nodeTarget.parent ? {} : { zoneType: values.zoneType }) } })
      : await apiFetch(`/api/settings/warehouses/${current.id}/nodes/${nodeTarget.node.id}`, { method: "PATCH", body: { name: values.name ?? "", active: values.active, ...(nodeTarget.node.kind === "ZONE" ? { zoneType: values.zoneType } : {}) } });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể lưu.")); return; }
    setNodeTarget(null); message.success("Đã lưu."); await loadTree(current.id);
  }
  async function togglePosition(position: Position) {
    if (!current) return;
    const response = await apiFetch(`/api/settings/warehouses/${current.id}/positions/${position.id}`, { method: "PATCH", body: { active: !position.active } });
    if (!response.ok) { message.error(apiErrorMessage(response, "Không thể đổi trạng thái vị trí.")); return; }
    await loadTree(current.id);
  }

  // --- Nhật ký ---
  async function submitClimate() {
    if (!current) return;
    const values = await climateForm.validateFields();
    setSaving(true); setError("");
    const response = await apiFetch(`/api/settings/warehouses/${current.id}/climate`, { method: "POST", body: { zoneId: values.zoneId ?? null, temperatureC: values.temperatureC ?? null, humidityPct: values.humidityPct ?? null, note: values.note ?? "" } });
    setSaving(false);
    if (!response.ok) { setError(apiErrorMessage(response, "Không thể ghi nhật ký.")); return; }
    setClimateOpen(false); message.success("Đã ghi nhật ký."); await loadTree(current.id);
  }

  const iconButton = (title: string, icon: React.ReactNode, onClick: () => void) => (
    <Tooltip title={locked ? READ_ONLY_HINT : title}><Button type="text" size="small" icon={icon} disabled={locked} aria-label={title} onClick={(event) => { event.stopPropagation(); onClick(); }} /></Tooltip>
  );

  const treeData = useMemo<TreeDataNode[]>(() => {
    const build = (parentId: string | null): TreeDataNode[] => tree.nodes.filter((node) => node.parentId === parentId).map((node) => {
      const childKind = CHILD_KIND[node.kind];
      const positions = node.kind === "LEVEL" ? tree.positions.filter((position) => position.levelNodeId === node.id) : [];
      return {
        key: node.id,
        title: (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, opacity: node.active ? 1 : 0.5 }}>
            <Text type="secondary">{NODE_LABEL[node.kind]}</Text><strong>{node.code}</strong>{node.name && <span>{node.name}</span>}
            {node.zoneType && <Tag color={ZONE_INFO[node.zoneType].sellable ? "processing" : "warning"} style={{ marginInlineEnd: 0 }}>{ZONE_INFO[node.zoneType].label}</Tag>}
            {!node.active && <Tag style={{ marginInlineEnd: 0 }}>Ngừng</Tag>}
            {node.active && childKind && iconButton(`Thêm ${NODE_LABEL[childKind].toLowerCase()} vào ${node.code}`, <PlusOutlined />, () => openNode({ mode: "create", parent: node }))}
            {iconButton(`Sửa ${node.code}`, <EditOutlined />, () => openNode({ mode: "edit", node }))}
          </span>
        ),
        children: [
          ...build(node.id),
          ...positions.map((position) => ({
            key: position.id, isLeaf: true,
            title: (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, opacity: position.active ? 1 : 0.5 }}>
                <Text type="secondary">Vị trí</Text><strong>{position.positionCode}</strong><Text type="secondary">{position.code} · tồn {position.qtyOnHand.toLocaleString("vi-VN")}</Text>
                {!position.active && <Tag style={{ marginInlineEnd: 0 }}>Ngừng</Tag>}
                {iconButton(position.active ? `Ngừng vị trí ${position.code}` : `Bật lại vị trí ${position.code}`, position.active ? <StopOutlined /> : <CheckCircleOutlined />, () => void togglePosition(position))}
              </span>
            ),
          })),
        ],
      };
    });
    return build(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, locked]);

  const climateColumns: TableColumnsType<Climate> = [
    { title: "Thời điểm", dataIndex: "measuredAt", width: 170, render: formatTime },
    { title: "Khu vực", key: "zone", width: 200, render: (_value, row) => row.zone ? `${row.zone.code}${row.zone.zoneType ? ` · ${ZONE_INFO[row.zone.zoneType].label}` : ""}` : <Text type="secondary">Toàn kho</Text> },
    { title: "Nhiệt độ", key: "temp", width: 140, align: "right", render: (_value, row) => row.temperatureC === null ? "—" : <span style={{ color: row.temperatureOk === false ? "var(--danger)" : undefined }}>{row.temperatureC.toLocaleString("vi-VN")} °C</span> },
    { title: "Độ ẩm", key: "hum", width: 120, align: "right", render: (_value, row) => row.humidityPct === null ? "—" : <span style={{ color: row.humidityOk === false ? "var(--danger)" : undefined }}>{row.humidityPct}%</span> },
    { title: "Đánh giá", key: "verdict", width: 130, render: (_value, row) => row.temperatureOk === false || row.humidityOk === false ? <Tag color="error" style={{ marginInlineEnd: 0 }}>Vượt ngưỡng</Tag> : <Tag color="success" style={{ marginInlineEnd: 0 }}>Đạt</Tag> },
    { title: "Ghi chú", dataIndex: "note", render: (value: string | null) => value ?? <Text type="secondary">—</Text> },
  ];

  const nodeKindLabel = nodeTarget?.mode === "create" ? (nodeTarget.parent ? NODE_LABEL[CHILD_KIND[nodeTarget.parent.kind]] : NODE_LABEL.ZONE) : nodeTarget ? NODE_LABEL[nodeTarget.node.kind] : "";
  const editingZone = nodeTarget?.mode === "edit" ? nodeTarget.node.kind === "ZONE" : nodeTarget?.mode === "create" && !nodeTarget.parent;
  const creating = nodeTarget?.mode === "create";

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <Select style={{ minWidth: 220 }} placeholder="Chi nhánh" value={branchId} onChange={(value) => { setBranchId(value); setWarehouseId(warehouses.find((warehouse) => warehouse.branchId === value)?.id); }} options={branches.map((branch) => ({ value: branch.id, label: `${branch.code} · ${branch.name}${branch.active ? "" : " (ngừng)"}` }))} />
          <Select style={{ minWidth: 240 }} placeholder="Chọn kho" value={current?.id} onChange={setWarehouseId} options={shown.map((warehouse) => ({ value: warehouse.id, label: `${warehouse.code} · ${warehouse.name}${warehouse.active ? "" : " (ngừng)"}` }))} notFoundContent="Chi nhánh chưa có kho." />
          {current && iconButton("Sửa kho", <EditOutlined />, () => openWarehouse(current))}
        </div>
        <button type="button" className="gcal-pill gcal-pill-primary gcal-create" onClick={() => openWarehouse("new")} disabled={locked || !branchId} title={locked ? READ_ONLY_HINT : undefined}><PlusOutlined /> Thêm kho</button>
      </div>
      {branches.length === 0 && <Note>Chưa có chi nhánh. Thêm chi nhánh ở tab Chi nhánh trước khi tạo kho.</Note>}
      {!current ? <Note>Chọn hoặc thêm một kho để cấu hình khu vực, dãy, kệ, tầng và vị trí.</Note> : (
        <Tabs
          items={[
            {
              key: "structure", label: "Cấu trúc kho",
              children: (
                <div style={{ display: "grid", gap: 8 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <Text type="secondary">Kho → Khu vực → Dãy → Kệ → Tầng → Vị trí. Vị trí là nơi lưu lô thuốc.</Text>
                    <Button icon={<PlusOutlined />} disabled={locked || !current.active} onClick={() => openNode({ mode: "create", parent: null })}>Thêm khu vực</Button>
                  </div>
                  {treeData.length === 0 ? <Note>Kho chưa có khu vực nào.</Note> : <Tree treeData={treeData} defaultExpandAll key={`${current.id}-${tree.nodes.length}-${tree.positions.length}`} selectable={false} blockNode />}
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    Khu biệt trữ, hàng trả về, thu hồi/hủy không được xuất bán. Khu nhiệt độ chỉ nhận thuốc đúng điều kiện bảo quản (thường {CONDITION_INFO.NORMAL.minC}-{CONDITION_INFO.NORMAL.maxC}°C, mát {CONDITION_INFO.COOL.minC}-{CONDITION_INFO.COOL.maxC}°C, lạnh {CONDITION_INFO.COLD.minC}-{CONDITION_INFO.COLD.maxC}°C).
                  </Text>
                </div>
              ),
            },
            {
              key: "climate", label: "Nhiệt độ, độ ẩm",
              children: (
                <div style={{ display: "grid", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <Button icon={<PlusOutlined />} onClick={() => { setError(""); climateForm.resetFields(); setClimateOpen(true); }}>Ghi nhật ký</Button>
                  </div>
                  <ClinicTable<Climate> className="list-table" rowKey="id" columns={climateColumns} dataSource={climate} pagination={false} scroll={{ x: 900 }} locale={{ emptyText: "Chưa có nhật ký nào." }} />
                  <Text type="secondary" style={{ fontSize: 12 }}>Ngưỡng đạt theo loại khu vực (khu lạnh {CONDITION_INFO.COLD.minC}-{CONDITION_INFO.COLD.maxC}°C…), độ ẩm tối đa {MAX_HUMIDITY_PCT}%. Không chọn khu vực thì đối chiếu với ngưỡng thường.</Text>
                </div>
              ),
            },
          ]}
        />
      )}

      <Modal open={whEditing !== null} onCancel={() => setWhEditing(null)} destroyOnHidden centered width={560} title={<ModalTitle icon={whEditing === "new" ? <PlusOutlined /> : <EditOutlined />}>{whEditing === "new" ? "Thêm kho" : "Sửa kho"}</ModalTitle>} okText="Lưu" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void submitWarehouse()}>
        {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
        <Form form={whForm} {...STD_FORM_PROPS}>
          <Form.Item name="code" label="Mã kho" extra={whEditing === "new" ? "Để trống để tự cấp (KHO-01…); không đổi được sau khi tạo." : undefined}><Input maxLength={30} disabled={whEditing !== "new"} /></Form.Item>
          <Form.Item name="name" label="Tên kho" rules={[{ required: true, message: "Nhập tên kho." }]}><Input maxLength={200} /></Form.Item>
          {whEditing !== "new" && <Form.Item name="active" label="Đang hoạt động" valuePropName="checked"><Switch /></Form.Item>}
        </Form>
      </Modal>

      <Modal open={nodeTarget !== null} onCancel={() => setNodeTarget(null)} destroyOnHidden centered width={600} title={<ModalTitle icon={creating ? <PlusOutlined /> : <EditOutlined />}>{creating ? `Thêm ${nodeKindLabel.toLowerCase()}` : `Sửa ${nodeKindLabel.toLowerCase()}`}</ModalTitle>} okText="Lưu" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void submitNode()}>
        {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
        <Form form={nodeForm} {...STD_FORM_PROPS}>
          {editingZone && <Form.Item name="zoneType" label="Loại khu vực" rules={[{ required: true, message: "Chọn loại khu vực." }]}><Select options={zoneOptions} /></Form.Item>}
          {creating && <Form.Item name="code" label="Mã" extra={`Để trống để tự đánh số; ${nodeTarget?.mode === "create" && nodeTarget.parent?.kind === "LEVEL" ? "mã vị trí trong tầng, vd 01" : "duy nhất trong cùng cấp"}.`}><Input maxLength={30} /></Form.Item>}
          {!(creating && nodeTarget?.mode === "create" && nodeTarget.parent?.kind === "LEVEL") && <Form.Item name="name" label="Tên"><Input maxLength={200} /></Form.Item>}
          {nodeTarget?.mode === "edit" && <Form.Item name="active" label="Đang hoạt động" valuePropName="checked"><Switch /></Form.Item>}
        </Form>
      </Modal>

      <Modal open={climateOpen} onCancel={() => setClimateOpen(false)} destroyOnHidden centered width={560} title={<ModalTitle icon={<PlusOutlined />}>Ghi nhật ký nhiệt độ, độ ẩm</ModalTitle>} okText="Lưu" cancelText="Đóng" okButtonProps={{ loading: saving }} onOk={() => void submitClimate()}>
        {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
        <Form form={climateForm} {...STD_FORM_PROPS}>
          <Form.Item name="zoneId" label="Khu vực" extra={zones.length ? undefined : "Kho chưa có khu vực: ghi cho toàn kho."}>
            <Select allowClear placeholder="Toàn kho" options={zones.map((zone) => ({ value: zone.id, label: `${zone.code} · ${ZONE_INFO[zone.zoneType ?? "GENERAL"].label} (${CONDITION_INFO[zoneCondition(zone.zoneType)].minC}-${CONDITION_INFO[zoneCondition(zone.zoneType)].maxC}°C)` }))} />
          </Form.Item>
          <Form.Item name="temperatureC" label="Nhiệt độ (°C)"><InputNumber style={{ width: "100%" }} min={-40} max={80} step={0.5} precision={1} /></Form.Item>
          <Form.Item name="humidityPct" label="Độ ẩm (%)"><InputNumber style={{ width: "100%" }} min={0} max={100} precision={0} /></Form.Item>
          <Form.Item name="note" label="Ghi chú"><Input maxLength={500} /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
