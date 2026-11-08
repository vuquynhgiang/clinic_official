import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { resolveAssistantActor } from "@/server/assistant/domain/permissions";
import { SUGGESTION_CATEGORIES, listSuggestions } from "@/server/assistant/application/suggestions";
import { internalErrorResponse } from "@/server/shared/domain-error";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  const doctor = await getCurrentDoctor();
  if (!doctor) return Response.json({ error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập lại." } }, { status: 401 });
  try {
    const actor = resolveAssistantActor(doctor);
    const suggestions = await listSuggestions(actor, getPrismaClient());
    const categories = SUGGESTION_CATEGORIES.filter((category) => suggestions.some((item) => item.category === category.key));
    return Response.json({ displayName: actor.displayName, categories, suggestions });
  } catch (error) {
    return internalErrorResponse("assistant_suggestions_unhandled_error", error, "Không thể tải gợi ý.");
  }
}
