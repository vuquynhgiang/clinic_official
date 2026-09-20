import { createDocument, listDocuments } from "../document-route-helpers";
export const runtime = "nodejs";
export function GET(request: Request) { return listDocuments("TRANSFER", request); }
export function POST(request: Request) { return createDocument("TRANSFER", request); }
