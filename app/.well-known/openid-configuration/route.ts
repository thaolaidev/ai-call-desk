import { NextResponse } from "next/server";
import { metadata, CORS } from "@/lib/oauth";
export const dynamic = "force-dynamic";
export function GET(req: Request) { return NextResponse.json(metadata(new URL(req.url).origin), { headers: CORS }); }
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }); }
