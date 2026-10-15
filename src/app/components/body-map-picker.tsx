"use client";

import { useMemo, useState, type KeyboardEvent } from "react";
import { Button, Flex, Input, Segmented, Tag, Typography } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import {
  BODY_REGIONS, BODY_REGION_GROUP_LABELS, bodyRegionByCode, bodySiteLabel, normalizeBodySites,
  type BodyRegionGroup, type BodySide, type BodySiteValue,
} from "@/shared/body-regions";

const { Text } = Typography;

type View = "FRONT" | "BACK" | "ABDOMEN";
type Shape = { kind: "circle"; cx: number; cy: number; r: number } | { kind: "rect"; x: number; y: number; width: number; height: number };
type Spot = { code: string; side: BodySide; shape: Shape; label: string };

/**
 * Hình người vẽ bằng SVG (viewBox 200x440). Các điểm dưới đây khai báo cho nửa bên TRÁI của hình
 * (theo người xem) và được lật gương sang nửa phải. Theo giải phẫu, ở mặt trước bên PHẢI của bệnh nhân nằm
 * bên trái người xem; ở mặt sau thì ngược lại.
 */
const SIDED_SPOTS: { code: string; cx: number; cy: number; r: number }[] = [
  { code: "SHOULDER", cx: 58, cy: 80, r: 12 },
  { code: "ELBOW", cx: 42, cy: 140, r: 10 },
  { code: "WRIST", cx: 33, cy: 198, r: 9 },
  { code: "HAND", cx: 29, cy: 224, r: 10 },
  { code: "HIP", cx: 76, cy: 212, r: 13 },
  { code: "KNEE", cx: 82, cy: 306, r: 12 },
  { code: "ANKLE", cx: 79, cy: 394, r: 9 },
  { code: "FOOT", cx: 77, cy: 420, r: 10 },
];

const CENTER_SPOTS_FRONT: { code: string; shape: Shape }[] = [
  { code: "HEAD_NECK", shape: { kind: "circle", cx: 100, cy: 36, r: 24 } },
  { code: "CHEST", shape: { kind: "rect", x: 74, y: 88, width: 52, height: 40 } },
];

const CENTER_SPOTS_BACK: { code: string; shape: Shape }[] = [
  { code: "HEAD_NECK", shape: { kind: "circle", cx: 100, cy: 36, r: 24 } },
  { code: "CERVICAL_SPINE", shape: { kind: "rect", x: 91, y: 68, width: 18, height: 26 } },
  { code: "THORACIC_SPINE", shape: { kind: "rect", x: 91, y: 98, width: 18, height: 62 } },
  { code: "LUMBAR_SPINE", shape: { kind: "rect", x: 91, y: 164, width: 18, height: 40 } },
  { code: "SACRAL_SPINE", shape: { kind: "rect", x: 91, y: 208, width: 18, height: 26 } },
];

function spotsFor(view: "FRONT" | "BACK"): Spot[] {
  // Nửa trái của hình (theo người xem): FRONT là bên phải bệnh nhân, BACK là bên trái bệnh nhân.
  const viewerLeftSide: BodySide = view === "FRONT" ? "RIGHT" : "LEFT";
  const viewerRightSide: BodySide = view === "FRONT" ? "LEFT" : "RIGHT";
  const spots: Spot[] = [];
  for (const spot of SIDED_SPOTS) {
    const label = bodyRegionByCode(spot.code)?.label ?? spot.code;
    spots.push({ code: spot.code, side: viewerLeftSide, shape: { kind: "circle", cx: spot.cx, cy: spot.cy, r: spot.r }, label });
    spots.push({ code: spot.code, side: viewerRightSide, shape: { kind: "circle", cx: 200 - spot.cx, cy: spot.cy, r: spot.r }, label });
  }
  for (const spot of view === "FRONT" ? CENTER_SPOTS_FRONT : CENTER_SPOTS_BACK) {
    spots.push({ code: spot.code, side: "NONE", shape: spot.shape, label: bodyRegionByCode(spot.code)?.label ?? spot.code });
  }
  return spots;
}

/** Bụng 9 vùng theo vị trí giải phẫu: hàng trên, giữa, dưới; phải bệnh nhân nằm bên trái người xem. */
const ABDOMEN_GRID: { code: string; short: string }[][] = [
  [{ code: "ABD_RIGHT_HYPOCHONDRIAC", short: "Hạ sườn P" }, { code: "ABD_EPIGASTRIC", short: "Thượng vị" }, { code: "ABD_LEFT_HYPOCHONDRIAC", short: "Hạ sườn T" }],
  [{ code: "ABD_RIGHT_LUMBAR", short: "Hông lưng P" }, { code: "ABD_UMBILICAL", short: "Quanh rốn" }, { code: "ABD_LEFT_LUMBAR", short: "Hông lưng T" }],
  [{ code: "ABD_RIGHT_ILIAC", short: "Hố chậu P" }, { code: "ABD_HYPOGASTRIC", short: "Hạ vị" }, { code: "ABD_LEFT_ILIAC", short: "Hố chậu T" }],
];

