import { NextResponse, type NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { botnoiReady, botnoiTts } from "@/lib/botnoi";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * server เสียงขอเสียงพูดประโยคสั้นๆ ระหว่างสาย (คำตอบคำถามนอกบท) → Botnoi อ่าน แล้วคืนลิงก์ไฟล์
 * เก็บไฟล์ตามข้อความ: ประโยคเดิมซ้ำ = ใช้ไฟล์เดิม ไม่เสียพอยต์ซ้ำ
 * body: { text } · header: x-voice-secret
 */
export async function POST(req: NextRequest) {
  if (!process.env.VOICE_SECRET || req.headers.get("x-voice-secret") !== process.env.VOICE_SECRET) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { text } = (await req.json().catch(() => ({}))) as { text?: string };
  const say = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!say) return NextResponse.json({ error: "ไม่มีข้อความ" }, { status: 400 });
  if (!botnoiReady()) return NextResponse.json({ error: "ยังไม่ได้ตั้ง BOTNOI_TOKEN" }, { status: 503 });

  const db = createAdminClient();
  const bucket = db.storage.from("script-audio");
  const path = `say/${createHash("sha1").update(`${process.env.BOTNOI_SPEAKER ?? ""}:${say}`).digest("hex").slice(0, 24)}.mp3`;
  const url = bucket.getPublicUrl(path).data.publicUrl;
  const head = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(5_000) }).catch(() => null);
  if (head?.ok) return NextResponse.json({ url, cached: true });
  try {
    const mp3 = await botnoiTts(say);
    const { error } = await bucket.upload(path, mp3, { contentType: "audio/mpeg", upsert: true });
    if (error) throw new Error(error.message);
    return NextResponse.json({ url, cached: false });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
