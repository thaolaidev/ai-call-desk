/** เกณฑ์ SEO / AEO ของบทความ (ใช้ร่วมกันทั้งหน้าเขียนบทความและ MCP ให้คะแนนตรงกัน) */
export type SeoInput = { keyword: string; title: string; slug: string; meta: string; answer: string; content: string; cover_url: string; cover_alt: string; faqs: { q: string; a: string }[] };
export type SeoCheck = { ok: boolean | "wa"; t: string; grp: "SEO" | "AEO" };

/** นับคำ (ภาษาไทยไม่มีเว้นวรรค → ใช้ตัวตัดคำของ Intl) */
export function words(t: string): number {
  try {
    const seg = new (Intl as any).Segmenter("th", { granularity: "word" });
    let n = 0; for (const s of seg.segment(t)) if (s.isWordLike) n++; return n;
  } catch { return t.split(/\s+/).filter(Boolean).length; }
}
export const toSlug = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s-]/g, "").trim().replace(/[\s-]+/g, "-").slice(0, 75);

export function seoCheck(p: SeoInput) {
  const kw = p.keyword.trim().toLowerCase();
  const has = (t: string) => !!kw && t.toLowerCase().includes(kw);
  const firstPara = p.answer.trim() || p.content.split(/\n\s*\n/).map((x) => x.trim()).find((x) => x && !x.startsWith("#")) || "";
  const nWords = words(p.content);
  const h2 = (p.content.match(/^##\s+.+/gm) ?? []).length;
  const links = (p.content.match(/\]\((\/|https?:\/\/(www\.)?thaolai\.com)/g) ?? []).length;
  const faqOk = p.faqs.filter((x) => x.q.trim() && x.a.trim()).length;
  const slug = p.slug || toSlug(p.title);
  const checks: SeoCheck[] = [
    { grp: "SEO", ok: !!kw, t: "ตั้งคีย์เวิร์ดหลักแล้ว" },
    { grp: "SEO", ok: p.title.length >= 30 && p.title.length <= 60 ? true : p.title ? "wa" : false, t: `ชื่อบทความ 30–60 ตัวอักษร (ตอนนี้ ${p.title.length})` },
    { grp: "SEO", ok: has(p.title), t: "มีคีย์เวิร์ดในชื่อบทความ" },
    { grp: "SEO", ok: p.meta.length >= 70 && p.meta.length <= 160 ? true : p.meta ? "wa" : false, t: `คำอธิบาย (meta) 70–160 ตัวอักษร (ตอนนี้ ${p.meta.length})` },
    { grp: "SEO", ok: has(p.meta), t: "มีคีย์เวิร์ดในคำอธิบาย" },
    { grp: "SEO", ok: /^[a-z0-9-]{3,100}$/.test(slug), t: "URL (slug) เป็นภาษาอังกฤษตัวเล็ก ใช้ - คั่น" },
    { grp: "SEO", ok: has(firstPara), t: "มีคีย์เวิร์ดในย่อหน้าแรก" },
    { grp: "SEO", ok: nWords >= 800 ? true : nWords >= 400 ? "wa" : false, t: `ความยาว 800 คำขึ้นไป (ตอนนี้ ${nWords})` },
    { grp: "SEO", ok: h2 >= 2, t: `มีหัวข้อย่อย (## ) อย่างน้อย 2 (ตอนนี้ ${h2})` },
    { grp: "SEO", ok: links >= 1, t: `ลิงก์ไปหน้าอื่นใน thaolai.com (ตอนนี้ ${links})` },
    { grp: "SEO", ok: !!p.cover_url && !!p.cover_alt, t: "มีรูปปก + คำอธิบายรูป (alt)" },
    { grp: "AEO", ok: !!p.answer && words(p.answer) <= 60, t: "มีคำตอบสั้น ไม่เกิน 60 คำ (AI ดึงไปตอบ)" },
    { grp: "AEO", ok: faqOk >= 3 ? true : faqOk ? "wa" : false, t: `FAQ อย่างน้อย 3 ข้อ (ตอนนี้ ${faqOk})` },
    { grp: "AEO", ok: /\?|ไหม|อะไร|อย่างไร|ยังไง|เท่าไหร่/.test(p.title), t: "ชื่อบทความเป็นคำถามที่คนค้นหา" },
  ];
  const score = Math.round((checks.reduce((a, c) => a + (c.ok === true ? 1 : c.ok === "wa" ? 0.5 : 0), 0) / checks.length) * 100);
  return { checks, score, nWords, h2, links, faqOk, slug };
}
