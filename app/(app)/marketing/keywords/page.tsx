import Link from "next/link";
import { Top } from "@/components/Top";
import { createClient } from "@/lib/supabase/server";
import { fmt } from "@/lib/mkt-demo";
import { loadMkt } from "@/lib/mkt-live";

export const dynamic = "force-dynamic";

/** ไอเดียคอนเทนต์: (1) คำถามจริงที่เจ้าของห้องถามในสายโทร (2) คีย์เวิร์ดจาก Search Console ที่ยังไม่มีบทความ */
export default async function Keywords() {
  const sb = await createClient();
  const { data, error } = await sb.from("calls").select("q:analysis->>owner_questions, started_at")
    .not("analysis->>owner_questions", "is", null).order("started_at", { ascending: false }).limit(2000);
  const counts = new Map<string, { q: string; n: number; last: string }>();
  for (const r of (data ?? []) as any[]) {
    for (const raw of String(r.q ?? "").split(/\s*·\s*/)) {
      const q = raw.replace(/["“”]/g, "").trim();
      if (q.length < 4) continue;
      const k = q.replace(/\s+|ครับ|ค่ะ|คะ|นะ/g, "").toLowerCase();
      const x = counts.get(k) ?? { q, n: 0, last: r.started_at };
      x.n++; counts.set(k, x);
    }
  }
  const asked = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 30);
  const m = await loadMkt(30);
  const { data: mine } = await sb.from("mkt_posts").select("id,keyword,title").neq("status", "deleted");
  const posts = (mine ?? []) as { id: string; keyword: string | null; title: string }[];
  // มีบทความที่ตั้งคีย์เวิร์ดนี้ หรือชื่อบทความมีคำนี้แล้ว
  const covered = (kw: string) => { const k = kw.trim().toLowerCase(); return posts.find((p) => (p.keyword ?? "").trim().toLowerCase() === k || p.title.toLowerCase().includes(k)); };
  const gaps = m.queries.filter((q) => q.pos > 3).map((q) => ({ ...q, post: covered(q.q) })).sort((a, b) => b.imp - a.imp).slice(0, 30);
  return (
    <>
      <Top title="คีย์เวิร์ด & ไอเดียคอนเทนต์" sub="หัวข้อที่ควรเขียน จากคำถามจริงของเจ้าของห้อง และคำที่คนค้นใน Google" />
      <div className="view">
        <div className="mgrid2">
          <div className="card">
            <div className="card-h"><h3>❓ เจ้าของห้องถามอะไรในสายโทร</h3><span className="mhint">ข้อมูลจริงจากระบบโทร · {asked.length} คำถาม</span></div>
            {error && <p className="mpad banner err">{error.message}</p>}
            <div className="tbl-wrap"><table className="mtbl"><thead><tr><th>คำถาม</th><th className="num">ถาม (ครั้ง)</th><th></th></tr></thead>
              <tbody>
                {asked.map((a) => <tr key={a.q}><td>{a.q}</td><td className="num">{a.n}</td><td className="num"><Link className="btn sm" href={`/marketing/posts/new?kw=${encodeURIComponent(a.q)}`}>เขียน</Link></td></tr>)}
                {!asked.length && <tr><td colSpan={3} className="mhint" style={{ padding: 20, textAlign: "center" }}>ยังไม่มีคำถามที่บันทึกไว้ (เก็บจากสายโหมดคุยสด / Gemini Live)</td></tr>}
              </tbody></table></div>
            <p className="mpad mhint" style={{ paddingTop: 8 }}>คำถามที่เจ้าของถามบ่อย = คำถามที่คนอื่นก็ค้นใน Google และถาม AI → เขียนเป็นบทความ + FAQ</p>
          </div>
          <div className="card">
            <div className="card-h"><h3>🔎 คนค้นใน Google</h3><span className="mhint">{m.gscLive ? "ข้อมูลจริง · Search Console 30 วัน" : "ข้อมูลตัวอย่าง · Search Console"}</span></div>
            <div className="tbl-wrap"><table className="mtbl"><thead><tr><th>คีย์เวิร์ด</th><th className="num">ขึ้นใน Google</th><th className="num">อันดับ</th><th>บทความ</th></tr></thead>
              <tbody>{gaps.map((g) => <tr key={g.q}><td>{g.q}</td><td className="num">{fmt(g.imp)}</td><td className="num">{g.pos.toFixed(1)}</td>
                <td>{g.post ? <Link className="pill ok" href={`/marketing/posts/new?edit=${g.post.id}`}>มีแล้ว · ปรับ</Link> : <Link className="btn sm" href={`/marketing/posts/new?kw=${encodeURIComponent(g.q)}`}>ยังไม่มี · เขียน</Link>}</td></tr>)}</tbody></table></div>
          </div>
        </div>
      </div>
    </>
  );
}
