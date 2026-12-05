/**
 * ส่งแจ้งเตือนไปที่บอท/แอปของ dev ผ่าน webhook (เช่น บอท Grok ที่ dev ทำเอง)
 * env: ALERT_WEBHOOK_URL = URL ที่ dev ทำไว้รับ · ALERT_WEBHOOK_SECRET = รหัสลับไว้เซ็นข้อความ (≥ 24 ตัว)
 * ไม่ได้ตั้งค่า = ข้าม · ดูรูปแบบข้อความใน docs/ALERT_WEBHOOK.md
 */
import { createHmac, randomUUID } from "node:crypto";

export type AlertEvent = {
  event: "ai_alert" | "ai_recovered" | "test";
  severity: "critical" | "info";
  title: string;          // ข้อความสั้น พร้อมโพสต์ในแชท
  message: string;        // ข้อความเต็ม (มีวิธีแก้)
  detail?: string | null; // error ดิบจากระบบ
  rooms_paused?: boolean;
};

export async function sendAlertWebhook(e: AlertEvent): Promise<{ ok: boolean; status?: number; error?: string }> {
  const url = process.env.ALERT_WEBHOOK_URL;
  if (!url) return { ok: false, error: "ยังไม่ได้ตั้ง ALERT_WEBHOOK_URL" };
  const body = JSON.stringify({ id: randomUUID(), source: "ai-call-desk", at: new Date().toISOString(), ...e });
  const ts = Math.floor(Date.now() / 1000).toString();
  const secret = process.env.ALERT_WEBHOOK_SECRET ?? "";
  const headers: Record<string, string> = { "content-type": "application/json; charset=utf-8", "x-alert-timestamp": ts };
  if (secret) headers["x-alert-signature"] = `sha256=${createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex")}`;
  let last = "";
  for (let i = 0; i < 3; i++) { // ลองใหม่ 3 ครั้ง (0, 2, 6 วินาที)
    if (i) await new Promise((r) => setTimeout(r, i * i * 2000));
    try {
      const r = await fetch(url, { method: "POST", headers, body, cache: "no-store", signal: AbortSignal.timeout(8000) });
      if (r.ok) return { ok: true, status: r.status };
      last = `HTTP ${r.status}`;
      if (r.status < 500 && r.status !== 429) break; // ผิดฝั่งเรา/ฝั่งรับปฏิเสธ → ไม่ลองซ้ำ
    } catch (err) { last = (err as Error).message; }
  }
  console.error("alert webhook failed", last);
  return { ok: false, error: last };
}
