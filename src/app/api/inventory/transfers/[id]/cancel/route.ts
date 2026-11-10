import { cancelDocument } from "../../../document-route-helpers";
import { guardRoute } from "@/server/authz/guards";
export const runtime = "nodejs";
async function postHandler(_request: Request, context: { params: Promise<{ id: string }> }) { return cancelDocument("TRANSFER", (await context.params).id); }

export const POST = guardRoute("stock.adjust", postHandler, { redactCost: true });
