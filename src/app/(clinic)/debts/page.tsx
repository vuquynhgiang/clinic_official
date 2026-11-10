import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { DebtsWorkspace } from "./debts-workspace";

export const metadata: Metadata = { title: "Công nợ" };

export default async function DebtsPage() {
  if (!await requirePagePermission("payment.collect")) return null;
  return <DebtsWorkspace />;
}
