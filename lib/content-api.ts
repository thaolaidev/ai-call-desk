/**
 * API บทความของ thaolai.com (ตามเอกสาร "สเปก API รับบทความ thaolai.com")
 * env: THAOLAI_CONTENT_API = base URL เช่น https://thaolai.com/api/content · THAOLAI_CONTENT_KEY = API key
 * ai-call-desk เป็นต้นฉบับ: บทความเก็บในตาราง mkt_posts แล้ว PUT ขึ้นไป (id ของเรา = external_id)
 */

export type Faq = { q: string; a: string };
export type Post = {
  id: string; title: string; slug: string; keyword: string | null; meta: string | null; answer: string | null; content: string;
  category: string; tags: string[]; cover_url: string | null; cover_alt: string | null; related_condos: string[]; faqs: Faq[];
  noindex: boolean; status: "draft" | "review" | "scheduled" | "published" | "deleted"; publish_at: string | null; score: number | null;
  remote_url: string | null; synced_at: string | null; sync_error: string | null; created_at: string; updated_at: string;
};
export type ApiErr = { status: number; code: string; message: string; fields?: Record<string, string> };
type Res<T> = { ok: true; status: number; data: T } | { ok: false; error: ApiErr };

/** หมวดบทความ (ป้ายไทย → slug หมวดที่ส่งให้ thaolai.com) */
export const CATEGORIES: [string, string][] = [
  ["owner-guide", "คู่มือเจ้าของห้อง"], ["rent-guide", "คู่มือผู้เช่า"], ["area-guide", "รีวิวทำเล"], ["news", "ข่าวอสังหาฯ"],
];
export const catLabel = (slug: string) => CATEGORIES.find(([k]) => k === slug)?.[1] ?? slug;

export const contentReady = () => !!(process.env.THAOLAI_CONTENT_API && process.env.THAOLAI_CONTENT_KEY);
const base = () => String(process.env.THAOLAI_CONTENT_API ?? "").trim().replace(/\/+$/, "");

