"use client";
import { useEffect, useMemo, useState } from "react";

type Faq = { q: string; a: string };
type Init = { keyword: string; title: string; slug: string; category: string };
const CATS = ["คู่มือเจ้าของห้อง", "คู่มือผู้เช่า", "รีวิวทำเล", "ข่าวอสังหาฯ"];
const KEY = "mkt-post-draft";

/** นับคำ (ภาษาไทยไม่มีเว้นวรรค → ใช้ตัวตัดคำของเบราว์เซอร์) */
function words(t: string): number {
  try {
    const seg = new (Intl as any).Segmenter("th", { granularity: "word" });
    let n = 0; for (const s of seg.segment(t)) if (s.isWordLike) n++; return n;
  } catch { return t.split(/\s+/).filter(Boolean).length; }
}
const toSlug = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s-]/g, "").trim().replace(/[\s-]+/g, "-").slice(0, 75);

export function PostEditor({ init }: { init: Init }) {
  const [f, setF] = useState({ ...init, meta: "", content: "", cover: "", coverAlt: "", tags: "", condos: "", answer: "" });
  const [faqs, setFaqs] = useState<Faq[]>([{ q: "", a: "" }]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try { const d = JSON.parse(localStorage.getItem(KEY) ?? "null"); if (d && !init.title && !init.keyword) { setF((x) => ({ ...x, ...d.f })); if (d.faqs?.length) setFaqs(d.faqs); } } catch {}
    setLoaded(true);
  }, [init.title, init.keyword]);
  useEffect(() => { if (loaded) try { localStorage.setItem(KEY, JSON.stringify({ f, faqs })); } catch {} }, [f, faqs, loaded]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  const kw = f.keyword.trim().toLowerCase();
  const has = (t: string) => !!kw && t.toLowerCase().includes(kw);
  const firstPara = f.content.split(/\n\s*\n/).map((x) => x.trim()).find((x) => x && !x.startsWith("#")) ?? "";
  const nWords = useMemo(() => words(f.content), [f.content]);
  const h2 = (f.content.match(/^##\s+.+/gm) ?? []).length;
  const links = (f.content.match(/\]\((\/|https?:\/\/(www\.)?thaolai\.com)/g) ?? []).length;
  const faqOk = faqs.filter((x) => x.q.trim() && x.a.trim()).length;
  const slug = f.slug || toSlug(f.title);

  const checks: { ok: boolean | "wa"; t: string; grp: string }[] = [
    { grp: "SEO", ok: !!kw, t: "ตั้งคีย์เวิร์ดหลักแล้ว" },
    { grp: "SEO", ok: f.title.length >= 30 && f.title.length <= 60 ? true : f.title ? "wa" : false, t: `ชื่อบทความ 30–60 ตัวอักษร (ตอนนี้ ${f.title.length})` },
    { grp: "SEO", ok: has(f.title), t: "มีคีย์เวิร์ดในชื่อบทความ" },
    { grp: "SEO", ok: f.meta.length >= 70 && f.meta.length <= 160 ? true : f.meta ? "wa" : false, t: `คำอธิบาย (meta) 70–160 ตัวอักษร (ตอนนี้ ${f.meta.length})` },
    { grp: "SEO", ok: has(f.meta), t: "มีคีย์เวิร์ดในคำอธิบาย" },
    { grp: "SEO", ok: /^[a-z0-9-]{3,75}$/.test(slug), t: "URL (slug) เป็นภาษาอังกฤษตัวเล็ก ใช้ - คั่น" },
    { grp: "SEO", ok: has(firstPara), t: "มีคีย์เวิร์ดในย่อหน้าแรก" },
    { grp: "SEO", ok: nWords >= 800 ? true : nWords >= 400 ? "wa" : false, t: `ความยาว 800 คำขึ้นไป (ตอนนี้ ${nWords})` },
    { grp: "SEO", ok: h2 >= 2, t: `มีหัวข้อย่อย (## ) อย่างน้อย 2 (ตอนนี้ ${h2})` },
    { grp: "SEO", ok: links >= 1, t: `ลิงก์ไปหน้าอื่นใน thaolai.com (ตอนนี้ ${links})` },
    { grp: "SEO", ok: !!f.cover && !!f.coverAlt, t: "มีรูปปก + คำอธิบายรูป (alt)" },
    { grp: "AEO", ok: !!f.answer && words(f.answer) <= 60, t: "มีคำตอบสั้น ไม่เกิน 60 คำ (AI ดึงไปตอบ)" },
    { grp: "AEO", ok: faqOk >= 3 ? true : faqOk ? "wa" : false, t: `FAQ อย่างน้อย 3 ข้อ (ตอนนี้ ${faqOk})` },
    { grp: "AEO", ok: /\?|ไหม|อะไร|อย่างไร|ยังไง|เท่าไหร่/.test(f.title), t: "ชื่อบทความเป็นคำถามที่คนค้นหา" },
  ];
  const score = Math.round((checks.reduce((a, c) => a + (c.ok === true ? 1 : c.ok === "wa" ? 0.5 : 0), 0) / checks.length) * 100);
  const tone = score >= 80 ? "ok" : score >= 60 ? "wa" : "bad";
  const cnt = (n: number, max: number) => <span className={`cnt ${n > max ? "over" : ""}`}>{n}/{max}</span>;

  return (
    <div className="ed">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card mpad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="fld"><label htmlFor="kw">คีย์เวิร์ดหลัก</label><input id="kw" value={f.keyword} onChange={set("keyword")} placeholder="เช่น ปล่อยเช่าคอนโด ภาษี" /></div>
          <div className="fld"><label htmlFor="ti">ชื่อบทความ (H1)</label><input id="ti" value={f.title} onChange={set("title")} placeholder="ปล่อยเช่าคอนโดต้องเสียภาษีอะไรบ้าง" />{cnt(f.title.length, 60)}</div>
          <div className="fld"><label htmlFor="sl">URL (slug)</label><input id="sl" value={f.slug} onChange={set("slug")} placeholder={toSlug(f.title) || "condo-rental-tax-guide"} /><span className="mhint">thaolai.com/blog/{slug || "…"}</span></div>
          <div className="fld"><label htmlFor="me">คำอธิบาย (meta description)</label><textarea id="me" rows={2} value={f.meta} onChange={set("meta")} placeholder="สรุปให้คนอยากคลิกใน 1–2 ประโยค" />{cnt(f.meta.length, 160)}</div>
          <div className="mgrid2" style={{ gap: 12 }}>
            <div className="fld"><label htmlFor="ca">หมวด</label><select id="ca" value={f.category} onChange={set("category")}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></div>
            <div className="fld"><label htmlFor="tg">แท็ก (คั่นด้วย ,)</label><input id="tg" value={f.tags} onChange={set("tags")} placeholder="ภาษี, ปล่อยเช่า" /></div>
          </div>
        </div>

        <div className="card mpad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="fld"><label htmlFor="an">คำตอบสั้น (ย่อหน้าแรก · AEO)</label><textarea id="an" rows={3} value={f.answer} onChange={set("answer")} placeholder="ตอบคำถามในชื่อบทความให้จบใน 2–3 ประโยค AI และ Google มักดึงย่อหน้านี้ไปแสดง" /><span className="mhint">{words(f.answer)} คำ (ไม่เกิน 60)</span></div>
          <div className="fld"><label htmlFor="co">เนื้อหา (Markdown: ## หัวข้อ, - รายการ, [ลิงก์](/assets))</label><textarea id="co" rows={18} value={f.content} onChange={set("content")} placeholder={"## หัวข้อย่อยที่ 1\nเนื้อหา…\n\n## หัวข้อย่อยที่ 2\nเนื้อหา… ดูคอนโดที่ [ติด BTS](/assets?near=bts)"} /><span className="mhint">{nWords.toLocaleString("th-TH")} คำ · หัวข้อย่อย {h2} · ลิงก์ภายใน {links}</span></div>
        </div>

        <div className="card mpad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="mgrid2" style={{ gap: 12 }}>
            <div className="fld"><label htmlFor="cv">รูปปก (URL)</label><input id="cv" value={f.cover} onChange={set("cover")} placeholder="https://…/cover.webp (1200×630)" /></div>
            <div className="fld"><label htmlFor="ca2">คำอธิบายรูป (alt)</label><input id="ca2" value={f.coverAlt} onChange={set("coverAlt")} placeholder="เจ้าของคอนโดกำลังคำนวณภาษี" /></div>
          </div>
          <div className="fld"><label htmlFor="cd">คอนโดที่เกี่ยวข้อง (คั่นด้วย ,)</label><input id="cd" value={f.condos} onChange={set("condos")} placeholder="Ideo Sukhumvit 93, THE MUVE Ram 22" /></div>
        </div>

        <div className="card">
          <div className="card-h"><h3>คำถามที่พบบ่อย (FAQ · สร้าง schema ให้อัตโนมัติ)</h3><button type="button" className="btn sm" onClick={() => setFaqs((x) => [...x, { q: "", a: "" }])}>+ เพิ่มคำถาม</button></div>
          <div className="mpad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {faqs.map((x, i) => (
              <div key={i} className="faq-row">
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <input value={x.q} placeholder={`คำถามที่ ${i + 1} เช่น ปล่อยเช่าคอนโดต้องยื่นภาษีไหม`} onChange={(e: { target: { value: string } }) => setFaqs((a) => a.map((y, j) => (j === i ? { ...y, q: e.target.value } : y)))} />
                  <textarea rows={2} value={x.a} placeholder="คำตอบสั้นๆ ตรงคำถาม" onChange={(e: { target: { value: string } }) => setFaqs((a) => a.map((y, j) => (j === i ? { ...y, a: e.target.value } : y)))} />
                </div>
                <button type="button" className="btn sm" aria-label="ลบคำถาม" onClick={() => setFaqs((a) => (a.length > 1 ? a.filter((_, j) => j !== i) : [{ q: "", a: "" }]))}>ลบ</button>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn" disabled title="รอเชื่อมระบบบทความ">บันทึกร่าง</button>
          <button type="button" className="btn" disabled title="รอเชื่อมระบบบทความ">ส่งตรวจ</button>
          <button type="button" className="btn primary" disabled title="รอ API ฝั่ง thaolai.com">เผยแพร่ขึ้น thaolai.com</button>
          <button type="button" className="btn" onClick={() => { if (confirm("ล้างร่างนี้ทั้งหมด?")) { setF({ ...init, meta: "", content: "", cover: "", coverAlt: "", tags: "", condos: "", answer: "" }); setFaqs([{ q: "", a: "" }]); } }}>ล้าง</button>
        </div>
      </div>

      <aside style={{ display: "flex", flexDirection: "column", gap: 16, position: "sticky", top: 84 }}>
        <div className="card">
          <div className="card-h"><h3>คะแนน SEO / AEO</h3><span className={`score ${tone}`}>{score}</span></div>
          <div className="mpad chk">
            {(["SEO", "AEO"] as const).map((g) => (
              <div key={g}><b style={{ fontSize: 12.5, color: "var(--muted)" }}>{g}</b>
                <ul>{checks.filter((c) => c.grp === g).map((c) => <li key={c.t}><span className={`d ${c.ok === true ? "ok" : c.ok === "wa" ? "wa" : "no"}`}>{c.ok === true ? "✓" : c.ok === "wa" ? "!" : "✕"}</span>{c.t}</li>)}</ul></div>
            ))}
          </div>
        </div>
        <div className="card">
          <div className="card-h"><h3>หน้าตาใน Google</h3></div>
          <div className="mpad"><div className="serp"><div className="u">thaolai.com › blog › {slug || "…"}</div><div className="t">{(f.title || "ชื่อบทความ").slice(0, 60)}{f.title.length > 60 ? "…" : ""}</div><div className="d">{(f.meta || "คำอธิบายบทความจะขึ้นตรงนี้").slice(0, 160)}{f.meta.length > 160 ? "…" : ""}</div></div></div>
        </div>
        <div className="card">
          <div className="card-h"><h3>ตอนแชร์ Facebook / LINE</h3></div>
          <div className="mpad"><div className="og">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {f.cover ? <img src={f.cover} alt={f.coverAlt} style={{ width: "100%", aspectRatio: "1.91/1", objectFit: "cover", display: "block" }} /> : <div className="img">รูปปก 1200×630</div>}
            <div className="b"><small>thaolai.com</small><b>{f.title || "ชื่อบทความ"}</b></div></div></div>
        </div>
        <div className="card">
          <div className="card-h"><h3>Schema ที่จะสร้าง</h3></div>
          <ul className="mpad steps" style={{ marginTop: 0 }}>
            <li>BlogPosting (บทความ)</li><li>BreadcrumbList (เส้นทางหน้า)</li>
            <li>FAQPage {faqOk ? `(${faqOk} ข้อ)` : "(ยังไม่มี FAQ)"}</li><li>Organization (บริษัท)</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
