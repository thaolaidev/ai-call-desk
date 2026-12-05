import Link from "next/link";
import { Top } from "@/components/Top";
import { ImportPosts } from "@/components/mkt/ImportPosts";
import { createClient } from "@/lib/supabase/server";
import { catLabel, contentReady, type Post } from "@/lib/content-api";
import { loadMkt } from "@/lib/mkt-live";
import { fmt } from "@/lib/mkt-demo";

export const dynamic = "force-dynamic";
const TABS = [["all", "ทั้งหมด"], ["published", "เผยแพร่แล้ว"], ["scheduled", "ตั้งเวลาไว้"], ["review", "รอตรวจ"], ["draft", "ร่าง"]] as const;
const STATUS: Record<string, [string, string]> = { published: ["เผยแพร่แล้ว", "ok"], scheduled: ["ตั้งเวลาไว้", "cb"], review: ["รอตรวจ", "wa"], draft: ["ร่าง", ""] };
const thDate = (d: string) => new Date(d).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Bangkok" });
/** ตั้งเวลาไว้และถึงเวลาแล้ว = เผยแพร่แล้ว (thaolai.com เปิดหน้าเองตามเวลา) */
const realStatus = (p: Post) => (p.status === "scheduled" && p.publish_at && Date.parse(p.publish_at) <= Date.now() ? "published" : p.status);

export default async function Posts({ searchParams }: { searchParams: Promise<{ s?: string; q?: string }> }) {
  const sp = await searchParams;
  const st = TABS.some(([k]) => k === sp.s) ? sp.s! : "all";
  const q = (sp.q ?? "").trim().toLowerCase();
  const sb = await createClient();
  const [{ data, error }, m] = await Promise.all([
    sb.from("mkt_posts").select("*").neq("status", "deleted").order("updated_at", { ascending: false }).limit(500),
    loadMkt(30),
  ]);
  const all = ((data ?? []) as Post[]).map((p) => ({ ...p, st: realStatus(p) }));
  const rows = all.filter((p) => (st === "all" || p.st === st) && (!q || `${p.title} ${p.keyword ?? ""} ${p.slug}`.toLowerCase().includes(q)));
  const count = (k: string) => (k === "all" ? all.length : all.filter((p) => p.st === k).length);
  // คลิก/อันดับจาก Search Console (30 วัน) ของหน้า /blog/{slug}
  const gsc = new Map(m.gscLive ? m.seoPages.map((x) => [x.path.replace(/\/+$/, ""), x]) : []);
  const ready = contentReady();
  return (
    <>
      <Top title="บทความ" sub="เขียนที่นี่ แล้วยิงขึ้น thaolai.com/blog ผ่าน API"><ImportPosts disabled={!ready} /><Link className="btn primary" href="/marketing/posts/new">+ เขียนบทความ</Link></Top>
      <div className="view">
        {!ready && <p className="demo-note">ยังไม่ได้ใส่ THAOLAI_CONTENT_API / THAOLAI_CONTENT_KEY ใน Vercel · เขียนและบันทึกร่างได้ แต่ยังเผยแพร่ไม่ได้ · ดูที่ <Link href="/marketing/connect">เชื่อมต่อข้อมูล</Link></p>}
        {error && <p className="banner err">{/mkt_posts/.test(error.message) ? "ยังไม่ได้สร้างตาราง mkt_posts — รัน update_0024_mkt_posts.sql ใน Supabase ก่อน" : error.message}</p>}
        <nav className="segtabs" aria-label="สถานะบทความ">
          {TABS.map(([k, l]) => <Link key={k} href={k === "all" ? "/marketing/posts" : `/marketing/posts?s=${k}`} className={st === k ? "on" : ""}>{l} ({count(k)})</Link>)}
        </nav>
        <form className="chips" action="/marketing/posts">{st !== "all" && <input type="hidden" name="s" value={st} />}
          <input name="q" defaultValue={sp.q ?? ""} placeholder="ค้นหาชื่อ / คีย์เวิร์ด / slug" style={{ padding: "7px 12px", border: "1px solid var(--line)", borderRadius: 8, minWidth: 260, background: "var(--surface)" }} /><button className="btn sm">ค้นหา</button></form>
        <div className="card"><div className="tbl-wrap"><table className="mtbl">
          <thead><tr><th>บทความ</th><th>สถานะ</th><th>วันที่</th><th className="num">คะแนน SEO</th><th className="num">คลิก (30 วัน)</th><th className="num">อันดับ</th><th></th></tr></thead>
          <tbody>
            {rows.map((p) => {
              const [label, tone] = STATUS[p.st] ?? STATUS.draft;
              const g = gsc.get(`/blog/${p.slug}`);
              const sc = p.score ?? 0, stone = sc >= 80 ? "ok" : sc >= 60 ? "wa" : "bad";
              return (
                <tr key={p.id}>
                  <td><Link href={`/marketing/posts/new?edit=${p.id}`} className="pg-name" style={{ color: "inherit" }}>{p.title || "(ยังไม่มีชื่อ)"}</Link>
                    <span className="pg-url">/blog/{p.slug || "…"} · {catLabel(p.category)}{p.keyword ? ` · คีย์เวิร์ด “${p.keyword}”` : ""}</span>
                    {p.sync_error && <span className="pg-url" style={{ color: "var(--bad)" }}>ส่งขึ้นเว็บไม่สำเร็จ: {p.sync_error}</span>}</td>
                  <td><span className={`pill ${tone}`}>{label}</span></td>
                  <td style={{ whiteSpace: "nowrap" }}>{thDate(p.publish_at ?? p.updated_at)}</td>
                  <td className="num">{p.score != null ? <span className={`score ${stone}`}>{p.score}</span> : "–"}</td>
                  <td className="num">{g ? fmt(g.clicks) : "–"}</td>
                  <td className="num">{g ? g.pos.toFixed(1) : "–"}</td>
                  <td className="num" style={{ whiteSpace: "nowrap" }}>{p.remote_url && p.st === "published" && <a className="btn sm" href={p.remote_url} target="_blank" rel="noreferrer">ดู ↗</a>} <Link className="btn sm" href={`/marketing/posts/new?edit=${p.id}`}>แก้ไข</Link></td>
                </tr>);
            })}
            {!rows.length && <tr><td colSpan={7} className="mhint" style={{ textAlign: "center", padding: 30 }}>{all.length ? "ไม่พบบทความ" : "ยังไม่มีบทความ · กด “+ เขียนบทความ” หรือ “ดึงจาก thaolai.com”"}</td></tr>}
          </tbody></table></div></div>
      </div>
    </>
  );
}