const siteKey = (site: BodySiteValue) => `${site.regionCode}:${site.side}`;

function toggled(value: BodySiteValue[], site: BodySiteValue): BodySiteValue[] {
  const exists = value.some((item) => siteKey(item) === siteKey(site));
  return normalizeBodySites(exists ? value.filter((item) => siteKey(item) !== siteKey(site)) : [...value, site]);
}

function Hotspot({ shape, selected, disabled, label, onToggle, children }: { shape: Shape; selected: boolean; disabled: boolean; label: string; onToggle: () => void; children?: React.ReactNode }) {
  const onKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (!disabled) onToggle(); }
  };
  return (
    <g role="button" tabIndex={disabled ? -1 : 0} aria-pressed={selected} aria-label={label} aria-disabled={disabled}
      className={`body-map-spot${selected ? " is-selected" : ""}${disabled ? " is-disabled" : ""}`}
      onClick={() => { if (!disabled) onToggle(); }} onKeyDown={onKeyDown}>
      <title>{label}</title>
      {shape.kind === "circle" ? <circle cx={shape.cx} cy={shape.cy} r={shape.r} /> : <rect x={shape.x} y={shape.y} width={shape.width} height={shape.height} rx={6} />}
      {children}
    </g>
  );
}

function Silhouette() {
  return (
    <g className="body-map-silhouette">
      <circle cx={100} cy={36} r={22} />
      <rect x={90} y={54} width={20} height={16} rx={4} />
      <path d="M60 74 Q100 62 140 74 L138 206 Q100 216 62 206 Z" />
      <path d="M58 74 L40 78 L24 198 L42 204 L56 140 Z" />
      <path d="M142 74 L160 78 L176 198 L158 204 L144 140 Z" />
      <ellipse cx={29} cy={224} rx={10} ry={14} />
      <ellipse cx={171} cy={224} rx={10} ry={14} />
      <path d="M62 206 L99 206 L93 404 L69 404 Z" />
      <path d="M101 206 L138 206 L131 404 L107 404 Z" />
      <ellipse cx={77} cy={420} rx={13} ry={9} />
      <ellipse cx={123} cy={420} rx={13} ry={9} />
    </g>
  );
}

export function BodyFigure({ view, value, disabled, onToggle }: { view: "FRONT" | "BACK"; value: BodySiteValue[]; disabled: boolean; onToggle: (site: BodySiteValue) => void }) {
  const selected = new Set(value.map(siteKey));
  const leftTag = view === "FRONT" ? "P" : "T";
  const rightTag = view === "FRONT" ? "T" : "P";
  return (
    <svg viewBox="0 0 200 440" role="group" aria-label={view === "FRONT" ? "Sơ đồ cơ thể mặt trước" : "Sơ đồ cơ thể mặt sau"} className="body-map-svg">
      <Silhouette />
      <text x={6} y={14} className="body-map-side-label">{leftTag}</text>
      <text x={194} y={14} textAnchor="end" className="body-map-side-label">{rightTag}</text>
      {spotsFor(view).map((spot) => {
        const site = { regionCode: spot.code, side: spot.side };
        const label = bodySiteLabel(site);
        return <Hotspot key={siteKey(site) + spot.shape.kind} shape={spot.shape} selected={selected.has(siteKey(site))} disabled={disabled} label={label} onToggle={() => onToggle(site)} />;
      })}
    </svg>
  );
}

export function AbdomenFigure({ value, disabled, onToggle }: { value: BodySiteValue[]; disabled: boolean; onToggle: (site: BodySiteValue) => void }) {
  const selected = new Set(value.map(siteKey));
  const cell = 56;
  const originX = 16;
  const originY = 28;
  return (
    <svg viewBox="0 0 200 210" role="group" aria-label="Sơ đồ bụng 9 vùng" className="body-map-svg">
      <rect x={originX - 6} y={originY - 6} width={cell * 3 + 12} height={cell * 3 + 12} rx={28} className="body-map-silhouette-box" />
      <text x={6} y={14} className="body-map-side-label">P</text>
      <text x={194} y={14} textAnchor="end" className="body-map-side-label">T</text>
      {ABDOMEN_GRID.flatMap((row, rowIndex) => row.map((item, columnIndex) => {
        const site: BodySiteValue = { regionCode: item.code, side: "NONE" };
        const x = originX + columnIndex * cell;
        const y = originY + rowIndex * cell;
        return (
          <Hotspot key={item.code} shape={{ kind: "rect", x: x + 2, y: y + 2, width: cell - 4, height: cell - 4 }} selected={selected.has(siteKey(site))} disabled={disabled} label={bodySiteLabel(site)} onToggle={() => onToggle(site)}>
            <text x={x + cell / 2} y={y + cell / 2 + 3} textAnchor="middle" className="body-map-cell-label">{item.short}</text>
          </Hotspot>
        );
      }))}
    </svg>
  );
}

