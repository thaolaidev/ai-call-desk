import { Top } from "@/components/Top";
import { LineChart, MonthBars, HBars, Delta } from "@/components/mkt/Charts";
import { RangeChips, DemoNote } from "@/components/mkt/MktBar";
import { demoDays, monthly, sumBy, pctDelta, SOURCES, PAGES, DEVICES, CITIES, CONVERSIONS, fmt, mmss, rangeN } from "@/lib/mkt-demo";

export const dynamic = "force-dynamic";

export default async function Traffic({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const n = rangeN((await searchParams).range);
  const all = demoDays(730), cur = all.slice(-n), prev = all.slice(-2 * n, -n);
  const u = sumBy(cur, "users"), nu = sumBy(cur, "newUsers"), ss = sumBy(cur, "sessions");
  const aiUsers = SOURCES.filter((s) => s.ai).reduce((a, s) => a + s.users, 0);
  return (
    <>
      <Top title="ผู้เข้าชมเว็บ" sub="Google Analytics 4 · thaolai.com"><RangeChips base="/marketing/traffic" range={n} /></Top>
      <div className="view">
        <DemoNote />
        <div className="kpis">
          <div className="card kpi ac"><span className="lbl">ผู้ใช้</span><span className="val">{fmt(u)}</span><Delta v={pctDelta(u, sumBy(prev, "users"))} /></div>
          <div className="card kpi cb"><span className="lbl">ผู้ใช้ใหม่</span><span className="val">{fmt(nu)}</span><span className="sub">{((nu / u) * 100).toFixed(0)}% ของผู้ใช้ · กลับมาซ้ำ {fmt(u - nu)}</span></div>
          <div className="card kpi ok"><span className="lbl">การเข้าชม (session)</span><span className="val">{fmt(ss)}</span><span className="sub">{(ss / u).toFixed(2)} ครั้งต่อคน</span></div>
          <div className="card kpi wa"><span className="lbl">เวลาเฉลี่ยในเว็บ</span><span className="val">2:14</span><span className="sub">อัตรามีส่วนร่วม 61%</span></div>
          <div className="card kpi"><span className="lbl">มาจาก AI</span><span className="val">{fmt(aiUsers)}</span><span className="sub">ChatGPT · Gemini · Perplexity</span></div>
        </div>
        <div className="mgrid">
          <div className="card"><div className="card-h"><h3>ผู้ใช้รายวัน</h3><span className="mhint">เฉลี่ยวันละ {fmt(u / n)} คน</span></div>
            <div className="mlegend"><span><i style={{ background: "var(--accent)" }} />ผู้ใช้</span><span><i style={{ background: "#E3B92A" }} />ผู้ใช้ใหม่</span><span><i style={{ background: "var(--cb)" }} />การเข้าชม</span></div>
            <div className="mpad"><LineChart data={cur} label="ผู้ใช้รายวัน" series={[{ key: "sessions", color: "var(--cb)", label: "การเข้าชม" }, { key: "users", color: "var(--accent)", fill: true, label: "ผู้ใช้" }, { key: "newUsers", color: "#E3B92A", label: "ผู้ใช้ใหม่" }]} /></div></div>
          <div className="card"><div className="card-h"><h3>รายเดือน</h3><span className="mhint">ผู้ใช้ · 12 เดือน</span></div><div className="mpad"><MonthBars data={monthly(all)} label="ผู้ใช้รายเดือน" /></div></div>
        </div>
        <div className="mgrid3">
          <div className="card"><div className="card-h"><h3>แหล่งที่มา</h3></div><div className="mpad"><HBars rows={SOURCES.map((s) => ({ name: s.name, v: s.users, ai: s.ai }))} /></div></div>
          <div className="card"><div className="card-h"><h3>อุปกรณ์</h3></div><div className="mpad"><HBars rows={DEVICES} unit="%" /></div>
            <div className="card-h" style={{ borderTop: "1px solid var(--line)" }}><h3>พื้นที่</h3></div><div className="mpad"><HBars rows={CITIES} /></div></div>
          <div className="card"><div className="card-h"><h3>Conversion</h3><span className="mhint">event ใน GA4</span></div><div className="mpad"><HBars rows={CONVERSIONS} /></div>
            <p className="mpad mhint" style={{ paddingTop: 0 }}>ต้องให้ dev ตั้ง event: กดทักไลน์ · ลงประกาศ · กดโทร · ส่งฟอร์มหาห้อง</p></div>
        </div>
        <div className="card"><div className="card-h"><h3>หน้าที่คนเข้า</h3><span className="mhint">{PAGES.length} หน้ายอดนิยม</span></div>
          <div className="tbl-wrap"><table className="mtbl"><thead><tr><th>หน้า</th><th className="num">ผู้ใช้</th><th className="num">เวลาเฉลี่ย</th><th className="num">สัดส่วน</th></tr></thead>
            <tbody>{PAGES.map((p) => <tr key={p.path}><td><span className="pg-name">{p.title}</span><span className="pg-url">{p.path}</span></td><td className="num">{fmt(p.users)}</td><td className="num">{mmss(p.sec)}</td><td className="num">{((p.users / PAGES.reduce((a, x) => a + x.users, 0)) * 100).toFixed(1)}%</td></tr>)}</tbody></table></div></div>
      </div>
    </>
  );
}
