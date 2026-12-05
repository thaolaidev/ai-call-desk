"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { putArticle, deleteArticle, listArticles, uploadMedia, htmlToMd, type Post, type ApiErr } from "@/lib/content-api";

/** ข้อมูลจากหน้าเขียนบทความ */
export type PostInput = {
  id?: string | null; title: string; slug: string; keyword: string; meta: string; answer: string; content: string;
  category: string; tags: string; cover_url: string; cover_alt: string; related_condos: string; faqs: { q: string; a: string }[];
  noindex: boolean; publish_at: string | null; score: number;
};
export type ActionResult = { ok: boolean; id?: string; message?: string; fields?: Record<string, string>; url?: string | null };

const list = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const refresh = () => { revalidatePath("/marketing/posts"); revalidatePath("/marketing/calendar"); revalidatePath("/marketing/keywords"); };

async function save(input: PostInput, status?: Post["status"]): Promise<{ post?: Post; error?: ActionResult }> {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  const row = {
    title: input.title.trim(), slug: input.slug.trim().toLowerCase(), keyword: input.keyword.trim() || null, meta: input.meta.trim() || null,
    answer: input.answer.trim() || null, content: input.content, category: input.category, tags: list(input.tags).slice(0, 10),
    cover_url: input.cover_url.trim() || null, cover_alt: input.cover_alt.trim() || null, related_condos: list(input.related_condos),
    faqs: input.faqs.filter((f) => f.q.trim() || f.a.trim()), noindex: !!input.noindex,
    publish_at: input.publish_at ? new Date(input.publish_at).toISOString() : null, score: Math.round(input.score) || null,
    updated_by: auth.user?.email ?? null, updated_at: new Date().toISOString(), ...(status ? { status } : {}),
  };
  if (row.slug && !/^[a-z0-9-]{1,100}$/.test(row.slug)) return { error: { ok: false, message: "slug ใช้ได้แค่ a–z 0–9 และ -", fields: { slug: "ใช้ได้แค่ a–z 0–9 และ - (ไม่เกิน 100 ตัว)" } } };
  const q = input.id ? sb.from("mkt_posts").update(row).eq("id", input.id) : sb.from("mkt_posts").insert(row);
  const { data, error } = await q.select("*").single();
  if (error) {
    if (/mkt_posts_slug_uidx|duplicate key/.test(error.message)) return { error: { ok: false, message: "slug นี้มีบทความอื่นใช้แล้ว", fields: { slug: "มีบทความอื่นใช้ slug นี้แล้ว" } } };
    if (/mkt_posts/.test(error.message) && /does not exist|schema cache/.test(error.message)) return { error: { ok: false, message: "ยังไม่ได้สร้างตาราง mkt_posts — รัน update_0024_mkt_posts.sql ใน Supabase ก่อน" } };
    return { error: { ok: false, message: error.message } };
  }
  return { post: data as Post };
}

const apiFail = (id: string, e: ApiErr): ActionResult => ({ ok: false, id, message: e.message, fields: e.fields });

/** บันทึกร่าง / ส่งตรวจ (เก็บที่นี่อย่างเดียว ยังไม่ขึ้นเว็บ) · ถ้าบทความเคยขึ้นเว็บแล้ว ยังแสดงบนเว็บต่อ (แก้แล้วต้องกดเผยแพร่อีกครั้ง) */
export async function savePost(input: PostInput, mode: "draft" | "review" = "draft"): Promise<ActionResult> {
  const sb = await createClient();
  let status: Post["status"] | undefined = mode;
  if (input.id) {
    const { data } = await sb.from("mkt_posts").select("status").eq("id", input.id).single();
    if (data?.status === "published" || data?.status === "scheduled") status = undefined; // บันทึกการแก้ แต่ไม่ถอดจากเว็บ
  }
  const { post, error } = await save(input, status);
  if (error) return error;
  refresh();
  return { ok: true, id: post!.id, message: status ? (mode === "review" ? "ส่งตรวจแล้ว" : "บันทึกร่างแล้ว") : "บันทึกแล้ว · กด “อัปเดตบนเว็บ” เพื่อให้หน้าเว็บเปลี่ยนตาม" };
}

/** เผยแพร่ขึ้น thaolai.com (ตอนนี้ หรือ ตั้งเวลาเมื่อ publish_at อยู่ในอนาคต) */
export async function publishPost(input: PostInput): Promise<ActionResult> {
  const miss: Record<string, string> = {};
  if (!input.title.trim()) miss.title = "ต้องมีชื่อบทความ";
  if (!input.slug.trim()) miss.slug = "ต้องมี slug";
  if (!input.content.trim()) miss.content = "ต้องมีเนื้อหา";
  if (input.cover_url.trim() && !input.cover_alt.trim()) miss.cover_alt = "มีรูปปกแล้วต้องมีคำอธิบายรูป (alt)";
  if (Object.keys(miss).length) return { ok: false, id: input.id ?? undefined, message: "กรอกข้อมูลให้ครบก่อนเผยแพร่", fields: miss };
  const future = !!input.publish_at && new Date(input.publish_at).getTime() > Date.now() + 60_000;
  const { post, error } = await save(input);
  if (error) return error;
  const sb = await createClient();
  const r = await putArticle(post!, "published");
  if (!r.ok) {
    await sb.from("mkt_posts").update({ sync_error: r.error.message }).eq("id", post!.id);
    refresh();
    return apiFail(post!.id, r.error);
  }
  await sb.from("mkt_posts").update({
    status: future ? "scheduled" : "published", remote_url: r.data?.url ?? post!.remote_url, synced_at: new Date().toISOString(), sync_error: null,
    publish_at: post!.publish_at ?? r.data?.published_at ?? new Date().toISOString(),
  }).eq("id", post!.id);
  refresh();
  return { ok: true, id: post!.id, url: r.data?.url ?? null, message: future ? "ตั้งเวลาเผยแพร่แล้ว" : "เผยแพร่ขึ้น thaolai.com แล้ว" };
}

