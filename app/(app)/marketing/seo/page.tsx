import Link from "next/link";
import { Top } from "@/components/Top";
import { LineChart, Delta } from "@/components/mkt/Charts";
import { RangeChips, DemoNote } from "@/components/mkt/MktBar";
import { demoDays, sumBy, pctDelta, QUERIES, PAGES, fmt, rangeN } from "@/lib/mkt-demo";

export const dynamic = "force-dynamic";

export default async function Seo({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const n = rangeN((await searchParams).range);
  const all = demoDays(730), cur = all.slice(-n), prev = all.slice(-2 * n, -n);
  const c = sumBy(cur, "clicks"), i = sumBy(cur, "impressions");
  const opp = QUERIES.filter((q) => q.pos >= 4.5 && q.pos <= 20).sort((a, b) => b.imp - a.imp);
  const lowCtr = QUERIES.filter((q) => q.pos <= 5 && q.clicks / q.imp < 0.08);
  return (
    <>
      <Top title="SEO · Google Search" sub="Google Search Console · thaolai.com"><RangeChips base="/marketing/seo" range={n} /></Top>
      <div className="view">
        <DemoNote what="Search Console" />
        <div className="kpis">
          <div className="card kpi ac"><span className="lbl">คลิกจาก Google</span><span className="val">{fmt(c)}</span><Delta v={pctDelta(c, sumBy(prev, "clicks"))} /></div>
          <div className="card kpi cb"><span className="lbl">ขึ้นใน Google (impressions)</span><span className="val">{fmt(i)}</span><Delta v={pctDelta(i, sumBy(prev, "impressions"))} /></div>
          <div className="card kpi ok"><span className="lbl">CTR</span><span className="val">{((c / i) * 100).toFixed(2)}%</span><span className="sub">คลิก ÷ ขึ้นใน Google</span></div>
          <div className="card kpi wa"><span className="lbl">อันดับเฉลี่ย</span><span className="val">14.8</span><Delta v={-6.2} invert /></div>
        </div>
        <div className="card"><div className="card-h"><h3>คลิกและการขึ้นใน Google รายวัน</h3></div>
          <div className="mlegend"><span><i style={{ background: "var(--accent)" }} />คลิก</span><span><i style={{ background: "var(--cb)" }} />ขึ้นใน Google ÷ 20</span></div>
          <div className="mpad"><LineChart data={cur.map((d) => ({ ...d, impScaled: d.impressions / 20 }))} label="คลิกรายวัน" series={[{ key: "impScaled", color: "var(--cb)", label: "ขึ้นใน Google" }, { key: "clicks", color: "var(--accent)", fill: true, label: "คลิก" }]} /></div></div>
        <div className="mgrid2">
          <div className="card"><div className="card-h"><h3>🎯 ใกล้ขึ้นหน้าแรก</h3><span className="mhint">อันดับ 5–20 · เขียนเพิ่ม/ปรับบทความเดิม</span></div>
            <div className="mpad" style={{ paddingTop: 4 }}><table className="mtbl"><thead><tr><th>คีย์เวิร์ด</th><th className="num">อันดับ</th><th className="num">ขึ้นใน Google</th><th></th></tr></thead>
              <tbody>{opp.map((q) => <tr key={q.q}><td>{q.q}</td><td className="num">{q.pos.toFixed(1)}</td><td className="num">{fmt(q.imp)}</td><td className="num"><Link className="btn sm" href={`/marketing/posts/new?kw=${encodeURIComponent(q.q)}`}>เขียน</Link></td></tr>)}</tbody></table></div></div>
          <div className="card"><div className="card-h"><h3>✏️ ติดอันดับดีแต่คนไม่ค่อยคลิก</h3><span className="mhint">ปรับ title / description ให้น่าคลิก</span></div>
            <div className="mpad" style={{ paddingTop: 4 }}><table className="mtbl"><thead><tr><th>คีย์เวิร์ด</th><th className="num">อันดับ</th><th className="num">CTR</th></tr></thead>
              <tbody>{(lowCtr.length ? lowCtr : QUERIES.slice(7, 9)).map((q) => <tr key={q.q}><td>{q.q}</td><td className="num">{q.pos.toFixed(1)}</td><td className="num">{((q.clicks / q.imp) * 100).toFixed(1)}%</td></tr>)}</tbody></table></div></div>
        </div>
        <div className="mgrid2">
          <div className="card"><div className="card-h"><h3>คีย์เวิร์ดทั้งหมด</h3><span className="mhint">เรียงตามคลิก</span></div>
            <div className="tbl-wrap"><table className="mtbl"><thead><tr><th>คีย์เวิร์ด</th><th className="num">คลิก</th><th className="num">ขึ้นใน Google</th><th className="num">CTR</th><th className="num">อันดับ</th></tr></thead>
              <tbody>{[...QUERIES].sort((a, b) => b.clicks - a.clicks).map((q) => <tr key={q.q}><td>{q.q}</td><td className="num">{fmt(q.clicks)}</td><td className="num">{fmt(q.imp)}</td><td className="num">{((q.clicks / q.imp) * 100).toFixed(1)}%</td><td className="num">{q.pos.toFixed(1)}</td></tr>)}</tbody></table></div></div>
          <div className="card"><div className="card-h"><h3>หน้าที่ได้คลิกจาก Google</h3></div>
            <div className="tbl-wrap"><table className="mtbl"><thead><tr><th>หน้า</th><th className="num">คลิก</th><th className="num">อันดับ</th></tr></thead>
              <tbody>{PAGES.map((p, k) => <tr key={p.path}><td><span className="pg-name">{p.title}</span><span className="pg-url">{p.path}</span></td><td className="num">{fmt(p.users * 0.42)}</td><td className="num">{(3 + k * 2.7).toFixed(1)}</td></tr>)}</tbody></table></div></div>
        </div>
      </div>
    </>
  );
}
