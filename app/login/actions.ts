"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

export async function signIn(_: string | null, formData: FormData): Promise<string | null> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  });
  if (error) return "อีเมลหรือรหัสผ่านไม่ถูกต้อง";
  // กลับไปหน้าที่ค้างไว้ (เช่น หน้าอนุญาตการเชื่อมต่อ MCP) · รับเฉพาะ path ภายในเว็บ
  let next = "";
  try { next = new URL((await headers()).get("referer") ?? "").searchParams.get("next") ?? ""; } catch { /* ไม่มี = ไปหน้าแรก */ }
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