/** ถอดจากเว็บ (ส่งเป็น draft = ไม่แสดงสาธารณะ ไม่อยู่ใน sitemap) แต่ยังเก็บบทความไว้แก้ต่อ */
export async function unpublishPost(input: PostInput): Promise<ActionResult> {
  const { post, error } = await save(input);
  if (error) return error;
  const sb = await createClient();
  if (post!.synced_at) {
    const r = await putArticle(post!, "draft");
    if (!r.ok) { await sb.from("mkt_posts").update({ sync_error: r.error.message }).eq("id", post!.id); refresh(); return apiFail(post!.id, r.error); }
  }
  await sb.from("mkt_posts").update({ status: "draft", synced_at: new Date().toISOString(), sync_error: null }).eq("id", post!.id);
  refresh();
  return { ok: true, id: post!.id, message: "ถอดบทความออกจากเว็บแล้ว (ยังเก็บร่างไว้)" };
}

/** ลบบทความ · ถ้าเคยขึ้นเว็บ ลบบน thaolai.com ด้วย (redirectTo = ทำ 301 ไปหน้าอื่น) */
export async function deletePost(id: string, redirectTo?: string): Promise<ActionResult> {
  const sb = await createClient();
  const { data } = await sb.from("mkt_posts").select("synced_at").eq("id", id).single();
  if (data?.synced_at) {
    const r = await deleteArticle(id, redirectTo?.trim() || undefined);
    if (!r.ok && r.error.status !== 404) return apiFail(id, r.error);
  }
  await sb.from("mkt_posts").update({ status: "deleted", updated_at: new Date().toISOString() }).eq("id", id);
  refresh();
  return { ok: true, id, message: "ลบบทความแล้ว" };
}

/** อัปโหลดรูป (ปก/ในเนื้อหา) ขึ้น thaolai.com → ได้ URL กลับมา */
export async function uploadImage(formData: FormData): Promise<{ ok: boolean; url?: string; message?: string }> {
  const file = formData.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, message: "ยังไม่ได้เลือกไฟล์" };
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return { ok: false, message: "ใช้ได้เฉพาะ jpg / png / webp" };
  if (file.size > 5 * 1024 * 1024) return { ok: false, message: "รูปใหญ่เกิน 5 MB" };
  const r = await uploadMedia(file);
  return r.ok ? { ok: true, url: r.data.url } : { ok: false, message: r.error.message };
}

/** ดึงบทความที่อยู่บน thaolai.com (ผ่าน API นี้) เข้ามาเก็บ · บทความที่มีอยู่แล้วจะอัปเดต URL/สถานะ ไม่ทับเนื้อหาที่แก้ไว้ */
export async function importFromThaolai(): Promise<ActionResult> {
  const sb = await createClient();
  const { data: mine } = await sb.from("mkt_posts").select("id");
  const have = new Set((mine ?? []).map((x: { id: string }) => x.id));
  let page = 1, added = 0, updated = 0;
  for (; page <= 20; page++) {
    const r = await listArticles(page, 50);
    if (!r.ok) return { ok: false, message: r.error.message };
    const items = r.data?.items ?? [];
    for (const a of items) {
      const id = a.external_id ?? a.id;
      if (!id || !/^[0-9a-f-]{36}$/i.test(String(id))) continue;
      const status = a.status === "published" ? (a.published_at && Date.parse(a.published_at) > Date.now() ? "scheduled" : "published") : "draft";
      if (have.has(id)) {
        await sb.from("mkt_posts").update({ remote_url: a.url ?? null, synced_at: new Date().toISOString(), status }).eq("id", id);
        updated++;
      } else {
        await sb.from("mkt_posts").insert({
          id, title: a.title ?? "", slug: a.slug ?? "", content: htmlToMd(a.content_html ?? ""), meta: a.meta_description ?? a.excerpt ?? null,
          answer: null, category: a.category ?? "owner-guide", tags: Array.isArray(a.tags) ? a.tags : [],
          cover_url: a.cover_image?.url ?? null, cover_alt: a.cover_image?.alt ?? null,
          related_condos: Array.isArray(a.related_condos) ? a.related_condos : [],
          faqs: Array.isArray(a.faqs) ? a.faqs.map((f: any) => ({ q: f.question ?? "", a: f.answer ?? "" })) : [],
          noindex: !!a.noindex, status, publish_at: a.published_at ?? null, remote_url: a.url ?? null, synced_at: new Date().toISOString(),
        });
        added++;
      }
    }
    if (!items.length || page * 50 >= (r.data?.total ?? 0)) break;
  }
  refresh();
  return { ok: true, message: `ดึงจาก thaolai.com แล้ว · เพิ่มใหม่ ${added} · อัปเดต ${updated}` };
}
