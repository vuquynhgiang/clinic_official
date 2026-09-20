import { confirmDocument } from "../../../document-route-helpers";
export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) { return confirmDocument("DISPATCH", (await context.params).id, request); }