const MSG: Record<number, string> = {
  401: "API key ไม่ถูกต้อง (THAOLAI_CONTENT_KEY) — แจ้งทีม dev", 404: "ไม่พบบทความนี้บน thaolai.com", 413: "รูปหรือเนื้อหาใหญ่เกิน — ย่อรูปให้ไม่เกิน 5 MB",
  422: "ข้อมูลไม่ผ่าน", 429: "เรียก API ถี่เกิน — รอสักครู่แล้วลองใหม่",
};
async function call<T>(method: string, path: string, body?: unknown, form?: FormData): Promise<Res<T>> {
  if (!contentReady()) return { ok: false, error: { status: 0, code: "not_configured", message: "ยังไม่ได้ตั้งค่า THAOLAI_CONTENT_API / THAOLAI_CONTENT_KEY ใน Vercel" } };
  let r: Response;
  try {
    r = await fetch(`${base()}${path}`, {
      method, cache: "no-store", signal: AbortSignal.timeout(30_000),
      headers: { authorization: `Bearer ${process.env.THAOLAI_CONTENT_KEY}`, accept: "application/json", ...(form ? {} : body !== undefined ? { "content-type": "application/json; charset=utf-8" } : {}) },
      body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
  } catch (e) {
    return { ok: false, error: { status: 0, code: "network", message: `ติดต่อ thaolai.com ไม่ได้: ${(e as Error).message}` } };
  }
  const j: any = await r.json().catch(() => null);
  if (r.ok) return { ok: true, status: r.status, data: j as T };
  const e = j?.error ?? {};
  const code = e.code ?? (r.status >= 500 ? "server_error" : `http_${r.status}`);
  const message = code === "slug_taken" ? "slug นี้มีบทความอื่นใช้แล้ว" : e.message || MSG[r.status] || (r.status >= 500 ? "thaolai.com ขัดข้อง — ลองใหม่อีกครั้งในไม่กี่นาที" : `HTTP ${r.status}`);
  return { ok: false, error: { status: r.status, code, message, fields: e.fields } };
}

/* ---------- Markdown ⇄ HTML (เฉพาะแท็กที่สเปกอนุญาต) ---------- */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const safeUrl = (u: string) => (/^(https?:\/\/|\/|#|mailto:|tel:)/i.test(u.trim()) ? u.trim() : "#");
function inline(s: string) {
  return esc(s)
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, u) => `<img src="${safeUrl(u)}" alt="${alt}" loading="lazy">`)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a href="${safeUrl(u)}">${t}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
}
export function mdToHtml(md: string): string {
  const out: string[] = [];
  let list: "ul" | "ol" | null = null, para: string[] = [], quote: string[] = [];
  const flushP = () => { if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para = []; } };
  const flushL = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const flushQ = () => { if (quote.length) { out.push(`<blockquote><p>${inline(quote.join(" "))}</p></blockquote>`); quote = []; } };
  for (const raw of md.replace(/\r/g, "").split("\n")) {
    const l = raw.trim();
    let m: RegExpMatchArray | null;
    if (!l) { flushP(); flushL(); flushQ(); continue; }
    if ((m = l.match(/^(#{2,3})\s+(.+)$/))) { flushP(); flushL(); flushQ(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
    if ((m = l.match(/^#\s+(.+)$/))) { flushP(); flushL(); flushQ(); out.push(`<h2>${inline(m[1])}</h2>`); continue; } // H1 มีแล้วจากชื่อบทความ
    if ((m = l.match(/^>\s?(.*)$/))) { flushP(); flushL(); quote.push(m[1]); continue; }
    if ((m = l.match(/^[-*•]\s+(.+)$/)) || (m = l.match(/^\d+[.)]\s+(.+)$/))) {
      flushP(); flushQ();
      const kind = /^\d/.test(l) ? "ol" : "ul";
      if (list !== kind) { flushL(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline(m[1])}</li>`); continue;
    }
    if ((m = l.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/))) { flushP(); flushL(); flushQ(); out.push(`<p>${inline(l)}</p>`); continue; }
    flushL(); flushQ(); para.push(l);
  }
  flushP(); flushL(); flushQ();
  return out.join("\n");
}
/** HTML จาก thaolai.com → Markdown คร่าวๆ (ใช้ตอนดึงบทความเดิมเข้ามาแก้ในนี้) */
export function htmlToMd(html: string): string {
  const un = (s: string) => s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  return un(String(html ?? "")
    .replace(/<img[^>]*src="([^"]*)"[^>]*alt="([^"]*)"[^>]*>/gi, "![$2]($1)")
    .replace(/<img[^>]*src="([^"]*)"[^>]*>/gi, "![]($1)")
    .replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, "[$2]($1)")
    .replace(/<(strong|b)>([\s\S]*?)<\/\1>/gi, "**$2**").replace(/<(em|i)>([\s\S]*?)<\/\1>/gi, "*$2*")
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, "\n\n## $1\n\n").replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, "\n\n### $1\n\n")
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "\n- $1").replace(/<\/(ul|ol)>/gi, "\n\n")
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, x) => `\n\n> ${x.replace(/<[^>]+>/g, "").trim()}\n\n`)
    .replace(/<\/p>|<br\s*\/?>/gi, "\n\n").replace(/<[^>]+>/g, ""))
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/\n\n(?=- )/g, (m, i, all) => (all.slice(0, i).split("\n").pop()?.startsWith("- ") ? "\n" : m)).trim();
}

/* ---------- แปลงบทความของเรา → body ของ PUT ---------- */
export function toPayload(p: Post, status: "draft" | "published") {
  const answerHtml = p.answer?.trim() ? `<p><strong>${esc(p.answer.trim())}</strong></p>\n` : "";
  const faqs = (p.faqs ?? []).filter((f) => f.q?.trim() && f.a?.trim()).slice(0, 15).map((f) => ({ question: f.q.trim(), answer: f.a.trim() }));
  return {
    title: p.title.trim().slice(0, 120),
    slug: p.slug.trim(),
    status,
    ...(p.publish_at ? { published_at: new Date(p.publish_at).toISOString() } : {}),
    content_html: answerHtml + mdToHtml(p.content),
    excerpt: (p.answer?.trim() || p.meta?.trim() || "").slice(0, 300) || undefined,
    seo_title: p.title.trim().length > 60 ? undefined : p.title.trim(),
    meta_description: p.meta?.trim() || undefined,
    cover_image: p.cover_url ? { url: p.cover_url, alt: p.cover_alt || p.title } : undefined,
    category: p.category || undefined,
    tags: (p.tags ?? []).filter(Boolean).slice(0, 10),
    faqs,
    author: { name: "ทีมเท่าไหร่ดอทคอม" },
    related_condos: (p.related_condos ?? []).filter(Boolean),
    noindex: !!p.noindex,
  };
}

type Remote = { id?: string; external_id?: string; url?: string; slug?: string; title?: string; status?: string; published_at?: string; updated_at?: string; [k: string]: any };
export const putArticle = (p: Post, status: "draft" | "published") => call<Remote>("PUT", `/articles/${encodeURIComponent(p.id)}`, toPayload(p, status));
export const getArticle = (id: string) => call<Remote>("GET", `/articles/${encodeURIComponent(id)}`);
export const deleteArticle = (id: string, redirectTo?: string) => call<Remote>("DELETE", `/articles/${encodeURIComponent(id)}`, redirectTo ? { redirect_to: redirectTo } : undefined);
export const listArticles = (page = 1, perPage = 50) => call<{ items: Remote[]; total: number; page: number }>("GET", `/articles?page=${page}&per_page=${perPage}`);
export async function uploadMedia(file: File) {
  const fd = new FormData();
  fd.append("file", file, file.name);
  return call<{ url: string; width?: number; height?: number }>("POST", "/media", undefined, fd);
}
