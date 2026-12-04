import Link from "next/link";
import { Top } from "@/components/Top";
import { LineChart, Delta } from "@/components/mkt/Charts";
import { RangeChips, LiveNote } from "@/components/mkt/MktBar";
import { pctDelta, fmt, rangeN } from "@/lib/mkt-demo";
import { loadMkt } from "@/lib/mkt-live";

export const dynamic = "force-dynamic";
const thDate = (d: string) => new Date(`${d}T12:00:00+07:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short" });

export default async function Seo({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const n = rangeN((await searchParams).range);
  const m = await loadMkt(n);
  const { clicks: c, imp: i, pos } = m.seo;
  // ข้อมูล Search Console มาช้า 1–2 วัน → ตัดวันที่ยังไม่มีข้อมูลออกจากกราฟ
  const days = m.seo.lastDate ? m.days.filter((d) => d.date <= m.seo.lastDate!) : m.days;
  const opp = m.queries.filter((q) => q.pos >= 4.5 && q.pos <= 20).sort((a, b) => b.imp - a.imp).slice(0, 15);
  const lowCtr = m.queries.filter((q) => q.pos <= 5 && q.imp >= 50 && q.clicks / q.imp < 0.08).sort((a, b) => b.imp - a.imp).slice(0, 15);
  const top = [...m.queries].sort((a, b) => b.clicks - a.clicks).slice(0, 50);
  return (
    <>
      <Top title="SEO · Google Search" sub={`Google Search Console · thaolai.com${m.seo.lastDate ? ` · ข้อมูลถึง ${thDate(m.seo.lastDate)}` : ""}`}><RangeChips base="/marketing/seo" range={n} /></Top>
      <div className="view">
        <LiveNote m={m} need={["gsc"]} />
        <div className="kpis">
          <div className="card kpi ac"><span className="lbl">คลิกจาก Google</span><span className="val">{fmt(c)}</span><Delta v={pctDelta(c, m.seo.prevClicks)} /></div>
          <div className="card kpi cb"><span className="lbl">ขึ้นใน Google (impressions)</span><span className="val">{fmt(i)}</span><Delta v={pctDelta(i, m.seo.prevImp)} /></div>
          <div className="card kpi ok"><span className="lbl">CTR</span><span className="val">{i ? ((c / i) * 100).toFixed(2) : "0"}%</span><span className="sub">คลิก ÷ ขึ้นใน Google</span></div>
          <div className="card kpi wa"><span className="lbl">อันดับเฉลี่ย</span><span className="val">{pos.toFixed(1)}</span>{m.seo.prevPos ? <Delta v={pctDelta(pos, m.seo.prevPos)} invert /> : null}</div>
        </div>
        <div className="card"><div className="card-h"><h3>คลิกและการขึ้นใน Google รายวัน</h3></div>
          <div className="mlegend"><span><i style={{ background: "var(--accent)" }} />คลิก</span><span><i style={{ background: "var(--cb)" }} />ขึ้นใน Google ÷ 20</span></div>
          <div className="mpad"><LineChart data={days.map((d) => ({ ...d, impScaled: d.impressions / 20 }))} label="คลิกรายวัน" series={[{ key: "impScaled", color: "var(--cb)", label: "ขึ้นใน Google" }, { key: "clicks", color: "var(--accent)", fill: true, label: "คลิก" }]} /></div></div>
        <div className="mgrid2">
          <div className="card"><div className="card-h"><h3>🎯 ใกล้ขึ้นหน้าแรก</h3><span className="mhint">อันดับ 5–20 · เขียนเพิ่ม/ปรับบทความเดิม</span></div>
            <div className="mpad" style={{ paddingTop: 4 }}><table className="mtbl"><thead><tr><th>คีย์เวิร์ด</th><th className="num">อันดับ</th><th className="num">ขึ้นใน Google</th><th></th></tr></thead>
              <tbody>{opp.map((q) => <tr key={q.q}><td>{q.q}</td><td className="num">{q.pos.toFixed(1)}</td><td className="num">{fmt(q.imp)}</td><td className="num"><Link className="btn sm" href={`/marketing/posts/new?kw=${encodeURIComponent(q.q)}`}>เขียน</Link></td></tr>)}
                {!opp.length && <tr><td colSpan={4} className="mhint">ไม่มี</td></tr>}</tbody></table></div></div>
          <div className="card"><div className="card-h"><h3>✏️ ติดอันดับดีแต่คนไม่ค่อยคลิก</h3><span className="mhint">ปรับ title / description ให้น่าคลิก</span></div>
            <div className="mpad" style={{ paddingTop: 4 }}><table className="mtbl"><thead><tr><th>คีย์เวิร์ด</th><th className="num">อันดับ</th><th className="num">CTR</th></tr></thead>
              <tbody>{lowCtr.map((q) => <tr key={q.q}><td>{q.q}</td><td className="num">{q.pos.toFixed(1)}</td><td className="num">{((q.clicks / q.imp) * 100).toFixed(1)}%</td></tr>)}
                {!lowCtr.length && <tr><td colSpan={3} className="mhint">ไม่มี · คีย์เวิร์ดอันดับดีได้คลิกตามปกติ</td></tr>}</tbody></table></div></div>
        </div>
        <div className="mgrid2">
          <div className="card"><div className="card-h"><h3>คีย์เวิร์ดทั้งหมด</h3><span className="mhint">50 อันดับแรก · เรียงตามคลิก</span></div>
            <div className="tbl-wrap"><table className="mtbl"><thead><tr><th>คีย์เวิร์ด</th><th className="num">คลิก</th><th className="num">ขึ้นใน Google</th><th className="num">CTR</th><th className="num">อันดับ</th></tr></thead>
              <tbody>{top.map((q) => <tr key={q.q}><td>{q.q}</td><td className="num">{fmt(q.clicks)}</td><td className="num">{fmt(q.imp)}</td><td className="num">{q.imp ? ((q.clicks / q.imp) * 100).toFixed(1) : 0}%</td><td className="num">{q.pos.toFixed(1)}</td></tr>)}</tbody></table></div></div>
          <div className="card"><div className="card-h"><h3>หน้าที่ได้คลิกจาก Google</h3></div>
            <div className="tbl-wrap"><table className="mtbl"><thead><tr><th>หน้า</th><th className="num">คลิก</th><th className="num">อันดับ</th></tr></thead>
              <tbody>{m.seoPages.map((p) => <tr key={p.path}><td><span className="pg-url" style={{ fontSize: 13 }}>{p.path}</span></td><td className="num">{fmt(p.clicks)}</td><td className="num">{p.pos.toFixed(1)}</td></tr>)}</tbody></table></div></div>
        </div>
      </div>
    </>
  );
}
