/**
 * MCP server ของระบบห้องโทร AI (Streamable HTTP แบบ stateless · ตอบเป็น JSON)
 * URL: https://<โดเมนเว็บ>/api/mcp · ยืนยันตัวด้วย header  Authorization: Bearer <MCP_TOKEN>
 * (สำรอง: ?key=<MCP_TOKEN> สำหรับ client ที่ใส่ header ไม่ได้)
 * เครื่องมืออ่านข้อมูล: lib/mcp-tools.ts · เขียน/เผยแพร่บทความ: lib/mcp-content.ts
 */
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { verify as verifyOAuth, CORS } from "@/lib/oauth";
import { TOOLS as READ_TOOLS } from "@/lib/mcp-tools";
import { CONTENT_TOOLS, type McpTool } from "@/lib/mcp-content";

const TOOLS: McpTool[] = [...READ_TOOLS, ...CONTENT_TOOLS];
import { createAdminClient } from "@/lib/supabase/admin";
import { alertKind } from "@/lib/ai-alert";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const INFO = { name: "thaolai-ai-call-desk", title: "ระบบห้องโทร AI · Thaolai.com", version: "1.0.0" };
const INSTRUCTIONS =
  "ระบบโทรเช็กสถานะห้องเช่ากับเจ้าของคอนโดของ Thaolai.com (เท่าไหร่ดอทคอม) · มี 2 ห้องโทร: 'Check สถานะห้อง' (ทรัพย์เดิม) และ 'Check ทรัพย์ใหม่' · " +
  "ใช้ get_overview สำหรับภาพรวมวันนี้, list_calls / get_call สำหรับผลสาย, search_leads / get_lead สำหรับห้อง, marketing_overview สำหรับ GA4/Search Console · " +
  "เขียนบทความขึ้นเว็บ: เรียก content_guidelines ก่อน → save_post (ได้คะแนน SEO + สิ่งที่ต้องแก้) → แก้จนผ่านเกณฑ์ → publish_post · " +
  "ข้อมูลระบบโทรอ่านได้อย่างเดียว เวลาเป็นเวลาไทย จำนวนเงินเป็นบาท ตอบผู้ใช้เป็นภาษาไทย";

/** แจ้งเตือนที่ค้างอยู่ (เช่น เครดิต Gemini หมด) → ใส่ให้ Grok รู้ทุกครั้งที่ต่อ MCP โดยไม่ต้องเรียกเครื่องมือ */
let alertCache: { t: number; v: string | null } = { t: 0, v: null };
async function activeAlert(): Promise<string | null> {
  if (Date.now() - alertCache.t < 30_000) return alertCache.v;
  let v: string | null = null;
  try {
    const { data } = await createAdminClient().from("settings").select("ai_alert, ai_alert_at").eq("id", 1).maybeSingle();
    const a = (data as any)?.ai_alert as string | null;
    if (a) {
      const kind = alertKind(a);
      const since = (data as any)?.ai_alert_at ? new Date((data as any).ai_alert_at).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" }) : "";
      v = `⚠️ แจ้งเตือนระบบ: ${kind}${since ? ` (ตั้งแต่ ${since})` : ""} · ระบบห้องโทร AI ฟัง/คุยกับเจ้าของไม่ได้ ห้องโทรถูกพักไว้ · ` +
        `${kind.includes("เครดิต") ? "ต้องเติมเครดิตที่ Google AI Studio (Billing) แล้วตั้งห้องโทรกลับเป็น โทรทันที" : "ต้องเช็ก GEMINI_API_KEY / Billing ของ Google AI Studio"} · ` +
        "แจ้งเรื่องนี้ให้ผู้ใช้ทราบก่อนตอบคำถามอื่น";
    }
  } catch { /* อ่านไม่ได้ = ไม่แจ้ง */ }
  alertCache = { t: Date.now(), v };
  return v;
}

function authed(req: Request) {
  const want = process.env.MCP_TOKEN ?? "";
  if (want.length < 24) return false; // ยังไม่ได้ตั้งค่า (หรือสั้นเกินไป) = ปิด
  const h = req.headers.get("authorization") ?? "";
  const got = (h.match(/^Bearer\s+(.+)$/i)?.[1] ?? req.headers.get("x-api-key") ?? new URL(req.url).searchParams.get("key") ?? "").trim();
  const a = Buffer.from(got), b = Buffer.from(want);
  if (a.length === b.length && timingSafeEqual(a, b)) return true;
  return !!verifyOAuth(got, "access"); // token จากการ "ลงชื่อเข้าใช้" (OAuth) ของ Cursor / Claude ฯลฯ
}

/** 401 + บอกที่อยู่หน้าตั้งค่า OAuth (ไคลเอนต์ที่รองรับจะพาไปหน้า "อนุญาต" เอง) */
function unauthorized(req: Request) {
  const o = new URL(req.url).origin;
  return NextResponse.json(fail(null, -32001, "Unauthorized: ลงชื่อเข้าใช้ (OAuth) หรือส่ง header Authorization: Bearer <MCP_TOKEN> หรือต่อท้าย URL ด้วย ?key=<MCP_TOKEN>"),
    { status: 401, headers: { ...CORS, "www-authenticate": `Bearer resource_metadata="${o}/.well-known/oauth-protected-resource"` } });
}

const ok = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
const fail = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handle(msg: any): Promise<object | null> {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return fail(msg?.id, -32600, "Invalid Request");
  const { id, method, params } = msg;
  const isNote = id === undefined || id === null;
  switch (method) {
    case "initialize": {
      const v = VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0];
      const alert = await activeAlert();
      return ok(id, { protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: INFO, instructions: alert ? `${alert}\n\n${INSTRUCTIONS}` : INSTRUCTIONS });
    }
    case "ping": return ok(id, {});
    case "tools/list":
      return ok(id, { tools: TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: t.readOnly === false ? { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } : { readOnlyHint: true, openWorldHint: false } })) });
    case "tools/call": {
      const t = TOOLS.find((x) => x.name === params?.name);
      if (!t) return fail(id, -32602, `ไม่มีเครื่องมือชื่อ ${params?.name}`);
      try {
        const [out, alert] = await Promise.all([t.run(params?.arguments ?? {}), activeAlert()]);
        // มีแจ้งเตือนค้าง → แนบไปกับผลของทุกเครื่องมือ ให้ Grok บอกผู้ใช้
        const content = [...(alert ? [{ type: "text", text: alert }] : []), { type: "text", text: JSON.stringify(out, null, 1) }];
        return ok(id, { content, isError: false });
      } catch (e) {
        return ok(id, { content: [{ type: "text", text: `เกิดข้อผิดพลาด: ${(e as Error).message}` }], isError: true });
      }
    }
    default:
      if (isNote || method.startsWith("notifications/")) return null; // notification ไม่ต้องตอบ
      return fail(id, -32601, `Method not found: ${method}`);
  }
}

export async function POST(req: Request) {
  if (!authed(req)) return unauthorized(req);
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json(fail(null, -32700, "Parse error"), { status: 400 }); }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(handle))).filter(Boolean);
    return out.length ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
  }
  const out = await handle(body);
  return out ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
}

/** server นี้ไม่ส่งข้อความหา client เอง (ไม่มี SSE stream) */
export async function GET(req: Request) {
  if (!authed(req)) return unauthorized(req);
  return new NextResponse(null, { status: 405, headers: { allow: "POST" } });
}
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }); }
export async function DELETE() {
  return new NextResponse(null, { status: 405, headers: { allow: "POST" } });
}
