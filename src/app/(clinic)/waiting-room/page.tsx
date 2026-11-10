import type { Metadata } from "next";
import { requirePagePermission } from "@/server/authz/guards";
import { WaitingRoomWorkspace } from "./waiting-room-workspace";

export const metadata: Metadata = { title: "Phòng chờ" };

export default async function WaitingRoomPage() {
  if (!await requirePagePermission("queue.view")) return null;
  return <WaitingRoomWorkspace />;
}
