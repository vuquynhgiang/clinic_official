"use client";

import { useEffect, useState } from "react";

type Location = { id: string; code: string; warehouse: string; shelfCode: string; level: number; active: boolean };
type Medicine = { id: string; name: string; active: boolean };

export function StorageManagement() {
  const [locations, setLocations] = useState<Location[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [medicineId, setMedicineId] = useState("");
  const [lotNumber, setLotNumber] = useState("");
  const [expiredDate, setExpiredDate] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  async function load() { const [locationResponse, medicineResponse] = await Promise.all([fetch("/api/inventory/locations"), fetch("/api/medicines?active=active&page=1&pageSize=100")]); const locationBody = await locationResponse.json() as { items?: Location[] }; const medicineBody = await medicineResponse.json() as { items?: Medicine[] }; setLocations(locationBody.items ?? []); setMedicines(medicineBody.items ?? []); }
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, []);
  async function initialize() { setLoading(true); setMessage(""); const response = await fetch("/api/inventory/locations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "initialize" }) }); const body = await response.json() as { items?: Location[]; error?: { message?: string } }; setLocations(body.items ?? locations); setMessage(response.ok ? "Đã khởi tạo 4 tầng kho chính." : body.error?.message ?? "Không thể khởi tạo vị trí."); setLoading(false); }
  async function createLot(event: React.FormEvent) { event.preventDefault(); setLoading(true); setMessage(""); const response = await fetch("/api/inventory/lots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ medicineId, lotNumber, expiredDate }) }); const body = await response.json() as { error?: { message?: string } }; setMessage(response.ok ? "Đã tạo lô thuốc." : body.error?.message ?? "Không thể tạo lô thuốc."); if (response.ok) { setLotNumber(""); setExpiredDate(""); } setLoading(false); }
  return <section className="storage-management medicine-table-panel"><div className="panel-heading"><div><p className="eyebrow">KHO & LÔ</p><h2>Vị trí và lô thuốc</h2></div><button type="button" className="primary-button" onClick={() => void initialize()} disabled={loading}>Khởi tạo 4 tầng</button></div>{message ? <p className="inline-error" role="alert">{message}</p> : null}<div className="storage-grid"><div><h3>Kho chính · Kệ A</h3><div className="location-list">{locations.map((location) => <span key={location.id} className={`location-chip ${location.active ? "" : "is-inactive"}`}>{location.code}</span>)}{locations.length === 0 ? <span className="table-hint">Chưa khởi tạo vị trí.</span> : null}</div></div><form className="lot-form" onSubmit={createLot}><h3>Thêm lô thuốc</h3><label>Thuốc<select required value={medicineId} onChange={(event) => setMedicineId(event.target.value)}><option value="">Chọn thuốc</option>{medicines.map((medicine) => <option key={medicine.id} value={medicine.id}>{medicine.name}</option>)}</select></label><label>Số lô<input required value={lotNumber} onChange={(event) => setLotNumber(event.target.value)} /></label><label>Hạn dùng<input required type="date" value={expiredDate} onChange={(event) => setExpiredDate(event.target.value)} /></label><button type="submit" disabled={loading}>Lưu lô</button></form></div></section>;
}
