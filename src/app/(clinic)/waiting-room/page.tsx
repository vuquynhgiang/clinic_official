import type { Metadata } from "next";
import { WaitingRoomWorkspace } from "./waiting-room-workspace";

export const metadata: Metadata = { title: "Phòng chờ" };

export default function WaitingRoomPage() {
  return <WaitingRoomWorkspace />;
}
