import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { ParaclinicalWorkspace } from "./paraclinical-workspace";

export const metadata: Metadata = { title: "Cận lâm sàng" };

export default async function ParaclinicalPage() {
  if (!await requirePagePermission("paraclinical.perform")) return null;
  return <ParaclinicalWorkspace />;
}
