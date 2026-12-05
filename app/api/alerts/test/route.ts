/**
 * ส่งแจ้งเตือนทดสอบไปที่ webhook ของบอท (ALERT_WEBHOOK_URL)
 * เรียก: POST /api/alerts/test  พร้อม header Authorization: Bearer <MCP_TOKEN>
 */
import { NextResponse } from "next/server";
import { sendAlertWebhook } from "@/lib/alert-webhook";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const want = process.env.MCP_TOKEN ?? "";
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (want.length < 24 || got !== want) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const r = await sendAlertWebhook({ event: "test", severity: "info", title: "🔔 ทดสอบแจ้งเตือนจากระบบห้องโทร AI", message: "ถ้าเห็นข้อความนี้ในแชทของบอท แปลว่าการแจ้งเตือนใช้งานได้แล้ว" });
  return NextResponse.json(r, { status: r.ok ? 200 : 502 });
}
