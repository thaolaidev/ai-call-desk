"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { deleteArticle, listArticles, uploadMedia, htmlToMd, type Post } from "@/lib/content-api";

export type { PostInput, ActionResult } from "@/lib/posts";
import { savePostRow, publishSaved, unpublishSaved, missingForPublish, apiFail, type PostInput, type ActionResult } from "@/lib/posts";

const refresh = () => { revalidatePath("/marketing/posts"); revalidatePath("/marketing/calendar"); revalidatePath("/marketing/keywords"); };

async function save(input: PostInput, status?: Post["status"]): Promise<{ post?: Post; error?: ActionResult }> {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  return savePostRow(sb, input, status, auth.user?.email ?? null);
}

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
  const miss = missingForPublish(input);
  if (Object.keys(miss).length) return { ok: false, id: input.id ?? undefined, message: "กรอกข้อมูลให้ครบก่อนเผยแพร่", fields: miss };
  const { post, error } = await save(input);
  if (error) return error;
  const r = await publishSaved(await createClient(), post!);
  refresh();
  return r;
}

/** ถอดจากเว็บ (ส่งเป็น draft = ไม่แสดงสาธารณะ ไม่อยู่ใน sitemap) แต่ยังเก็บบทความไว้แก้ต่อ */
export async function unpublishPost(input: PostInput): Promise<ActionResult> {
  const { post, error } = await save(input);
  if (error) return error;
  const r = await unpublishSaved(await createClient(), post!);
  refresh();
  return r;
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
