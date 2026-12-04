import Link from "next/link";
import { Top } from "@/components/Top";
import { LineChart, MonthBars, HBars, Delta } from "@/components/mkt/Charts";
import { RangeChips, DemoNote } from "@/components/mkt/MktBar";
import { demoDays, monthly, sumBy, pctDelta, SOURCES, PAGES, QUERIES, CONVERSIONS, fmt, mmss, rangeN } from "@/lib/mkt-demo";

export const dynamic = "force-dynamic";

export default async function MarketingHome({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const n = rangeN((await searchParams).range);
  const all = demoDays(730);
  const cur = all.slice(-n), prev = all.slice(-2 * n, -n);
  const today = all.at(-1)!, lastWeekDay = all.at(-8)!;
  const thisMonth = all.filter((d) => d.date.slice(0, 7) === today.date.slice(0, 7));
  const prevMonth = all.filter((d) => d.date.slice(0, 7) !== today.date.slice(0, 7)).slice(-30).slice(0, thisMonth.length);
  const users = sumBy(cur, "users"), usersPrev = sumBy(prev, "users");
  const conv = CONVERSIONS.reduce((a, c) => a + c.v, 0);
  const opp = QUERIES.filter((q) => q.pos >= 4.5 && q.pos <= 20).sort((a, b) => b.imp - a.imp).slice(0, 5);
  const clicks = sumBy(cur, "clicks"), imp = sumBy(cur, "impressions");

  return (
    <>
      <Top title="ภาพรวมการตลาด" sub="thaolai.com · Google Analytics 4 · Search Console">
        <RangeChips base="/marketing" range={n} />
      </Top>
      <div className="view">
        <DemoNote what="GA4 และ Search Console" />
        <div className="kpis">
          <div className="card kpi ac"><span className="lbl">คนเข้าเว็บวันนี้</span><span className="val">{fmt(today.users)}</span><Delta v={pctDelta(today.users, lastWeekDay.users)} /></div>
          <div className="card kpi cb"><span className="lbl">{n === 365 ? "12 เดือน" : `${n} วันล่าสุด`}</span><span className="val">{fmt(users)}</span><Delta v={pctDelta(users, usersPrev)} /></div>
          <div className="card kpi ok"><span className="lbl">เดือนนี้</span><span className="val">{fmt(sumBy(thisMonth, "users"))}<small> ({thisMonth.length} วัน)</small></span><Delta v={pctDelta(sumBy(thisMonth, "users"), sumBy(prevMonth, "users"))} /></div>
          <div className="card kpi wa"><span className="lbl">Conversion (ทักไลน์/ลงประกาศ/โทร)</span><span className="val">{fmt(conv)}<small> ครั้ง</small></span><Delta v={8.3} /></div>
        </div>

        <div className="mgrid">
          <div className="card">
            <div className="card-h"><h3>คนเข้าเว็บรายวัน</h3><span className="mhint">เฉลี่ยวันละ {fmt(users / n)} คน</span></div>
            <div className="mlegend"><span><i style={{ background: "var(--accent)" }} />ผู้ใช้</span><span><i style={{ background: "#E3B92A" }} />ผู้ใช้ใหม่</span></div>
            <div className="mpad"><LineChart data={cur} label="คนเข้าเว็บรายวัน" series={[{ key: "users", color: "var(--accent)", fill: true, label: "ผู้ใช้" }, { key: "newUsers", color: "#E3B92A", label: "ผู้ใช้ใหม่" }]} /></div>
          </div>
          <div className="card">
            <div className="card-h"><h3>คนเข้าเว็บรายเดือน</h3><span className="mhint">12 เดือนล่าสุด</span></div>
            <div className="mpad"><MonthBars data={monthly(all)} label="คนเข้าเว็บรายเดือน" /></div>
          </div>
        </div>

        <div className="mgrid2">
          <div className="card">
            <div className="card-h"><h3>คนมาจากไหน</h3><Link className="mhint" href="/marketing/traffic">ดูทั้งหมด →</Link></div>
            <div className="mpad"><HBars rows={SOURCES.map((s) => ({ name: s.name, v: s.users, ai: s.ai }))} /></div>
          </div>
          <div className="card">
            <div className="card-h"><h3>หน้ายอดนิยม</h3><Link className="mhint" href="/marketing/traffic">ดูทั้งหมด →</Link></div>
            <div className="mpad" style={{ paddingTop: 4 }}>
              <table className="mtbl"><thead><tr><th>หน้า</th><th className="num">ผู้ใช้</th><th className="num">เวลาเฉลี่ย</th></tr></thead>
                <tbody>{PAGES.slice(0, 5).map((p) => <tr key={p.path}><td><span className="pg-name">{p.title}</span><span className="pg-url">{p.path}</span></td><td className="num">{fmt(p.users)}</td><td className="num">{mmss(p.sec)}</td></tr>)}</tbody></table>
            </div>
          </div>
        </div>

        <div className="mgrid2">
          <div className="card">
            <div className="card-h"><h3>SEO · Google Search</h3><Link className="mhint" href="/marketing/seo">ดูทั้งหมด →</Link></div>
            <div className="mpad stat4">
              <div><span>คลิก</span><b>{fmt(clicks)}</b></div><div><span>ขึ้นใน Google</span><b>{fmt(imp)}</b></div>
              <div><span>CTR</span><b>{((clicks / imp) * 100).toFixed(1)}%</b></div><div><span>อันดับเฉลี่ย</span><b>14.8</b></div>
            </div>
          </div>
          <div className="card">
            <div className="card-h"><h3>คีย์เวิร์ดใกล้ขึ้นหน้าแรก</h3><span className="mhint">อันดับ 5–20 · ปรับนิดเดียวขึ้นได้</span></div>
            <div className="mpad" style={{ paddingTop: 4 }}>
              <table className="mtbl"><thead><tr><th>คีย์เวิร์ด</th><th className="num">อันดับ</th><th className="num">ขึ้นใน Google</th><th></th></tr></thead>
                <tbody>{opp.map((q) => <tr key={q.q}><td>{q.q}</td><td className="num">{q.pos.toFixed(1)}</td><td className="num">{fmt(q.imp)}</td><td className="num"><Link className="btn sm" href={`/marketing/posts/new?kw=${encodeURIComponent(q.q)}`}>เขียน</Link></td></tr>)}</tbody></table>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
