import { updateDocument } from "../../document-route-helpers";
export const runtime = "nodejs";
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) { return updateDocument("COUNT", (await context.params).id, request); }
