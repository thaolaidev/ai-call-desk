"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { dispatchChat } from "@/lib/chat";
import { ingestLeads } from "@/lib/ingest";
import { normalizePhone } from "@/lib/phone";

const CHAT_MODES = { auto: "โทรทันที", queue: "รับเข้าคิว รอกดโทร", off: "ปิดรับ" } as const;

/** ปุ่มเลือกโหมดของห้องโทร (หน้าห้องโทร) · เปลี่ยนเป็น "โทรทันที" = เริ่มโทรห้องที่รออยู่เลย */
export async function setChatMode(formData: FormData) {
  const mode = String(formData.get("chat_mode")) as keyof typeof CHAT_MODES;
  const segment = formData.get("segment") === "new" ? "new" : "old";
  if (!(mode in CHAT_MODES)) redirect("/calling?err=" + encodeURIComponent("โหมดไม่ถูกต้อง"));
  const supabase = await createClient();
  const { data: room, error } = await supabase.from("call_rooms").update({ chat_mode: mode, updated_at: new Date().toISOString() }).eq("segment", segment).select("name").single();
  if (error) redirect("/calling?err=" + encodeURIComponent(error.message.includes("chat_mode") ? "ยังไม่ได้รัน update_0017_rooms.sql" : error.message));
  let note = "";
  if (mode === "auto") {
    const d = await dispatchChat(createAdminClient(), undefined, segment).catch((e) => ({ started: 0, waiting: undefined, errors: [String(e)] }));
    note = d.started ? ` · เริ่มโทร ${d.started} สาย` : d.waiting ? ` · ${d.waiting}` : "";
  }
  revalidatePath("/calling");
  redirect("/calling?saved=" + encodeURIComponent(`${room?.name ?? ""}: ${CHAT_MODES[mode]}${note}`));
}
export async function updateCampaign(formData: FormData) {
  const supabase = await createClient();
  const days = formData.getAll("call_days").map(Number);
  await supabase
    .from("settings")
    .update({
      call_start: String(formData.get("call_start") || "09:00"),
      call_end: String(formData.get("call_end") || "20:00"),
      call_days: days.length ? days : [1, 2, 3, 4, 5, 6],
      retry_gap_min: Math.max(15, Number(formData.get("retry_gap_min")) || 120),
      max_attempts: Math.min(10, Math.max(1, Number(formData.get("max_attempts")) || 3)),
      auto_queue: formData.get("auto_queue") === "on",
      stale_days: Math.min(365, Math.max(1, Number(formData.get("stale_days")) || 30)),
      new_days: Math.min(90, Math.max(1, Number(formData.get("new_days")) || 7)),
      sync_every_min: Math.min(1440, Math.max(5, Number(formData.get("sync_every_min")) || 30)),
      ...(formData.has("chat_recall_hours")
        ? { chat_recall_hours: Math.min(720, Math.max(0, Number(formData.get("chat_recall_hours") ?? 12))) }
        : {}),
    })
    .eq("id", 1);
  for (const seg of ["new", "old"]) {
    await supabase
      .from("call_rooms")
      .update({
        concurrency: Math.min(10, Math.max(0, Number(formData.get(`concurrency_${seg}`)) || 0)),
        daily_cap: Math.max(0, Number(formData.get(`daily_cap_${seg}`)) || 0),
        updated_at: new Date().toISOString(),
      })
      .eq("segment", seg);
  }
  revalidatePath("/calling");
  revalidatePath("/settings");
}

const WAITING = ["queued", "noanswer", "unclear", "callback"];

/** เอาห้องจากแชทออกจากคิวโทร (id เดียว หรือ all = ทั้งหมดที่รออยู่) · ห้องที่กำลังโทรอยู่ไม่แตะ */
export async function removeChatQueued(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const all = formData.get("all") === "1";
  const segment = formData.get("segment") === "new" ? "new" : formData.get("segment") === "old" ? "old" : null;
  if (!id && !all) redirect("/calling?err=" + encodeURIComponent("ไม่พบห้องที่จะลบ"));
  const supabase = await createClient();
  let q = supabase
    .from("leads")
    .update({ status: "new", chat_requested_at: null, next_call_at: null })
    .not("chat_requested_at", "is", null)
    .in("status", WAITING);
  if (!all) q = q.eq("id", id);
  else if (segment) q = q.eq("segment", segment);
  const { data, error } = await q.select("id");
  if (error) redirect("/calling?err=" + encodeURIComponent(error.message));
  revalidatePath("/calling");
  redirect("/calling?saved=" + encodeURIComponent(`ลบออกจากคิวแล้ว ${data?.length ?? 0} ห้อง`));
}

