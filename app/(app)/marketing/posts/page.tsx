import Link from "next/link";
import { Top } from "@/components/Top";
import { DemoNote } from "@/components/mkt/MktBar";
import { POSTS, POST_STATUS, fmt } from "@/lib/mkt-demo";

export const dynamic = "force-dynamic";
const TABS = [["all", "ทั้งหมด"], ["published", "เผยแพร่แล้ว"], ["scheduled", "ตั้งเวลาไว้"], ["review", "รอตรวจ"], ["draft", "ร่าง"]] as const;
const thDate = (d: string) => new Date(`${d}T12:00:00+07:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" });

export default async function Posts({ searchParams }: { searchParams: Promise<{ s?: string; q?: string }> }) {
  const sp = await searchParams;
  const st = TABS.some(([k]) => k === sp.s) ? sp.s! : "all";
  const q = (sp.q ?? "").trim().toLowerCase();
  const rows = POSTS.filter((p) => (st === "all" || p.status === st) && (!q || `${p.title} ${p.kw} ${p.slug}`.toLowerCase().includes(q)));
  const count = (k: string) => (k === "all" ? POSTS.length : POSTS.filter((p) => p.status === k).length);
  return (
    <>
      <Top title="บทความ" sub="เขียนที่นี่ แล้วยิงขึ้น thaolai.com/blog ผ่าน API"><Link className="btn primary" href="/marketing/posts/new">+ เขียนบทความ</Link></Top>
      <div className="view">
        <DemoNote what="ระบบบทความ (รอ dev ทำ API ฝั่ง thaolai.com)" />
        <nav className="segtabs" aria-label="สถานะบทความ">
          {TABS.map(([k, l]) => <Link key={k} href={k === "all" ? "/marketing/posts" : `/marketing/posts?s=${k}`} className={st === k ? "on" : ""}>{l} ({count(k)})</Link>)}
        </nav>
        <form className="chips" action="/marketing/posts">{st !== "all" && <input type="hidden" name="s" value={st} />}
          <input name="q" defaultValue={sp.q ?? ""} placeholder="ค้นหาชื่อ / คีย์เวิร์ด / slug" style={{ padding: "7px 12px", border: "1px solid var(--line)", borderRadius: 8, minWidth: 260, background: "var(--surface)" }} /><button className="btn sm">ค้นหา</button></form>
        <div className="card"><div className="tbl-wrap"><table className="mtbl">
          <thead><tr><th>บทความ</th><th>สถานะ</th><th>วันที่</th><th className="num">คะแนน SEO</th><th className="num">คลิก (30 วัน)</th><th className="num">อันดับ</th><th></th></tr></thead>
          <tbody>
            {rows.map((p) => { const s = POST_STATUS[p.status]; const tone = p.score >= 80 ? "ok" : p.score >= 60 ? "wa" : "bad"; return (
              <tr key={p.slug}>
                <td><span className="pg-name">{p.title}</span><span className="pg-url">/blog/{p.slug} · {p.cat} · คีย์เวิร์ด “{p.kw}”</span></td>
                <td><span className={`pill ${s.tone}`}>{s.label}</span></td>
                <td style={{ whiteSpace: "nowrap" }}>{thDate(p.date)}</td>
                <td className="num"><span className={`score ${tone}`}>{p.score}</span></td>
                <td className="num">{p.clicks ? fmt(p.clicks) : "–"}</td>
                <td className="num">{p.pos ? p.pos.toFixed(1) : "–"}</td>
                <td className="num"><Link className="btn sm" href={`/marketing/posts/new?edit=${p.slug}`}>แก้ไข</Link></td>
              </tr>); })}
            {!rows.length && <tr><td colSpan={7} className="mhint" style={{ textAlign: "center", padding: 30 }}>ไม่พบบทความ</td></tr>}
          </tbody></table></div></div>
      </div>
    </>
  );
}
