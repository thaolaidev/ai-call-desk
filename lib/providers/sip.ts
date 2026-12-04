import { createAdminClient } from "../supabase/admin";
import { STEPS } from "../script";
import { loadPlaylist } from "../playlist";
import { findCondoAudio } from "../condolib";
import { findPriceAudio } from "../priceaudio";
import type { CallProvider } from "./types";

/**
 * โทรผ่าน server เสียงของเราเอง (Asterisk + SIP Trunk) — ดูโฟลเดอร์ voice-server/
 * ส่งลิงก์ไฟล์เสียงทุกท่อน + ชื่อคอนโด ให้ server เล่นและแยกทางตามคำตอบเอง
 * ผลกลับมาที่ /api/voice/result
 */
export const sipProvider: CallProvider = {
  name: "sip",
  async start({ callId, lead }) {
    const base = (process.env.VOICE_SERVER_URL ?? "").replace(/\/+$/, "");
    if (!base || !process.env.VOICE_SECRET) throw new Error("ยังไม่ได้ตั้ง VOICE_SERVER_URL / VOICE_SECRET");
    const db = createAdminClient();
    const bucket = db.storage.from("script-audio");
    const [{ data: rows }, playlist, condo, price, { data: st }] = await Promise.all([
      db.from("script_audio").select("step_key, path"),
      loadPlaylist(db),
      findCondoAudio(db, { condo: lead.condo, condo_id: lead.condo_id ?? null }),
      findPriceAudio(db, lead.rent),
      db.from("settings").select("ai_faq, ai_faq_on, ai_live_on, ai_live_phones").eq("id", 1).maybeSingle(),
    ]);
    // โหมดคุยสด: เปิดแล้ว และ (ไม่ได้จำกัดเบอร์ หรือเบอร์นี้อยู่ในรายการทดลอง)
    const digits = (x: string) => String(x ?? "").replace(/\D/g, "");
    const livePhones = String((st as any)?.ai_live_phones ?? "").split(/[\s,;]+/).map(digits).filter((x) => x.length >= 9);
    const useLive = !!(st as any)?.ai_live_on && (!livePhones.length || livePhones.includes(digits(lead.phone)));
    // รูปแบบการคุยของโหมดคุยสด (classic | gemini) · ยังไม่ได้รัน update_0022 = ไม่ส่ง (VPS ใช้ค่าใน .env)
    const { data: engRow } = useLive ? await db.from("settings").select("ai_live_engine").eq("id", 1).maybeSingle() : { data: null };
    const liveEngine = (engRow as any)?.ai_live_engine ?? null;
    const { data: phraseRows } = useLive
      ? await db.from("tts_phrases").select("text").order("uses", { ascending: false }).limit(120)
      : { data: null };
    // ถามเรื่องสัตว์เลี้ยง:
    //  - ห้องเขียว (Check สถานะห้อง): ถามเฉพาะห้องที่ข้อมูลเดิมบอกว่าเลี้ยงสัตว์ได้ (ยืนยันว่ายังรับอยู่ไหม)
    //  - ห้องชมพู (Check ทรัพย์ใหม่): ฟอร์ม Pet = ได้ / ไม่แน่ใจ (หรือไม่ได้ใส่) → ถาม · Pet = ไม่ → ไม่ถาม
    //  - ข้อมูลลูกค้าพูดถึงสัตว์เลี้ยง → ถาม
    const askPet = lead.pet_friendly === true || (lead.segment === "new" && lead.pet_friendly !== false) || /สัตว์|หมา|แมว|สุนัข|\bpets?\b|\bdogs?\b|\bcats?\b/i.test(String((lead as any).customer_note ?? ""));
    const petKnown = askPet ? null : typeof lead.pet_friendly === "boolean" ? lead.pet_friendly : null;
    const audio: Record<string, string> = {};
    // "01" = ท่อนทักทายแบบเดิม (ก่อนแบ่ง 3 ท่อน) ใช้แทนได้จนกว่าจะอัปโหลด 01-1 ถึง 01-3
    for (const r of rows ?? []) if (STEPS[r.step_key] || r.step_key === "01") audio[r.step_key] = bucket.getPublicUrl(r.path).data.publicUrl;
    if (!(audio["01-1"] || audio["01"]) || !audio["02-2"]) throw new Error("ยังไม่มีไฟล์เสียงบทโทร (อย่างน้อยท่อนทักทาย 01-1 และ 02-2) ในหน้าบทโทร");

    const res = await fetch(`${base}/call`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-voice-secret": process.env.VOICE_SECRET },
      body: JSON.stringify({
        call_id: callId,
        phone: lead.phone,
        mode: "full", // ทั้งห้องทรัพย์ใหม่และทรัพย์เดิมใช้บทโทรชุดเดียวกัน
        // รู้แล้วจากฟอร์ม (Pet : Yes/No) → บอทข้ามคำถามเลี้ยงสัตว์
        pet_known: petKnown,
        ask_pet: askPet,
        audio,
        // ตอบคำถามนอกบท: ข้อมูลที่ทีมเขียนไว้ (หน้าบทโทร) + ข้อมูลห้องนี้ ให้ AI ใช้ตอบ
        faq: st?.ai_faq_on ? { text: String(st.ai_faq ?? "").slice(0, 6000), customer: (lead as any).customer_note ?? null, condo: lead.condo ?? "", rent: lead.rent ?? null } : null,
        // โหมดคุยสด (null = ใช้บทตายตัวตามเดิม) · knowledge = ข้อมูลเดียวกับกล่องตอบคำถามนอกบท
        live: useLive ? {
          condo: lead.condo ?? "", condo_say: (condo as any)?.tts_text ?? null, rent: lead.rent ?? null,
          segment: lead.segment ?? null, short: false, engine: liveEngine,
          pet_known: petKnown,
          ask_pet: askPet,
          knowledge: String((st as any)?.ai_faq ?? "").slice(0, 6000),
          customer: (lead as any).customer_note ?? null,
          phrases: (phraseRows ?? []).map((r: any) => String(r.text)),
        } : null,
        enabled: playlist.filter((p) => p.enabled).map((p) => p.key),
        titles: Object.fromEntries(Object.values(STEPS).map((s) => [s.key, s.text])),
        // ใส่ ?v=เวลาที่สร้าง → ถ้า "อ่านใหม่" หรืออัปโหลดทับ server เสียงจะโหลดไฟล์ใหม่ ไม่ใช้ของเก่าที่จำไว้
        condo_url: condo?.path ? `${bucket.getPublicUrl(condo.path).data.publicUrl}?v=${Date.parse(condo.generated_at ?? condo.updated_at ?? "") || 0}` : null,
        // เสียงราคาห้องของลีดนี้ (ไม่มี → ข้ามท่อนถามราคา)
        price_url: price?.path ? `${bucket.getPublicUrl(price.path).data.publicUrl}?v=${Date.parse(price.generated_at ?? price.updated_at ?? "") || 0}` : null,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`server เสียง: ${(await res.text().catch(() => "")).slice(0, 200) || res.status}`);
    return { providerCallId: callId };
  },
};
