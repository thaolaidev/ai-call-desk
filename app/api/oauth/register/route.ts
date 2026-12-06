/** ลงทะเบียนไคลเอนต์อัตโนมัติ (Dynamic Client Registration) · ไม่เก็บข้อมูล — การอนุญาตจริงเกิดที่หน้า /oauth/authorize (ต้องล็อกอินทีม) */
import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { CORS, safeRedirect } from "@/lib/oauth";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const b: any = await req.json().catch(() => ({}));
  const uris: string[] = Array.isArray(b.redirect_uris) ? b.redirect_uris.map(String) : [];
  if (!uris.length || uris.some((u) => !safeRedirect(u))) return NextResponse.json({ error: "invalid_redirect_uri" }, { status: 400, headers: CORS });
  return NextResponse.json({
    client_id: `mcp-${randomBytes(12).toString("hex")}`, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: String(b.client_name ?? "MCP client").slice(0, 80),
    redirect_uris: uris, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
  }, { status: 201, headers: CORS });
}
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }); }
