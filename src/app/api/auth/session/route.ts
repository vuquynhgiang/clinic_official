import { getCurrentDoctor } from "@/server/auth/application/session-guard";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ authenticated: false }, { status: 401 });
  return Response.json({ authenticated: true, doctor: { displayName: doctor.displayName } });
}
