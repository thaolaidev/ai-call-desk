import { Top } from "@/components/Top";
import { LineChart, MonthBars, HBars, Delta } from "@/components/mkt/Charts";
import { RangeChips, LiveNote } from "@/components/mkt/MktBar";
import { pctDelta, fmt, mmss, rangeN } from "@/lib/mkt-demo";
import { loadMkt } from "@/lib/mkt-live";

export const dynamic = "force-dynamic";

export default async function Traffic({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const n = rangeN((await searchParams).range);
  const m = await loadMkt(n);
  const { users: u, newUsers: nu, sessions: ss } = m.tot;
  const aiUsers = m.aiSources.reduce((a, s) => a + s.users, 0);
  const pageSum = m.pages.reduce((a, x) => a + x.users, 0) || 1;
  return (
    <>
      <Top title="ผู้เข้าชมเว็บ" sub="Google Analytics 4 · thaolai.com"><RangeChips base="/marketing/traffic" range={n} /></Top>
      <div className="view">
        <LiveNote m={m} need={["ga"]} />
        <div className="kpis">
          <div className="card kpi ac"><span className="lbl">ผู้ใช้</span><span className="val">{fmt(u)}</span><Delta v={pctDelta(u, m.prev.users)} /></div>
          <div className="card kpi cb"><span className="lbl">ผู้ใช้ใหม่</span><span className="val">{fmt(nu)}</span><span className="sub">{u ? ((nu / u) * 100).toFixed(0) : 0}% ของผู้ใช้ · กลับมาซ้ำ {fmt(Math.max(0, u - nu))}</span></div>
          <div className="card kpi ok"><span className="lbl">การเข้าชม (session)</span><span className="val">{fmt(ss)}</span><span className="sub">{u ? (ss / u).toFixed(2) : 0} ครั้งต่อคน</span></div>
          <div className="card kpi wa"><span className="lbl">เวลาเฉลี่ยในเว็บ</span><span className="val">{mmss(m.tot.avgSec)}</span><span className="sub">อัตรามีส่วนร่วม {(m.tot.engRate * 100).toFixed(0)}%</span></div>
          <div className="card kpi"><span className="lbl">มาจาก AI</span><span className="val">{fmt(aiUsers)}</span><span className="sub">{m.aiSources.length ? m.aiSources.map((s) => s.name).join(" · ") : "ChatGPT · Gemini · Perplexity"}</span></div>
        </div>
        <div className="mgrid">
          <div className="card"><div className="card-h"><h3>ผู้ใช้รายวัน</h3><span className="mhint">เฉลี่ยวันละ {fmt(m.days.reduce((a, d) => a + d.users, 0) / Math.max(1, m.days.length))} คน</span></div>
            <div className="mlegend"><span><i style={{ background: "var(--accent)" }} />ผู้ใช้</span><span><i style={{ background: "#E3B92A" }} />ผู้ใช้ใหม่</span><span><i style={{ background: "var(--cb)" }} />การเข้าชม</span></div>
            <div className="mpad"><LineChart data={m.days} label="ผู้ใช้รายวัน" series={[{ key: "sessions", color: "var(--cb)", label: "การเข้าชม" }, { key: "users", color: "var(--accent)", fill: true, label: "ผู้ใช้" }, { key: "newUsers", color: "#E3B92A", label: "ผู้ใช้ใหม่" }]} /></div></div>
          <div className="card"><div className="card-h"><h3>รายเดือน</h3><span className="mhint">ผู้ใช้ · 12 เดือน</span></div><div className="mpad"><MonthBars data={m.monthly} label="ผู้ใช้รายเดือน" /></div></div>
        </div>
        <div className="mgrid3">
          <div className="card"><div className="card-h"><h3>แหล่งที่มา</h3></div><div className="mpad"><HBars rows={m.sources.map((s) => ({ name: s.name, v: s.users, ai: s.ai }))} /></div></div>
          <div className="card"><div className="card-h"><h3>อุปกรณ์</h3></div><div className="mpad"><HBars rows={m.devices} unit="%" /></div>
            <div className="card-h" style={{ borderTop: "1px solid var(--line)" }}><h3>พื้นที่</h3></div><div className="mpad"><HBars rows={m.cities} /></div></div>
          <div className="card"><div className="card-h"><h3>Conversion</h3><span className="mhint">key event ใน GA4</span></div>
            <div className="mpad">{m.conversions.length ? <HBars rows={m.conversions} /> : <p className="mhint" style={{ margin: 0 }}>ยังไม่มี key event</p>}</div>
            <p className="mpad mhint" style={{ paddingTop: 0 }}>ให้ dev ตั้ง event: กดทักไลน์ · ลงประกาศ · กดโทร · ส่งฟอร์มหาห้อง แล้วติ๊ก “Mark as key event” ใน GA4</p></div>
        </div>
        <div className="card"><div className="card-h"><h3>หน้าที่คนเข้า</h3><span className="mhint">{m.pages.length} หน้ายอดนิยม</span></div>
          <div className="tbl-wrap"><table className="mtbl"><thead><tr><th>หน้า</th><th className="num">ผู้ใช้</th><th className="num">เวลาเฉลี่ย</th><th className="num">สัดส่วน</th></tr></thead>
            <tbody>{m.pages.map((p) => <tr key={p.path}><td><span className="pg-name">{p.title}</span><span className="pg-url">{p.path}</span></td><td className="num">{fmt(p.users)}</td><td className="num">{mmss(p.sec)}</td><td className="num">{((p.users / pageSum) * 100).toFixed(1)}%</td></tr>)}</tbody></table></div></div>
      </div>
    </>
  );
}
