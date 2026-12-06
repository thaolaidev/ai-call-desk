/**
 * เครื่องมือ MCP สำหรับเขียนและเผยแพร่บทความขึ้น thaolai.com (ตามโครงและเกณฑ์ SEO/AEO เดียวกับหน้าเขียนบทความ)
 * - บทความที่ AI สร้างบันทึกเป็นร่างก่อนเสมอ · เผยแพร่ได้เมื่อคะแนน SEO ถึงเกณฑ์ (MCP_MIN_SEO_SCORE ค่าเริ่มต้น 70)
 * - ปิดการเผยแพร่โดย AI ได้ด้วย MCP_CAN_PUBLISH=false → บทความไปรอที่ "รอตรวจ" ให้คนกดเผยแพร่เอง
 * - AI แก้บทความที่คนเผยแพร่ไว้ไม่ได้ (แก้ได้เฉพาะร่าง/รอตรวจ และบทความที่ AI สร้างเอง)
 */
import { createAdminClient } from "@/lib/supabase/admin";
import { CATEGORIES, contentReady, type Post } from "@/lib/content-api";
import { seoCheck, toSlug } from "@/lib/seo-score";
import { savePostRow, publishSaved, unpublishSaved, missingForPublish, type PostInput } from "@/lib/posts";

type Args = Record<string, any>;
export type McpTool = { name: string; description: string; inputSchema: Record<string, unknown>; readOnly?: boolean; run: (a: Args) => Promise<unknown> };

const BY = "mcp";
const minScore = () => { const n = Number(process.env.MCP_MIN_SEO_SCORE); return Number.isFinite(n) && n > 0 ? Math.min(100, n) : 70; };
const canPublish = () => String(process.env.MCP_CAN_PUBLISH ?? "true").toLowerCase() !== "false";
const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === "string" ? v.split(/[,\n]/) : []).map((x) => x.trim()).filter(Boolean);
const faqsIn = (v: unknown) => (Array.isArray(v) ? v : []).map((f: any) => ({ q: String(f?.question ?? f?.q ?? "").trim(), a: String(f?.answer ?? f?.a ?? "").trim() })).filter((f) => f.q || f.a).slice(0, 15);

function scoreOf(p: { keyword?: string | null; title: string; slug: string; meta?: string | null; answer?: string | null; content: string; cover_url?: string | null; cover_alt?: string | null; faqs: { q: string; a: string }[] }) {
  const r = seoCheck({ keyword: p.keyword ?? "", title: p.title, slug: p.slug, meta: p.meta ?? "", answer: p.answer ?? "", content: p.content, cover_url: p.cover_url ?? "", cover_alt: p.cover_alt ?? "", faqs: p.faqs });
  return { score: r.score, words: r.nWords, passed: r.checks.filter((c) => c.ok === true).map((c) => c.t), to_fix: r.checks.filter((c) => c.ok !== true).map((c) => `${c.ok === "wa" ? "ควรปรับ" : "ยังไม่ผ่าน"}: ${c.t}`) };
}
const postOut = (p: Post) => ({
  id: p.id, status: p.status, title: p.title, slug: p.slug, url_on_web: p.remote_url, keyword: p.keyword, meta_description: p.meta, short_answer: p.answer,
  category: p.category, tags: p.tags, cover_url: p.cover_url, cover_alt: p.cover_alt, related_condos: p.related_condos, noindex: p.noindex, publish_at: p.publish_at,
  faqs: (p.faqs ?? []).map((f) => ({ question: f.q, answer: f.a })), content_markdown: p.content, sync_error: p.sync_error, last_edited_by: (p as any).updated_by ?? null,
  seo: scoreOf({ ...p, faqs: p.faqs ?? [] }),
});

