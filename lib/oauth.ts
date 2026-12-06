/**
 * OAuth 2.1 แบบง่ายสำหรับ MCP (สำหรับไคลเอนต์ที่บังคับให้ "ลงชื่อเข้าใช้" เช่น Cursor / Claude)
 * ไม่มีตารางในฐานข้อมูล: code / access token / refresh token เป็นข้อความที่เซ็นด้วย HMAC (กุญแจได้จาก MCP_TOKEN)
 * เปลี่ยน MCP_TOKEN = token OAuth ทุกตัวใช้ไม่ได้ทันที (ถอนสิทธิ์ทั้งหมด)
 */
import { createHmac, createHash, timingSafeEqual, randomBytes } from "node:crypto";

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const key = () => {
  const t = process.env.MCP_TOKEN ?? "";
  if (t.length < 24) throw new Error("MCP_TOKEN not set");
  return createHmac("sha256", t).update("thaolai-mcp-oauth-v1").digest();
};

export type Claims = { t: "code" | "access" | "refresh"; sub: string; exp: number; cid?: string; ru?: string; cc?: string; n?: string };

export function sign(c: Claims): string {
  const body = b64(JSON.stringify({ ...c, n: c.n ?? randomBytes(6).toString("hex") }));
  return `${body}.${b64(createHmac("sha256", key()).update(body).digest())}`;
}
export function verify(tok: string, type: Claims["t"]): Claims | null {
  try {
    const [body, sig] = String(tok).split(".");
    if (!body || !sig) return null;
    const want = createHmac("sha256", key()).update(body).digest();
    const got = Buffer.from(sig, "base64url");
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Claims;
    if (c.t !== type || !c.exp || c.exp * 1000 < Date.now()) return null;
    return c;
  } catch { return null; }
}
export const pkceOk = (verifier: string, challenge: string) => !!verifier && b64(createHash("sha256").update(verifier).digest()) === challenge;
export const now = () => Math.floor(Date.now() / 1000);
/** redirect_uri ที่ยอมให้: https ทุกโดเมน, http เฉพาะเครื่องตัวเอง, หรือ scheme ของแอป (cursor:// ฯลฯ) */
export function safeRedirect(u: string): URL | null {
  try {
    const x = new URL(u);
    if (x.protocol === "https:") return x;
    if (x.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(x.hostname)) return x;
    if (/^[a-z][a-z0-9+.-]*:$/i.test(x.protocol) && !/^(javascript|data|file|vbscript|http|https):$/i.test(x.protocol)) return x;
    return null;
  } catch { return null; }
}
export const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "authorization, content-type, mcp-protocol-version" };
export function metadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["mcp"],
  };
}
