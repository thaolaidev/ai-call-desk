import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** popup แจ้งเตือน AI ใช้งานไม่ได้ (หน้าเว็บถามทุก 1 นาที) · GET = สถานะ · DELETE = ปิดแจ้งเตือนเอง */
export async function GET() {
  const sb = await createClient();
  const { data } = await sb.from("settings").select("ai_alert, ai_alert_at").eq("id", 1).maybeSingle();
  return NextResponse.json({ alert: (data as any)?.ai_alert ?? null, at: (data as any)?.ai_alert_at ?? null });
}
export async function DELETE() {
  const sb = await createClient();
  await sb.from("settings").update({ ai_alert: null }).eq("id", 1);
  return NextResponse.json({ ok: true });
}