export const GUIDELINES = `# คู่มือเขียนบทความ thaolai.com (เท่าไหร่ดอทคอม)
เว็บนายหน้าให้เช่าคอนโดในกรุงเทพฯ ผู้อ่านหลัก: เจ้าของห้องที่อยากปล่อยเช่า และคนที่หาคอนโดเช่า · เขียนภาษาไทย สุภาพ อ่านง่าย ตรงประเด็น

## ขั้นตอน
1. เลือกคีย์เวิร์ดหลัก 1 คำ (ดูจาก marketing_overview → near_page_one / top_queries หรือ owner_questions)
2. เรียก save_post (บันทึกเป็นร่าง) → ดูคะแนน seo และรายการ to_fix
3. แก้จนคะแนน ≥ ${minScore()} แล้วเรียก save_post อีกครั้งด้วย id เดิม
4. เรียก publish_post เพื่อขึ้นเว็บ (หรือส่ง publish_at เป็นเวลาในอนาคตเพื่อตั้งเวลา)

## โครงบทความ (เว็บสร้าง H1 จาก title เอง)
- title: 30–60 ตัวอักษร มีคีย์เวิร์ด · ควรเป็นคำถามที่คนค้นหา (มี "ไหม/อะไร/อย่างไร/เท่าไหร่")
- slug: ภาษาอังกฤษตัวเล็ก a–z 0–9 และ - เท่านั้น สั้น สื่อความหมาย เช่น condo-rental-tax-guide
- meta_description: 70–160 ตัวอักษร มีคีย์เวิร์ด ชวนให้คลิก
- short_answer: ตอบคำถามใน title ให้จบใน 2–3 ประโยค ไม่เกิน 60 คำ มีคีย์เวิร์ด (ขึ้นเป็นย่อหน้าแรกตัวหนา · AI/Google ดึงไปตอบ)
- content_markdown: 800 คำขึ้นไป · ห้ามมี "# " (H1) ในเนื้อหา
  - หัวข้อใหญ่ใช้ "## " อย่างน้อย 2 หัวข้อ · หัวข้อย่อย "### "
  - ย่อหน้าคั่นด้วยบรรทัดว่าง · รายการใช้ "- " หรือ "1. " · ตัวหนา **ข้อความ** · คำพูด/หมายเหตุ "> "
  - ลิงก์ภายในอย่างน้อย 1 ลิงก์: [ดูคอนโดให้เช่า](/assets) หรือบทความอื่น [ชื่อ](/blog/slug)
  - รูปในเนื้อหา: ![คำอธิบายรูป](https://...) (ต้องมีคำอธิบายรูปเสมอ)
- faqs: 3–15 ข้อ [{question, answer}] คำตอบเป็นข้อความธรรมดา สั้น ตรงคำถาม (เว็บสร้าง FAQPage schema ให้)
- category: ${CATEGORIES.map(([k, l]) => `${k} (${l})`).join(" · ")}
- tags: ไม่เกิน 10 คำ
- cover_url + cover_alt: รูปปก 1200×630 (ถ้ามีรูปต้องมี cover_alt) · ไม่มีรูปก็ได้ แต่คะแนนจะหายไป 1 ข้อ
- related_condos: รหัส/slug คอนโดบน thaolai.com ที่เกี่ยวข้อง (ถ้าไม่รู้ ไม่ต้องใส่)

## กติกาเนื้อหา
- ห้ามแต่งตัวเลข สถิติ ราคา กฎหมาย หรือคำพูดของบุคคลที่ไม่แน่ใจ · เรื่องภาษี/กฎหมายให้เขียนตามหลักทั่วไปและแนะนำให้ตรวจสอบกับหน่วยงาน/ผู้เชี่ยวชาญ
- ห้ามคัดลอกเนื้อหาจากเว็บอื่น · ห้ามพูดถึงคู่แข่งในทางเสีย · ห้ามสัญญาเกินจริง
- อ้างถึงบริษัทว่า "เท่าไหร่ดอทคอม" หรือ "Thaolai.com" · ปิดท้ายด้วยชวนให้ฝากห้อง/หาห้องกับเรา พร้อมลิงก์ /assets
- 1 บทความ = 1 คีย์เวิร์ดหลัก (เช็กด้วย list_posts ว่ายังไม่มีบทความคีย์เวิร์ดซ้ำ)`;

