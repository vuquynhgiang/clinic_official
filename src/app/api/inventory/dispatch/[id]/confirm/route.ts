import { confirmDocument } from "../../../document-route-helpers";
import { guardRoute } from "@/server/authz/guards";
export const runtime = "nodejs";
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }) { return confirmDocument("DISPATCH", (await context.params).id, request); }

export const POST = guardRoute("stock.adjust", postHandler, { redactCost: true });
