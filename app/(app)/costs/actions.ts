"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/** ราคา Gemini ต่อ 1 ล้าน token + อัตราแลกเปลี่ยน (หน้าค่า AI) */
export async function saveAiRates(formData: FormData) {
  const n = (k: string) => { const v = Number(formData.get(k)); return Number.isFinite(v) && v >= 0 ? v : undefined; };
  const rates: any = { usd_thb: n("usd_thb") };
  for (const t of ["lite", "flash", "live"]) rates[t] = { text_in: n(`${t}.text_in`), audio_in: n(`${t}.audio_in`), out: n(`${t}.out`), audio_out: n(`${t}.audio_out`) };
  const supabase = await createClient();
  const { error } = await supabase.from("settings").update({ ai_rates: rates }).eq("id", 1);
  if (error) redirect("/costs/ai?err=" + encodeURIComponent(error.message.includes("ai_rates") ? "ยังไม่ได้รัน update_0023_ai_cost.sql ใน Supabase" : error.message));
  revalidatePath("/costs/ai");
  redirect("/costs/ai?saved=" + encodeURIComponent("บันทึกราคา AI แล้ว"));
}

/** ตั้งค่าโทรต่อนาที (หน้าค่าใช้จ่ายค่าโทร) */
export async function setCostRate(formData: FormData) {
  const rate = Number(formData.get("cost_per_min"));
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) redirect("/costs?err=" + encodeURIComponent("ค่าโทรต่อนาทีไม่ถูกต้อง"));
  const supabase = await createClient();
  const { error } = await supabase.from("settings").update({ cost_per_min: rate }).eq("id", 1);
  if (error) redirect("/costs?err=" + encodeURIComponent(error.message.includes("cost_per_min") ? "ยังไม่ได้รัน update_0018_cost.sql ใน Supabase" : error.message));
  revalidatePath("/costs");
  redirect("/costs?saved=" + encodeURIComponent(`บันทึกค่าโทร ${rate} บาท/นาที แล้ว`));
}
