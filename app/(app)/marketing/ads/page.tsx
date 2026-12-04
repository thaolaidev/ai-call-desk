import { Top } from "@/components/Top";
import { DemoNote, RangeChips } from "@/components/mkt/MktBar";
import { CAMPAIGNS, fmt, baht, rangeN } from "@/lib/mkt-demo";

export const dynamic = "force-dynamic";

export default async function Ads({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const n = rangeN((await searchParams).range);
  const k = n / 30;
  const rows = CAMPAIGNS.map((c) => ({ ...c, spend: c.spend * k, reach: c.reach * k, clicks: c.clicks * k, leads: c.leads * k }));
  const t = rows.reduce((a, c) => ({ spend: a.spend + c.spend, reach: a.reach + c.reach, clicks: a.clicks + c.clicks, leads: a.leads + c.leads }), { spend: 0, reach: 0, clicks: 0, leads: 0 });
  return (
    <>
      <Top title="โฆษณา · Meta Ads" sub="Facebook / Instagram"><RangeChips base="/marketing/ads" range={n} /></Top>
      <div className="view">
        <DemoNote what="Meta Ads" />
        <div className="kpis">
          <div className="card kpi ac"><span className="lbl">ค่าโฆษณา</span><span className="val">{baht(t.spend)}</span></div>
          <div className="card kpi ok"><span className="lbl">Lead</span><span className="val">{fmt(t.leads)}</span></div>
          <div className="card kpi wa"><span className="lbl">ต้นทุนต่อ lead</span><span className="val">{baht(t.spend / t.leads)}</span></div>
          <div className="card kpi cb"><span className="lbl">คนเห็น / คลิก</span><span className="val">{fmt(t.reach)}</span><span className="sub">คลิก {fmt(t.clicks)} · CTR {((t.clicks / t.reach) * 100).toFixed(2)}%</span></div>
        </div>
        <div className="card"><div className="card-h"><h3>แคมเปญ</h3><span className="mhint">เรียงตามค่าโฆษณา</span></div>
          <div className="tbl-wrap"><table className="mtbl"><thead><tr><th>แคมเปญ</th><th>สถานะ</th><th className="num">ค่าโฆษณา</th><th className="num">คนเห็น</th><th className="num">คลิก</th><th className="num">Lead</th><th className="num">ต่อ lead</th></tr></thead>
            <tbody>{rows.map((c) => { const cpl = c.spend / Math.max(1, c.leads); return (
              <tr key={c.name}><td>{c.name}</td><td><span className={`pill ${c.status === "on" ? "ok" : ""}`}>{c.status === "on" ? "กำลังทำงาน" : "ปิด"}</span></td><td className="num">{baht(c.spend)}</td><td className="num">{fmt(c.reach)}</td><td className="num">{fmt(c.clicks)}</td><td className="num">{fmt(c.leads)}</td><td className="num"><span className={`pill ${cpl > 150 ? "bad" : cpl > 95 ? "wa" : "ok"}`}>{baht(cpl)}</span></td></tr>); })}</tbody></table></div></div>
      </div>
    </>
  );
}
