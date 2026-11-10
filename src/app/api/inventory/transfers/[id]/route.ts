import { updateDocument } from "../../document-route-helpers";
import { guardRoute } from "@/server/authz/guards";
export const runtime = "nodejs";
async function patchHandler(request: Request, context: { params: Promise<{ id: string }> }) { return updateDocument("TRANSFER", (await context.params).id, request); }

export const PATCH = guardRoute("stock.adjust", patchHandler, { redactCost: true });
