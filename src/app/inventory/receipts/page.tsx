import { redirect } from "next/navigation";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { ClinicShell } from "@/app/components/clinic-shell";
export default async function ReceiptsPage() { const doctor = await getCurrentDoctor(); if (!doctor) redirect("/login"); return <ClinicShell displayName={doctor.displayName}><section className="medicine-table-panel"><p className="eyebrow">QUẢN LÝ KHO</p><h1>Phiếu nhập kho</h1><p className="table-hint">Màn hình phiếu nhập kho sẽ hỗ trợ mã phiếu, vị trí kệ và detail thuốc/lô/hạn dùng/số lượng/giá ở bước tiếp theo.</p><button type="button" className="primary-button" disabled>Thêm phiếu nhập kho</button></section></ClinicShell>; }
