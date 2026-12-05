/**
 * แจ้งเตือนเมื่อ AI (Gemini) ใช้งานไม่ได้ เช่น เครดิตหมด / API key ใช้ไม่ได้
 * - เก็บใน settings.ai_alert → เว็บขึ้น popup
 * - ส่งไปบอทของ dev (ALERT_WEBHOOK_URL) และ LINE กลุ่มแอดมิน (ตั้ง LINE_CHANNEL_ACCESS_TOKEN + LINE_TARGET_ID) ครั้งแรกที่เกิด และซ้ำทุก 3 ชั่วโมงถ้ายังไม่หาย
 * - AI กลับมาใช้ได้ → ล้าง popup + แจ้งใน LINE ว่ากลับมาแล้ว
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { notifyLine } from "@/lib/line";
import { sendAlertWebhook } from "@/lib/alert-webhook";

const REPEAT_MS = 3 * 60 * 60_000;

/** แปล error ของ Gemini เป็นข้อความที่แอดมินเข้าใจ */
export function alertKind(msg: string) {
  if (/credit|billing|402|prepay|balance/i.test(msg)) return "เครดิต Gemini หมด";
  if (/quota|RESOURCE_EXHAUSTED|429/i.test(msg)) return "ใช้ Gemini เกินโควตา";
  if (/API key|GEMINI_API_KEY|401|403|permission/i.test(msg)) return "API key ของ Gemini ใช้ไม่ได้";
  return "AI (Gemini) ใช้งานไม่ได้";
}

export async function raiseAiAlert(db: SupabaseClient, msg: string, opts: { roomsPaused?: boolean } = {}) {
  const { data: cur } = await db.from("settings").select("ai_alert, ai_alert_at").eq("id", 1).maybeSingle();
  const prevAt = (cur as any)?.ai_alert_at ? Date.parse((cur as any).ai_alert_at) : 0;
  const fresh = !(cur as any)?.ai_alert || Date.now() - prevAt > REPEAT_MS;
  // อัปเดตเวลาเฉพาะตอนแจ้งรอบใหม่ (ใช้นับรอบแจ้งซ้ำ)
  await db.from("settings").update(fresh ? { ai_alert: msg.slice(0, 300), ai_alert_at: new Date().toISOString() } : { ai_alert: msg.slice(0, 300) }).eq("id", 1).then(() => null, () => null);
  if (!fresh) return;
  const kind = alertKind(msg);
  const fix = kind.includes("เครดิต") ? "เติมเครดิตที่ Google AI Studio (Billing) แล้วตั้งห้องโทรกลับเป็น “โทรทันที”"
    : kind.includes("key") ? "เช็ก GEMINI_API_KEY ในไฟล์ .env บน VPS"
    : "รอสักครู่แล้วลองใหม่ ถ้ายังไม่หายให้เช็กหน้า Billing ของ Google AI Studio";
  const title = `⚠️ ${kind} · ระบบห้องโทร AI ใช้งานไม่ได้`;
  const message = `${title}${opts.roomsPaused ? "\nระบบพักห้องโทรให้แล้ว (ไม่โทรเสียเปล่า)" : ""}\nวิธีแก้: ${fix}`;
  await Promise.all([
    sendAlertWebhook({ event: "ai_alert", severity: "critical", title, message, detail: msg.slice(0, 300), rooms_paused: !!opts.roomsPaused }),
    notifyLine(`${message}\n\nรายละเอียด: ${msg.slice(0, 200)}`),
  ]);
}

export async function clearAiAlert(db: SupabaseClient) {
  const { data } = await db.from("settings").update({ ai_alert: null }).eq("id", 1).not("ai_alert", "is", null).select("id");
  if (!(data ?? []).length) return;
  const message = "✅ AI (Gemini) กลับมาใช้งานได้แล้ว · ถ้าห้องโทรยังพักอยู่ ตั้งกลับเป็น “โทรทันที” ได้เลย";
  await Promise.all([sendAlertWebhook({ event: "ai_recovered", severity: "info", title: "✅ AI กลับมาใช้งานได้แล้ว", message }), notifyLine(message)]);
}
