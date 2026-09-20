import { cancelDocument } from "../../../document-route-helpers";
export const runtime = "nodejs";
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) { return cancelDocument("DISPATCH", (await context.params).id); }
