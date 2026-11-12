import type { ReactNode } from "react";
import { getPrismaClient } from "@/server/db/prisma";
import { getEntitlementState } from "@/server/entitlement/entitlement-client";
import { isParaclinicalStageActive } from "@/server/settings/application/settings-service";
import { SettingsHeader } from "./settings-header";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const paraclinicalActive = await isParaclinicalStageActive(getPrismaClient(), await getEntitlementState());
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 16 }}>
      <div className="settings-top"><SettingsHeader paraclinicalActive={paraclinicalActive} /></div>
      {children}
    </div>
  );
}
