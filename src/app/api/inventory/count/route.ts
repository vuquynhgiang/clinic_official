import { createDocument, listDocuments } from "../document-route-helpers";
export const runtime = "nodejs";
export function GET(request: Request) { return listDocuments("COUNT", request); }
export function POST(request: Request) { return createDocument("COUNT", request); }
