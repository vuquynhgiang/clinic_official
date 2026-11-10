import { redirect } from "next/navigation";
import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { canNow } from "@/server/authz/guards";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { isParaclinicalStageActive } from "@/server/settings/application/settings-service";

/** Cửa vào mục Danh mục chung: tới tab đầu tiên người dùng được xem (Dịch vụ cận lâm sàng khi chặng đang chạy và có quyền, không thì Thuốc và dụng cụ y tế). */
export default async function CatalogsIndexPage() {
  const doctor = await getCurrentDoctor();
  if (!doctor) redirect("/login");
  const showParaclinical = await isParaclinicalStageActive(getPrismaClient(), await getEntitlementState()) && await canNow(doctor, "paraclinical.catalog");
  redirect(showParaclinical ? "/settings/paraclinical" : "/settings/medicines");
}
