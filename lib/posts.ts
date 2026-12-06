/**
 * งานหลักของบทความ (บันทึก / เผยแพร่ / ถอด) ใช้ร่วมกันระหว่างหน้าเว็บ (session ผู้ใช้) และ MCP (service role)
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { putArticle, type Post, type ApiErr } from "@/lib/content-api";

/** ข้อมูลบทความจากหน้าเขียน/จาก MCP */
export type PostInput = {
  id?: string | null; title: string; slug: string; keyword: string; meta: string; answer: string; content: string;
  category: string; tags: string; cover_url: string; cover_alt: string; related_condos: string; faqs: { q: string; a: string }[];
  noindex: boolean; publish_at: string | null; score: number;
};
export type ActionResult = { ok: boolean; id?: string; message?: string; fields?: Record<string, string>; url?: string | null };

const list = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
export const apiFail = (id: string, e: ApiErr): ActionResult => ({ ok: false, id, message: e.message, fields: e.fields });

export async function savePostRow(db: SupabaseClient, input: PostInput, status: Post["status"] | undefined, by: string | null): Promise<{ post?: Post; error?: ActionResult }> {
  const row = {
    title: input.title.trim(), slug: input.slug.trim().toLowerCase(), keyword: input.keyword.trim() || null, meta: input.meta.trim() || null,
    answer: input.answer.trim() || null, content: input.content, category: input.category, tags: list(input.tags).slice(0, 10),
    cover_url: input.cover_url.trim() || null, cover_alt: input.cover_alt.trim() || null, related_condos: list(input.related_condos),
    faqs: input.faqs.filter((f) => f.q.trim() || f.a.trim()), noindex: !!input.noindex,
    publish_at: input.publish_at ? new Date(input.publish_at).toISOString() : null, score: Math.round(input.score) || null,
    updated_by: by, updated_at: new Date().toISOString(), ...(status ? { status } : {}),
  };
  if (row.slug && !/^[a-z0-9-]{1,100}$/.test(row.slug)) return { error: { ok: false, message: "slug ใช้ได้แค่ a–z 0–9 และ -", fields: { slug: "ใช้ได้แค่ a–z 0–9 และ - (ไม่เกิน 100 ตัว)" } } };
  const q = input.id ? db.from("mkt_posts").update(row).eq("id", input.id) : db.from("mkt_posts").insert(row);
  const { data, error } = await q.select("*").single();
  if (error) {
    if (/mkt_posts_slug_uidx|duplicate key/.test(error.message)) return { error: { ok: false, message: "slug นี้มีบทความอื่นใช้แล้ว", fields: { slug: "มีบทความอื่นใช้ slug นี้แล้ว" } } };
    if (/mkt_posts/.test(error.message) && /does not exist|schema cache/.test(error.message)) return { error: { ok: false, message: "ยังไม่ได้สร้างตาราง mkt_posts — รัน update_0024_mkt_posts.sql ใน Supabase ก่อน" } };
    return { error: { ok: false, message: error.message } };
  }
  return { post: data as Post };
}

/** ช่องที่ต้องมีก่อนเผยแพร่ */
export function missingForPublish(input: Pick<PostInput, "title" | "slug" | "content" | "cover_url" | "cover_alt">) {
  const miss: Record<string, string> = {};
  if (!input.title.trim()) miss.title = "ต้องมีชื่อบทความ";
  if (!input.slug.trim()) miss.slug = "ต้องมี slug";
  if (!input.content.trim()) miss.content = "ต้องมีเนื้อหา";
  if (input.cover_url.trim() && !input.cover_alt.trim()) miss.cover_alt = "มีรูปปกแล้วต้องมีคำอธิบายรูป (alt)";
  return miss;
}

/** ส่งบทความที่บันทึกแล้วขึ้น thaolai.com แล้วอัปเดตสถานะ */
export async function publishSaved(db: SupabaseClient, post: Post): Promise<ActionResult> {
  const future = !!post.publish_at && new Date(post.publish_at).getTime() > Date.now() + 60_000;
  const r = await putArticle(post, "published");
  if (!r.ok) {
    await db.from("mkt_posts").update({ sync_error: r.error.message }).eq("id", post.id);
    return apiFail(post.id, r.error);
  }
  await db.from("mkt_posts").update({
    status: future ? "scheduled" : "published", remote_url: r.data?.url ?? post.remote_url, synced_at: new Date().toISOString(), sync_error: null,
    publish_at: post.publish_at ?? r.data?.published_at ?? new Date().toISOString(),
  }).eq("id", post.id);
  return { ok: true, id: post.id, url: r.data?.url ?? post.remote_url ?? null, message: future ? "ตั้งเวลาเผยแพร่แล้ว" : "เผยแพร่ขึ้น thaolai.com แล้ว" };
}

/** ถอดจากเว็บ (ส่งเป็น draft) แต่ยังเก็บบทความไว้ */
export async function unpublishSaved(db: SupabaseClient, post: Post): Promise<ActionResult> {
  if (post.synced_at) {
    const r = await putArticle(post, "draft");
    if (!r.ok) { await db.from("mkt_posts").update({ sync_error: r.error.message }).eq("id", post.id); return apiFail(post.id, r.error); }
  }
  await db.from("mkt_posts").update({ status: "draft", synced_at: new Date().toISOString(), sync_error: null }).eq("id", post.id);
  return { ok: true, id: post.id, message: "ถอดบทความออกจากเว็บแล้ว (ยังเก็บร่างไว้)" };
}
