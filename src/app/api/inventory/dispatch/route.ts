import { createDocument, listDocuments } from "../document-route-helpers";
export const runtime = "nodejs";
export function GET(request: Request) { return listDocuments("DISPATCH", request); }
export function POST(request: Request) { return createDocument("DISPATCH", request); }
