"use client";
import { useMemo, useState, useTransition } from "react";
import { savePost, publishPost, unpublishPost, deletePost, uploadImage, type PostInput, type ActionResult } from "@/app/(app)/marketing/posts/actions";

type Faq = { q: string; a: string };
export type EditorInit = {
  id: string | null; title: string; slug: string; keyword: string; meta: string; answer: string; content: string; category: string;
  tags: string; cover_url: string; cover_alt: string; related_condos: string; faqs: Faq[]; noindex: boolean;
  publish_at: string | null; status: string; remote_url: string | null; sync_error: string | null; synced_at: string | null;
};

/** นับคำ (ภาษาไทยไม่มีเว้นวรรค → ใช้ตัวตัดคำของเบราว์เซอร์) */
function words(t: string): number {
  try {
    const seg = new (Intl as any).Segmenter("th", { granularity: "word" });
    let n = 0; for (const s of seg.segment(t)) if (s.isWordLike) n++; return n;
  } catch { return t.split(/\s+/).filter(Boolean).length; }
}
const toSlug = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s-]/g, "").trim().replace(/[\s-]+/g, "-").slice(0, 75);
/** ISO → ค่าในช่อง datetime-local (เวลาเครื่องผู้ใช้) */
const toLocal = (iso: string | null) => { if (!iso) return ""; const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const STATUS_TXT: Record<string, [string, string]> = {
  draft: ["ร่าง", ""], review: ["รอตรวจ", "wa"], scheduled: ["ตั้งเวลาไว้", "cb"], published: ["เผยแพร่แล้ว", "ok"],
};

export function PostEditor({ init, categories, apiReady }: { init: EditorInit; categories: [string, string][]; apiReady: boolean }) {
  const [id, setId] = useState<string | null>(init.id);
  const [status, setStatus] = useState(init.status);
  const [remoteUrl, setRemoteUrl] = useState(init.remote_url);
  const [f, setF] = useState({ ...init, publish_at: toLocal(init.publish_at) });
  const [faqs, setFaqs] = useState<Faq[]>(init.faqs.length ? init.faqs : [{ q: "", a: "" }]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(init.sync_error ? { ok: false, text: `ส่งขึ้นเว็บล่าสุดไม่สำเร็จ: ${init.sync_error}` } : null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, start] = useTransition();
  const [upl, setUpl] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  const kw = f.keyword.trim().toLowerCase();
  const has = (t: string) => !!kw && t.toLowerCase().includes(kw);
  const firstPara = (f.answer.trim() || f.content.split(/\n\s*\n/).map((x) => x.trim()).find((x) => x && !x.startsWith("#")) || "");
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
    { grp: "SEO", ok: /^[a-z0-9-]{3,100}$/.test(slug), t: "URL (slug) เป็นภาษาอังกฤษตัวเล็ก ใช้ - คั่น" },
    { grp: "SEO", ok: has(firstPara), t: "มีคีย์เวิร์ดในย่อหน้าแรก" },
    { grp: "SEO", ok: nWords >= 800 ? true : nWords >= 400 ? "wa" : false, t: `ความยาว 800 คำขึ้นไป (ตอนนี้ ${nWords})` },
    { grp: "SEO", ok: h2 >= 2, t: `มีหัวข้อย่อย (## ) อย่างน้อย 2 (ตอนนี้ ${h2})` },
    { grp: "SEO", ok: links >= 1, t: `ลิงก์ไปหน้าอื่นใน thaolai.com (ตอนนี้ ${links})` },
    { grp: "SEO", ok: !!f.cover_url && !!f.cover_alt, t: "มีรูปปก + คำอธิบายรูป (alt)" },
    { grp: "AEO", ok: !!f.answer && words(f.answer) <= 60, t: "มีคำตอบสั้น ไม่เกิน 60 คำ (AI ดึงไปตอบ)" },
    { grp: "AEO", ok: faqOk >= 3 ? true : faqOk ? "wa" : false, t: `FAQ อย่างน้อย 3 ข้อ (ตอนนี้ ${faqOk})` },
    { grp: "AEO", ok: /\?|ไหม|อะไร|อย่างไร|ยังไง|เท่าไหร่/.test(f.title), t: "ชื่อบทความเป็นคำถามที่คนค้นหา" },
  ];
  const score = Math.round((checks.reduce((a, c) => a + (c.ok === true ? 1 : c.ok === "wa" ? 0.5 : 0), 0) / checks.length) * 100);
  const tone = score >= 80 ? "ok" : score >= 60 ? "wa" : "bad";
  const cnt = (n: number, max: number) => <span className={`cnt ${n > max ? "over" : ""}`}>{n}/{max}</span>;
  const err = (k: string) => errs[k] ? <span className="mhint" style={{ color: "var(--bad)" }}>{errs[k]}</span> : null;

  const input = (): PostInput => ({
    id, title: f.title, slug, keyword: f.keyword, meta: f.meta, answer: f.answer, content: f.content, category: f.category, tags: f.tags,
    cover_url: f.cover_url, cover_alt: f.cover_alt, related_condos: f.related_condos, faqs, noindex: f.noindex,
    publish_at: f.publish_at ? new Date(f.publish_at).toISOString() : null, score,
  });
  const after = (r: ActionResult, nextStatus?: string) => {
    if (r.id && r.id !== id) { setId(r.id); try { history.replaceState(null, "", `/marketing/posts/new?edit=${r.id}`); } catch { /* ไม่เป็นไร */ } }
    setErrs(r.fields ?? {});
    setMsg({ ok: r.ok, text: r.message ?? (r.ok ? "เรียบร้อย" : "ไม่สำเร็จ") });
    if (r.ok && nextStatus) setStatus(nextStatus);
    if (r.ok && r.url) setRemoteUrl(r.url);
    if (r.ok && !f.slug && slug) setF((x) => ({ ...x, slug }));
  };
  const run = (fn: () => Promise<ActionResult>, nextStatus?: string | ((r: ActionResult) => string | undefined)) =>
    start(async () => { const r = await fn(); after(r, typeof nextStatus === "function" ? nextStatus(r) : nextStatus); });

  const future = !!f.publish_at && new Date(f.publish_at).getTime() > Date.now() + 60_000;
  const live = status === "published" || status === "scheduled";

  async function upload(file: File | undefined, target: "cover" | "content") {
    if (!file) return;
    setUpl(target === "cover" ? "กำลังอัปโหลดรูปปก…" : "กำลังอัปโหลดรูป…");
    const fd = new FormData(); fd.append("file", file);
    const r = await uploadImage(fd);
    setUpl("");
    if (!r.ok || !r.url) { setMsg({ ok: false, text: r.message ?? "อัปโหลดไม่สำเร็จ" }); return; }
    if (target === "cover") setF((x) => ({ ...x, cover_url: r.url! }));
    else setF((x) => ({ ...x, content: `${x.content.trimEnd()}\n\n![${x.keyword || "รูปประกอบ"}](${r.url})\n` }));
    setMsg({ ok: true, text: target === "cover" ? "อัปโหลดรูปปกแล้ว" : "แทรกรูปท้ายเนื้อหาแล้ว (แก้คำในวงเล็บ [ ] เป็นคำอธิบายรูป)" });
  }

  const st = STATUS_TXT[status] ?? STATUS_TXT.draft;
  return (
    <div className="ed">
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card mpad" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span className={`pill ${st[1]}`}>{st[0]}</span>
          {remoteUrl && live ? <a href={remoteUrl} target="_blank" rel="noreferrer" className="mhint">เปิดหน้าบน thaolai.com ↗</a> : <span className="mhint">{id ? "ยังไม่ขึ้นเว็บ" : "บทความใหม่ · ยังไม่ได้บันทึก"}</span>}
          {!apiReady && <span className="mhint" style={{ color: "var(--warn)" }}>ยังไม่ได้เชื่อม API บทความ (บันทึกร่างได้ แต่เผยแพร่ไม่ได้)</span>}
        </div>
        {msg && <p className={`banner ${msg.ok ? "" : "err"}`} style={{ margin: 0 }}>{msg.text}</p>}

        <div className="card mpad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="fld"><label htmlFor="kw">คีย์เวิร์ดหลัก</label><input id="kw" value={f.keyword} onChange={set("keyword")} placeholder="เช่น ปล่อยเช่าคอนโด ภาษี" /></div>
          <div className="fld"><label htmlFor="ti">ชื่อบทความ (H1)</label><input id="ti" value={f.title} onChange={set("title")} placeholder="ปล่อยเช่าคอนโดต้องเสียภาษีอะไรบ้าง" />{cnt(f.title.length, 60)}{err("title")}</div>
          <div className="fld"><label htmlFor="sl">URL (slug)</label><input id="sl" value={f.slug} onChange={set("slug")} placeholder={toSlug(f.title) || "condo-rental-tax-guide"} /><span className="mhint">thaolai.com/blog/{slug || "…"}{live && f.slug !== init.slug && init.slug ? " · เปลี่ยน slug แล้ว URL เดิมจะ redirect มาที่ใหม่" : ""}</span>{err("slug")}</div>
          <div className="fld"><label htmlFor="me">คำอธิบาย (meta description)</label><textarea id="me" rows={2} value={f.meta} onChange={set("meta")} placeholder="สรุปให้คนอยากคลิกใน 1–2 ประโยค" />{cnt(f.meta.length, 160)}{err("meta_description")}</div>
          <div className="mgrid2" style={{ gap: 12 }}>
            <div className="fld"><label htmlFor="ca">หมวด</label><select id="ca" value={f.category} onChange={set("category")}>{categories.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>{err("category")}</div>
            <div className="fld"><label htmlFor="tg">แท็ก (คั่นด้วย ,)</label><input id="tg" value={f.tags} onChange={set("tags")} placeholder="ภาษี, ปล่อยเช่า" />{err("tags")}</div>
          </div>
        </div>

        <div className="card mpad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="fld"><label htmlFor="an">คำตอบสั้น (ย่อหน้าแรก · AEO)</label><textarea id="an" rows={3} value={f.answer} onChange={set("answer")} placeholder="ตอบคำถามในชื่อบทความให้จบใน 2–3 ประโยค AI และ Google มักดึงย่อหน้านี้ไปแสดง" /><span className="mhint">{words(f.answer)} คำ (ไม่เกิน 60) · ขึ้นเป็นย่อหน้าแรกตัวหนา</span></div>
          <div className="fld"><label htmlFor="co">เนื้อหา (## หัวข้อ, ### หัวข้อย่อย, - รายการ, **ตัวหนา**, [ลิงก์](/assets), ![คำอธิบายรูป](url))</label>
            <textarea id="co" rows={18} value={f.content} onChange={set("content")} placeholder={"## หัวข้อย่อยที่ 1\nเนื้อหา…\n\n## หัวข้อย่อยที่ 2\nเนื้อหา… ดูคอนโดที่ [ติด BTS](/assets?near=bts)"} />
            <span className="mhint">{nWords.toLocaleString("th-TH")} คำ · หัวข้อย่อย {h2} · ลิงก์ภายใน {links} ·{" "}
              <label style={{ cursor: "pointer", textDecoration: "underline" }}>แทรกรูป<input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={!apiReady} onChange={(e: any) => upload(e.target.files?.[0], "content")} /></label></span>
            {err("content_html")}{err("content")}</div>
        </div>

        <div className="card mpad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="mgrid2" style={{ gap: 12 }}>
            <div className="fld"><label htmlFor="cv">รูปปก (1200×630)</label><input id="cv" value={f.cover_url} onChange={set("cover_url")} placeholder="https://… หรือกดอัปโหลด" />
              <span className="mhint"><label style={{ cursor: apiReady ? "pointer" : "default", textDecoration: "underline" }}>อัปโหลดรูป (jpg/png/webp ≤ 5 MB)<input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={!apiReady} onChange={(e: any) => upload(e.target.files?.[0], "cover")} /></label> {upl}</span>{err("cover_image")}</div>
            <div className="fld"><label htmlFor="ca2">คำอธิบายรูป (alt)</label><input id="ca2" value={f.cover_alt} onChange={set("cover_alt")} placeholder="เจ้าของคอนโดกำลังคำนวณภาษี" />{err("cover_alt")}</div>
          </div>
          <div className="fld"><label htmlFor="cd">คอนโดที่เกี่ยวข้อง (รหัส/slug คอนโดบน thaolai.com คั่นด้วย ,)</label><input id="cd" value={f.related_condos} onChange={set("related_condos")} placeholder="ideo-sukhumvit-93, the-muve-ram-22" />{err("related_condos")}</div>
          <div className="mgrid2" style={{ gap: 12 }}>
            <div className="fld"><label htmlFor="pa">วันเวลาเผยแพร่</label><input id="pa" type="datetime-local" value={f.publish_at} onChange={set("publish_at")} /><span className="mhint">ว่าง = เผยแพร่ทันที · ใส่เวลาในอนาคต = ตั้งเวลา</span></div>
            <div className="fld"><label><input type="checkbox" checked={f.noindex} onChange={(e: any) => setF((x) => ({ ...x, noindex: e.target.checked }))} /> ไม่ให้ Google เก็บหน้านี้ (noindex)</label></div>
          </div>
        </div>

        <div className="card">
          <div className="card-h"><h3>คำถามที่พบบ่อย (FAQ · สร้าง schema ให้อัตโนมัติ)</h3><button type="button" className="btn sm" onClick={() => setFaqs((x) => [...x, { q: "", a: "" }])} disabled={faqs.length >= 15}>+ เพิ่มคำถาม</button></div>
          <div className="mpad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {faqs.map((x, i) => (
              <div key={i} className="faq-row">
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <input value={x.q} placeholder={`คำถามที่ ${i + 1} เช่น ปล่อยเช่าคอนโดต้องยื่นภาษีไหม`} onChange={(e: { target: { value: string } }) => setFaqs((a) => a.map((y, j) => (j === i ? { ...y, q: e.target.value } : y)))} />
                  <textarea rows={2} value={x.a} placeholder="คำตอบสั้นๆ ตรงคำถาม (ข้อความธรรมดา)" onChange={(e: { target: { value: string } }) => setFaqs((a) => a.map((y, j) => (j === i ? { ...y, a: e.target.value } : y)))} />
                </div>
                <button type="button" className="btn sm" aria-label="ลบคำถาม" onClick={() => setFaqs((a) => (a.length > 1 ? a.filter((_, j) => j !== i) : [{ q: "", a: "" }]))}>ลบ</button>
              </div>
            ))}
            {err("faqs")}
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn" disabled={busy} onClick={() => run(() => savePost(input(), "draft"), live ? undefined : "draft")}>{live ? "บันทึก" : "บันทึกร่าง"}</button>
          {!live && <button type="button" className="btn" disabled={busy} onClick={() => run(() => savePost(input(), "review"), "review")}>ส่งตรวจ</button>}
          <button type="button" className="btn primary" disabled={busy || !apiReady} title={apiReady ? "" : "ยังไม่ได้เชื่อม API บทความ"}
            onClick={() => run(() => publishPost(input()), (r) => (r.ok ? (future ? "scheduled" : "published") : undefined))}>
            {busy ? "กำลังทำงาน…" : live ? "อัปเดตบนเว็บ" : future ? "ตั้งเวลาเผยแพร่" : "เผยแพร่ขึ้น thaolai.com"}</button>
          {live && <button type="button" className="btn" disabled={busy || !apiReady} onClick={() => { if (confirm("ถอดบทความนี้ออกจากเว็บ? (ยังเก็บร่างไว้แก้ต่อได้)")) run(() => unpublishPost(input()), "draft"); }}>ถอดจากเว็บ</button>}
          {id && <button type="button" className="btn" disabled={busy} style={{ marginLeft: "auto", color: "var(--bad)" }} onClick={() => {
            const to = live ? prompt("ลบบทความนี้ (หน้าเว็บจะหายด้วย)\nถ้าต้องการให้ URL เดิมพาไปหน้าอื่น ใส่ path เช่น /blog/slug-อื่น (เว้นว่างได้)", "") : "";
            if (to === null || (!live && !confirm("ลบบทความนี้?"))) return;
            start(async () => { const r = await deletePost(id, to || undefined); if (r.ok) location.href = "/marketing/posts"; else after(r); });
          }}>ลบ</button>}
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
            {f.cover_url ? <img src={f.cover_url} alt={f.cover_alt} style={{ width: "100%", aspectRatio: "1.91/1", objectFit: "cover", display: "block" }} /> : <div className="img">รูปปก 1200×630</div>}
            <div className="b"><small>thaolai.com</small><b>{f.title || "ชื่อบทความ"}</b></div></div></div>
        </div>
        <div className="card">
          <div className="card-h"><h3>Schema ที่ thaolai.com สร้าง</h3></div>
          <ul className="mpad steps" style={{ marginTop: 0 }}>
            <li>Article (บทความ)</li><li>BreadcrumbList (เส้นทางหน้า)</li>
            <li>FAQPage {faqOk ? `(${faqOk} ข้อ)` : "(ยังไม่มี FAQ)"}</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
