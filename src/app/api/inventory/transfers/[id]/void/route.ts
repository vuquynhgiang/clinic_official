import { voidDocument } from "../../../document-route-helpers";
import { guardRoute } from "@/server/authz/guards";
export const runtime = "nodejs";
/** Hủy phiếu đã xác nhận bằng bút toán đảo (D59), cùng quyền với lập phiếu. */
async function postHandler(request: Request, context: { params: Promise<{ id: string }> }) { return voidDocument("TRANSFER", (await context.params).id, request); }

export const POST = guardRoute("stock.adjust", postHandler, { redactCost: true });
