/** แลก code เป็น access token (PKCE S256) / ต่ออายุด้วย refresh token */
import { NextResponse } from "next/server";
import { CORS, sign, verify, pkceOk, now } from "@/lib/oauth";
export const dynamic = "force-dynamic";
const ACCESS_TTL = 30 * 86400, REFRESH_TTL = 180 * 86400;
const err = (error: string, description: string, status = 400) => NextResponse.json({ error, error_description: description }, { status, headers: { ...CORS, "cache-control": "no-store" } });

export async function POST(req: Request) {
  const ct = req.headers.get("content-type") ?? "";
  const p: Record<string, string> = ct.includes("application/json")
    ? Object.fromEntries(Object.entries(await req.json().catch(() => ({}))).map(([k, v]) => [k, String(v)]))
    : Object.fromEntries(new URLSearchParams(await req.text()));
  let sub = "";
  let cid = p.client_id ?? "";
  if (p.grant_type === "authorization_code") {
    const c = verify(p.code ?? "", "code");
    if (!c) return err("invalid_grant", "code ไม่ถูกต้องหรือหมดอายุ");
    if (c.ru !== p.redirect_uri) return err("invalid_grant", "redirect_uri ไม่ตรง");
    if (!pkceOk(p.code_verifier ?? "", c.cc ?? "")) return err("invalid_grant", "code_verifier ไม่ถูกต้อง");
    if (c.cid && cid && c.cid !== cid) return err("invalid_grant", "client_id ไม่ตรง");
    sub = c.sub; cid = c.cid ?? cid;
  } else if (p.grant_type === "refresh_token") {
    const c = verify(p.refresh_token ?? "", "refresh");
    if (!c) return err("invalid_grant", "refresh token ไม่ถูกต้องหรือหมดอายุ");
    sub = c.sub; cid = c.cid ?? cid;
  } else return err("unsupported_grant_type", "รองรับ authorization_code และ refresh_token");
  const t = now();
  return NextResponse.json({
    access_token: sign({ t: "access", sub, cid, exp: t + ACCESS_TTL }), token_type: "Bearer", expires_in: ACCESS_TTL,
    refresh_token: sign({ t: "refresh", sub, cid, exp: t + REFRESH_TTL }), scope: "mcp",
  }, { headers: { ...CORS, "cache-control": "no-store" } });
}
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }); }
