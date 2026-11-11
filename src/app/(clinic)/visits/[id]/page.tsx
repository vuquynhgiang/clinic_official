import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/authz/guards";
import { canNow } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { buildVisitPage } from "@/server/clinical/application/visit-page";
import { resolveVisitBack } from "@/shared/visit-back";
import { VisitPageView } from "./visit-page-view";

export const metadata: Metadata = { title: "Phiếu khám" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Trang phiếu khám đầy đủ: mọi thông tin khám của một lượt khám, mỗi nhóm dữ liệu chỉ hiện khi người dùng có quyền xem nhóm đó. */
export default async function VisitPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; from?: string }> }) {
  const doctor = await requirePagePermission("visit.view");
  if (!doctor) return null;
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const data = await buildVisitPage(getPrismaClient(), doctor, id);
  if (!data) notFound();
  const canEdit = data.visit.status === "DRAFT" && await canNow(doctor, "visit.write");
  const { edit, from } = await searchParams;
  const back = resolveVisitBack(from);
  // Dữ liệu máy chủ đổi (sau khi lưu) thì dựng lại trang từ đầu để các trường lấy giá trị mới.
  return <VisitPageView key={JSON.stringify([data.visit, data.prescriptionLines])} data={data} canEdit={canEdit} initialEditing={edit === "1"} back={back} />;
}