export const CONTENT_TOOLS: McpTool[] = [
  {
    name: "content_guidelines",
    description: "คู่มือโครงบทความและเกณฑ์ SEO/AEO ของ thaolai.com — เรียกก่อนเขียนบทความทุกครั้ง",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run() { return { guidelines: GUIDELINES, min_seo_score_to_publish: minScore(), ai_can_publish: canPublish(), content_api_connected: contentReady() }; },
  },
  {
    name: "get_post",
    description: "อ่านบทความ 1 บทความแบบเต็ม (เนื้อหา Markdown, FAQ, สถานะ, URL บนเว็บ) พร้อมคะแนน SEO และสิ่งที่ต้องแก้",
    inputSchema: { type: "object", required: ["id"], additionalProperties: false, properties: { id: { type: "string", description: "id จาก list_posts หรือ save_post" } } },
    async run(a) {
      const { data, error } = await createAdminClient().from("mkt_posts").select("*").eq("id", String(a.id)).neq("status", "deleted").maybeSingle();
      if (error) throw new Error(error.message);
      return data ? postOut(data as Post) : { error: "ไม่พบบทความนี้" };
    },
  },
  {
    name: "save_post",
    readOnly: false,
    description: "สร้างบทความใหม่ (ไม่ใส่ id) หรือแก้บทความเดิม (ใส่ id) · บันทึกเป็นร่าง ยังไม่ขึ้นเว็บ · คืนคะแนน SEO และ to_fix ให้แก้ต่อ · ทำตาม content_guidelines",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["title", "keyword", "content_markdown"],
      properties: {
        id: { type: "string", description: "ใส่เมื่อแก้บทความเดิม" },
        title: { type: "string", description: "ชื่อบทความ (H1) 30–60 ตัวอักษร มีคีย์เวิร์ด" },
        slug: { type: "string", description: "a–z 0–9 และ - (ไม่ใส่ = สร้างจาก title ถ้าเป็นภาษาอังกฤษ ไม่งั้นต้องใส่)" },
        keyword: { type: "string", description: "คีย์เวิร์ดหลัก 1 คำ" },
        meta_description: { type: "string", description: "70–160 ตัวอักษร มีคีย์เวิร์ด" },
        short_answer: { type: "string", description: "คำตอบสั้นย่อหน้าแรก ไม่เกิน 60 คำ" },
        content_markdown: { type: "string", description: "เนื้อหา Markdown (## หัวข้อ, ### หัวข้อย่อย, - รายการ, [ลิงก์](/assets)) ห้ามมี # H1" },
        category: { type: "string", enum: CATEGORIES.map(([k]) => k) },
        tags: { type: "array", items: { type: "string" }, maxItems: 10 },
        faqs: { type: "array", maxItems: 15, items: { type: "object", required: ["question", "answer"], properties: { question: { type: "string" }, answer: { type: "string" } } } },
        cover_url: { type: "string", description: "URL รูปปก (https)" },
        cover_alt: { type: "string", description: "คำอธิบายรูปปก (ต้องมีถ้ามีรูป)" },
        related_condos: { type: "array", items: { type: "string" } },
        noindex: { type: "boolean", description: "true = ไม่ให้ Google เก็บ (ใช้ตอนทดสอบ)" },
        publish_at: { type: "string", description: "ISO 8601 เช่น 2026-12-10T09:00:00+07:00 (วันที่วางแผน/ตั้งเวลา)" },
      },
    },
    async run(a) {
      const db = createAdminClient();
      let existing: Post | null = null;
      if (a.id) {
        const { data } = await db.from("mkt_posts").select("*").eq("id", String(a.id)).neq("status", "deleted").maybeSingle();
        if (!data) return { ok: false, error: "ไม่พบบทความนี้" };
        existing = data as Post;
        const mine = String((existing as any).updated_by ?? "").startsWith(BY);
        if (!mine && (existing.status === "published" || existing.status === "scheduled")) return { ok: false, error: "บทความนี้คนในทีมเผยแพร่ไว้ AI แก้ไม่ได้ — ให้ทีมแก้ในหน้าเว็บ หรือสร้างบทความใหม่" };
      }
      const title = String(a.title ?? existing?.title ?? "").trim();
      const slug = String(a.slug ?? existing?.slug ?? "").trim().toLowerCase() || toSlug(title);
      const faqs = a.faqs !== undefined ? faqsIn(a.faqs) : existing?.faqs ?? [];
      const input: PostInput = {
        id: existing?.id ?? null, title, slug, keyword: String(a.keyword ?? existing?.keyword ?? ""), meta: String(a.meta_description ?? existing?.meta ?? ""),
        answer: String(a.short_answer ?? existing?.answer ?? ""), content: String(a.content_markdown ?? existing?.content ?? "").replace(/^#\s+.*\n+/, ""),
        category: CATEGORIES.some(([k]) => k === a.category) ? a.category : existing?.category ?? CATEGORIES[0][0],
        tags: (a.tags !== undefined ? arr(a.tags) : existing?.tags ?? []).join(", "), cover_url: String(a.cover_url ?? existing?.cover_url ?? ""),
        cover_alt: String(a.cover_alt ?? existing?.cover_alt ?? ""), related_condos: (a.related_condos !== undefined ? arr(a.related_condos) : existing?.related_condos ?? []).join(", "),
        faqs, noindex: typeof a.noindex === "boolean" ? a.noindex : !!existing?.noindex, publish_at: a.publish_at ? String(a.publish_at) : existing?.publish_at ?? null, score: 0,
      };
      if (!/^[a-z0-9-]{3,100}$/.test(slug)) return { ok: false, error: "ต้องใส่ slug เป็นภาษาอังกฤษตัวเล็ก a–z 0–9 และ - (เช่น condo-rental-tax-guide)" };
      if (input.publish_at && Number.isNaN(Date.parse(input.publish_at))) return { ok: false, error: "publish_at ต้องเป็นวันเวลา ISO 8601 เช่น 2026-12-10T09:00:00+07:00" };
      const seo = scoreOf({ ...input, faqs });
      input.score = seo.score;
      const keepLive = existing && (existing.status === "published" || existing.status === "scheduled");
      const { post, error } = await savePostRow(db, input, keepLive ? undefined : "draft", BY);
      if (error) return { ok: false, error: error.message, fields: error.fields };
      return {
        ok: true, id: post!.id, status: post!.status, seo,
        next: seo.score >= minScore()
          ? (keepLive ? "บันทึกแล้ว · เรียก publish_post เพื่ออัปเดตหน้าเว็บ" : "คะแนนผ่านเกณฑ์ · เรียก publish_post เพื่อขึ้นเว็บได้")
          : `คะแนน ${seo.score} ยังไม่ถึง ${minScore()} · แก้ตาม to_fix แล้วเรียก save_post อีกครั้งด้วย id นี้`,
      };
    },
  },
  {
    name: "publish_post",
    readOnly: false,
    description: "เผยแพร่บทความ (ที่บันทึกด้วย save_post แล้ว) ขึ้น thaolai.com/blog · ถ้า publish_at อยู่ในอนาคต = ตั้งเวลา · ต้องมีคะแนน SEO ถึงเกณฑ์",
    inputSchema: { type: "object", required: ["id"], additionalProperties: false, properties: { id: { type: "string" }, publish_at: { type: "string", description: "ISO 8601 (ไม่ใส่ = ใช้ค่าที่บันทึกไว้ หรือเผยแพร่ทันที)" } } },
    async run(a) {
      const db = createAdminClient();
      const { data } = await db.from("mkt_posts").select("*").eq("id", String(a.id)).neq("status", "deleted").maybeSingle();
      if (!data) return { ok: false, error: "ไม่พบบทความนี้" };
      let post = data as Post;
      const mine = String((post as any).updated_by ?? "").startsWith(BY);
      if (!mine && (post.status === "published" || post.status === "scheduled")) return { ok: false, error: "บทความนี้คนในทีมเผยแพร่ไว้ AI แก้ไม่ได้" };
      const miss = missingForPublish({ title: post.title, slug: post.slug, content: post.content, cover_url: post.cover_url ?? "", cover_alt: post.cover_alt ?? "" });
      if (Object.keys(miss).length) return { ok: false, error: "ข้อมูลยังไม่ครบ", fields: miss };
      const seo = scoreOf({ ...post, faqs: post.faqs ?? [] });
      if (seo.score < minScore()) return { ok: false, error: `คะแนน SEO ${seo.score} ยังไม่ถึงเกณฑ์ ${minScore()} · แก้ตาม to_fix ด้วย save_post ก่อน`, seo };
      if (a.publish_at) {
        if (Number.isNaN(Date.parse(String(a.publish_at)))) return { ok: false, error: "publish_at ต้องเป็น ISO 8601" };
        await db.from("mkt_posts").update({ publish_at: new Date(String(a.publish_at)).toISOString() }).eq("id", post.id);
        post = { ...post, publish_at: new Date(String(a.publish_at)).toISOString() };
      }
      if (!canPublish()) {
        await db.from("mkt_posts").update({ status: "review", updated_by: BY }).eq("id", post.id);
        return { ok: true, id: post.id, status: "review", message: "ตั้งค่าไว้ให้คนตรวจก่อน · บทความไปรอที่ “รอตรวจ” ในหน้าบทความ ให้ทีมกดเผยแพร่" };
      }
      if (!contentReady()) return { ok: false, error: "ยังไม่ได้เชื่อม API บทความของ thaolai.com (THAOLAI_CONTENT_API / THAOLAI_CONTENT_KEY)" };
      const r = await publishSaved(db, post);
      if (r.ok) await db.from("mkt_posts").update({ updated_by: BY }).eq("id", post.id);
      return r.ok ? { ok: true, id: post.id, url: r.url, message: r.message, seo_score: seo.score } : { ok: false, error: r.message, fields: r.fields };
    },
  },
  {
    name: "unpublish_post",
    readOnly: false,
    description: "ถอดบทความที่ AI เผยแพร่ออกจากเว็บ (กลับเป็นร่าง ยังเก็บไว้แก้ต่อได้)",
    inputSchema: { type: "object", required: ["id"], additionalProperties: false, properties: { id: { type: "string" } } },
    async run(a) {
      const db = createAdminClient();
      const { data } = await db.from("mkt_posts").select("*").eq("id", String(a.id)).neq("status", "deleted").maybeSingle();
      if (!data) return { ok: false, error: "ไม่พบบทความนี้" };
      if (!String((data as any).updated_by ?? "").startsWith(BY)) return { ok: false, error: "บทความนี้คนในทีมดูแลอยู่ AI ถอดไม่ได้ — ให้ทีมทำในหน้าเว็บ" };
      const r = await unpublishSaved(db, data as Post);
      return r.ok ? { ok: true, id: r.id, message: r.message } : { ok: false, error: r.message };
    },
  },
];
