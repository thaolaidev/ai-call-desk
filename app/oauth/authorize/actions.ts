"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { sign, safeRedirect, now } from "@/lib/oauth";

/** ทีมกด "อนุญาต" → ออก code (อายุ 5 นาที) แล้วส่งกลับไปที่โปรแกรม */
export async function decide(formData: FormData) {
  const ru = String(formData.get("redirect_uri") ?? "");
  const state = String(formData.get("state") ?? "");
  const target = safeRedirect(ru);
  if (!target) redirect("/");
  if (state) target!.searchParams.set("state", state);
  if (formData.get("allow") !== "1") { target!.searchParams.set("error", "access_denied"); redirect(target!.toString()); }
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  const { data: team } = await sb.rpc("is_team");
  if (!user || !team) redirect("/login");
  const code = sign({ t: "code", sub: user!.email ?? user!.id, cid: String(formData.get("client_id") ?? ""), ru, cc: String(formData.get("code_challenge") ?? ""), exp: now() + 300 });
  target!.searchParams.set("code", code);
  redirect(target!.toString());
}
