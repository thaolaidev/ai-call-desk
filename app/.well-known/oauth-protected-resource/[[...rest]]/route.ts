import { NextResponse } from "next/server";
import { CORS } from "@/lib/oauth";
export const dynamic = "force-dynamic";
export function GET(req: Request) {
  const o = new URL(req.url).origin;
  return NextResponse.json({ resource: `${o}/api/mcp`, authorization_servers: [o], scopes_supported: ["mcp"], bearer_methods_supported: ["header"], resource_name: "Thaolai ห้องโทร AI" }, { headers: CORS });
}
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }); }
