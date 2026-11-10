import { createDocument, listDocuments } from "../document-route-helpers";
import { guardRoute } from "@/server/authz/guards";
export const runtime = "nodejs";
function getHandler(request: Request) { return listDocuments("COUNT", request); }
function postHandler(request: Request) { return createDocument("COUNT", request); }

export const GET = guardRoute("stock.view", getHandler, { redactCost: true });
export const POST = guardRoute("stock.adjust", postHandler, { redactCost: true });
