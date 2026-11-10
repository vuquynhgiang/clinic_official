import { getCurrentDoctor } from "@/server/auth/application/session-guard";
import { getPrismaClient } from "@/server/db/prisma";
import { internalErrorResponse } from "@/server/shared/domain-error";
import { getFileStorage } from "@/server/storage";
import { guardRoute } from "@/server/authz/guards";

export const runtime = "nodejs";

async function getHandler(request: Request, context: { params: Promise<{ id: string; attachmentId: string }> }) {
  try {
    if (!(await getCurrentDoctor())) return Response.json({ error: { code: "UNAUTHORIZED", message: "Phiên đăng nhập đã hết hạn." } }, { status: 401 });
    const { id, attachmentId } = await context.params;
    const item = await getPrismaClient().inventoryReceiptAttachment.findFirst({ where: { id: attachmentId, receiptId: id } });
    const notFound = () => Response.json({ error: { code: "NOT_FOUND", message: "Không tìm thấy chứng từ." } }, { status: 404 });
    if (!item) return notFound();
    const thumb = new URL(request.url).searchParams.get("size") === "thumb" && item.thumbnailKey;
    const body = await getFileStorage().get(thumb ? item.thumbnailKey! : item.storageKey);
    if (!body) return notFound();
    return new Response(new Uint8Array(body), { headers: { "content-type": thumb ? "image/jpeg" : item.contentType, "content-disposition": `inline; filename="${encodeURIComponent(item.fileName)}"`, "cache-control": "private, max-age=3600" } });
  } catch (error) {
    return internalErrorResponse("inventory_receipt_attachment_get_unhandled_error", error, "Không thể tải chứng từ.");
  }
}

export const GET = guardRoute("stock.view", getHandler, { redactCost: true });
