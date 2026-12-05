import Link from "next/link";
import { Top } from "@/components/Top";
import { PostEditor, type EditorInit } from "@/components/mkt/PostEditor";
import { createClient } from "@/lib/supabase/server";
import { CATEGORIES, contentReady, type Post } from "@/lib/content-api";

export const dynamic = "force-dynamic";

export default async function NewPost({ searchParams }: { searchParams: Promise<{ kw?: string; edit?: string }> }) {
  const sp = await searchParams;
  let p: Post | null = null;
  if (sp.edit && /^[0-9a-f-]{36}$/i.test(sp.edit)) {
    const sb = await createClient();
    const { data } = await sb.from("mkt_posts").select("*").eq("id", sp.edit).neq("status", "deleted").maybeSingle();
    p = (data as Post) ?? null;
  }
  const init: EditorInit = {
    id: p?.id ?? null, title: p?.title ?? "", slug: p?.slug ?? "", keyword: p?.keyword ?? sp.kw ?? "", meta: p?.meta ?? "", answer: p?.answer ?? "",
    content: p?.content ?? "", category: p?.category ?? CATEGORIES[0][0], tags: (p?.tags ?? []).join(", "), cover_url: p?.cover_url ?? "",
    cover_alt: p?.cover_alt ?? "", related_condos: (p?.related_condos ?? []).join(", "), faqs: Array.isArray(p?.faqs) ? p!.faqs : [],
    noindex: !!p?.noindex, publish_at: p?.publish_at ?? null, status: p?.status ?? "draft", remote_url: p?.remote_url ?? null,
    sync_error: p?.sync_error ?? null, synced_at: p?.synced_at ?? null,
  };
  return (
    <>
      <Top title={p ? "แก้ไขบทความ" : "เขียนบทความ"} sub="มีตัวช่วย SEO / AEO ระหว่างเขียน · เผยแพร่แล้วยิงขึ้น thaolai.com/blog"><Link className="btn sm" href="/marketing/posts">← บทความทั้งหมด</Link></Top>
      <div className="view">
        {sp.edit && !p && <p className="banner err">ไม่พบบทความนี้ (อาจถูกลบไปแล้ว)</p>}
        <PostEditor key={p?.id ?? "new"} init={init} categories={CATEGORIES} apiReady={contentReady()} />
      </div>
    </>
  );
}