function RegionList({ value, disabled, onToggle }: { value: BodySiteValue[]; disabled: boolean; onToggle: (site: BodySiteValue) => void }) {
  const [query, setQuery] = useState("");
  const selected = new Set(value.map(siteKey));
  const needle = query.trim().toLocaleLowerCase("vi");
  const groups = useMemo(() => {
    const result = new Map<BodyRegionGroup, typeof BODY_REGIONS[number][]>();
    for (const region of BODY_REGIONS) {
      if (needle && !region.label.toLocaleLowerCase("vi").includes(needle)) continue;
      result.set(region.group, [...(result.get(region.group) ?? []), region]);
    }
    return [...result.entries()];
  }, [needle]);
  const toggleButton = (site: BodySiteValue, text: string) => (
    <Button key={siteKey(site)} size="small" disabled={disabled} type={selected.has(siteKey(site)) ? "primary" : "default"} aria-pressed={selected.has(siteKey(site))} onClick={() => onToggle(site)}>{text}</Button>
  );
  return (
    <Flex vertical gap={8} style={{ minWidth: 0 }}>
      <Input size="small" allowClear prefix={<SearchOutlined />} placeholder="Tìm vùng (vd: gối, thượng vị)" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Tìm vùng cơ thể" />
      <div style={{ maxHeight: 300, overflowY: "auto", paddingRight: 4 }}>
        {groups.length === 0 && <Text type="secondary">Không có vùng phù hợp</Text>}
        {groups.map(([group, regions]) => (
          <div key={group} style={{ marginBottom: 8 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>{BODY_REGION_GROUP_LABELS[group]}</Text>
            <Flex vertical gap={4} style={{ marginTop: 4 }}>
              {regions.map((region) => (
                <Flex key={region.code} align="center" gap={6} wrap>
                  <Text style={{ minWidth: 150, fontSize: 13 }}>{region.label}</Text>
                  {region.sided
                    ? <>{toggleButton({ regionCode: region.code, side: "LEFT" }, "Trái")}{toggleButton({ regionCode: region.code, side: "RIGHT" }, "Phải")}</>
                    : toggleButton({ regionCode: region.code, side: "NONE" }, "Chọn")}
                </Flex>
              ))}
            </Flex>
          </div>
        ))}
      </div>
    </Flex>
  );
}

/**
 * Chọn vị trí cơ thể (khớp, cột sống, bụng 9 vùng) bằng sơ đồ bấm được kèm danh sách tìm kiếm.
 * Dùng được làm control của antd Form.Item (value/onChange).
 */
export function BodyMapPicker({ value, onChange, disabled = false }: { value?: BodySiteValue[]; onChange?: (next: BodySiteValue[]) => void; disabled?: boolean }) {
  const current = value ?? [];
  const [view, setView] = useState<View>("FRONT");
  const toggle = (site: BodySiteValue) => onChange?.(toggled(current, site));
  return (
    <div className="body-map-picker">
      <Flex gap={6} wrap align="center" style={{ minHeight: 28, marginBottom: 8 }}>
        {current.length === 0
          ? <Text type="secondary" style={{ fontSize: 13 }}>Chưa chọn vị trí nào</Text>
          : current.map((site) => <Tag key={siteKey(site)} color="processing" closable={!disabled} onClose={(event) => { event.preventDefault(); toggle(site); }} style={{ marginInlineEnd: 0 }}>{bodySiteLabel(site)}</Tag>)}
      </Flex>
      <Flex gap={16} wrap align="flex-start">
        <div style={{ width: 220, maxWidth: "100%" }}>
          <Segmented block size="small" value={view} onChange={(next) => setView(next as View)} options={[{ label: "Mặt trước", value: "FRONT" }, { label: "Mặt sau", value: "BACK" }, { label: "Bụng", value: "ABDOMEN" }]} />
          {view === "ABDOMEN"
            ? <AbdomenFigure value={current} disabled={disabled} onToggle={toggle} />
            : <BodyFigure view={view} value={current} disabled={disabled} onToggle={toggle} />}
          <Text type="secondary" style={{ display: "block", fontSize: 11, textAlign: "center" }}>P = bên phải của bệnh nhân, T = bên trái</Text>
        </div>
        <div style={{ flex: 1, minWidth: 240 }}>
          <RegionList value={current} disabled={disabled} onToggle={toggle} />
        </div>
      </Flex>
    </div>
  );
}