/** โทรซ้ำห้องนี้รอบถัดไปเลย (ไม่ต้องรอเวลาโทรซ้ำ) แล้วเติมสายทันทีถ้าห้องเปิดโทรทันที */
export async function callNow(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const supabase = await createClient();
  const { data, error } = await supabase.from("leads")
    .update({ next_call_at: new Date().toISOString() })
    .eq("id", id).in("status", ["noanswer", "unclear", "callback"]).select("segment").maybeSingle();
  if (error || !data) redirect("/calling?err=" + encodeURIComponent(error?.message ?? "ห้องนี้ไม่ได้รอโทรซ้ำแล้ว"));
  const d = await dispatchChat(createAdminClient(), undefined, data!.segment).catch(() => ({ started: 0, waiting: undefined as string | undefined }));
  revalidatePath("/calling");
  redirect("/calling?saved=" + encodeURIComponent(d.started ? "เริ่มโทรซ้ำแล้ว" : `เลื่อนมาโทรรอบถัดไปแล้ว${d.waiting ? ` · ${d.waiting}` : ""}`));
}

/** ข้อมูลลูกค้าของห้องนี้ (AI ใช้ตอบเจ้าของคู่กับข้อมูลกลางในหน้าบทโทร) */
export async function saveCustomerNote(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const note = String(formData.get("customer_note") ?? "").trim().slice(0, 500) || null;
  const supabase = await createClient();
  const { error } = await supabase.from("leads").update({ customer_note: note }).eq("id", id);
  if (error) redirect("/calling?err=" + encodeURIComponent(`${error.message} · ให้รัน update_0021_live.sql ก่อน`));
  revalidatePath("/calling");
  redirect("/calling?saved=" + encodeURIComponent("บันทึกข้อมูลลูกค้าแล้ว"));
}

/** เพิ่มห้องโทรเองจากหน้าห้องโทร (เบอร์ + ชื่อคอนโด + ราคา) → เข้าคิวของห้องนั้นเหมือนส่งมาจากแชท แล้วโทรทันทีถ้าห้องเปิดโทรทันที */
export async function addCallNow(formData: FormData) {
  const segment = formData.get("segment") === "old" ? "old" : "new";
  const phone = normalizePhone(String(formData.get("phone") ?? ""));
  const condo = String(formData.get("condo") ?? "").trim();
  const rent = Number(String(formData.get("rent") ?? "").replace(/[^\d]/g, "")) || null;
  const customer = String(formData.get("customer_note") ?? "").trim().slice(0, 500) || null;
  if (phone.replace(/\D/g, "").length < 9 || !condo) redirect("/calling?err=" + encodeURIComponent("ใส่เบอร์และชื่อคอนโดให้ครบ"));
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const db = createAdminClient();
  const { data: same } = await db.from("leads").select("id, status").eq("phone", phone).ilike("condo", condo).maybeSingle();
  if (same && ["queued", "calling"].includes(same.status)) redirect("/calling?err=" + encodeURIComponent(same.status === "calling" ? "AI กำลังโทรห้องนี้อยู่" : "ห้องนี้อยู่ในคิวแล้ว"));
  const ing = await ingestLeads(db, [{ phone, condo, rent, source: "เพิ่มเอง", segment, queue: true }]);
  if (ing.skipped.length) redirect("/calling?err=" + encodeURIComponent(ing.skipped[0].reason));
  const { error } = await db.from("leads")
    .update({ segment, chat_requested_at: new Date().toISOString(), chat_requested_by: auth?.user?.email?.split("@")[0] ?? "เพิ่มเอง", attempts: 0, next_call_at: null, ...(customer ? { customer_note: customer } : {}) })
    .eq("phone", phone).ilike("condo", condo).eq("status", "queued");
  if (error) redirect("/calling?err=" + encodeURIComponent(error.message));
  const d = await dispatchChat(db, undefined, segment).catch(() => ({ started: 0, waiting: undefined as string | undefined }));
  revalidatePath("/calling");
  redirect("/calling?saved=" + encodeURIComponent(d.started ? "เข้าคิวแล้ว เริ่มโทรเลย" : `เข้าคิวแล้ว${d.waiting ? ` · ${d.waiting}` : ""}`));
}
