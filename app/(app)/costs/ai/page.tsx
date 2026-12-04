import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Top } from "@/components/Top";
import { costOf, ratesFrom, TIER_LABEL, type Tier } from "@/lib/aicost";
import { saveAiRates } from "../actions";

export const dynamic = "force-dynamic";
type SP = Promise<{ range?: string }>;
const DAY = 24 * 3600_000;
const RANGES = [["today", "วันนี้"], ["7d", "7 วัน"], ["30d", "30 วัน"], ["month", "เดือนนี้"], ["all", "ทั้งหมด"]] as const;
const ymdBKK = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const startBKK = (ymd: string) => new Date(`${ymd}T00:00:00+07:00`);
const baht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const thDay = (ymd: string) => new Date(`${ymd}T12:00:00+07:00`).toLocaleDateString("th-TH", { weekday: "short", day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Bangkok" });
const TIERS: Tier[] = ["flash", "lite", "live"];

function fromOf(range: string): string | null {
  const t = ymdBKK(new Date()), today = startBKK(t);
  if (range === "today") return today.toISOString();
  if (range === "7d") return new Date(today.getTime() - 6 * DAY).toISOString();
  if (range === "month") return startBKK(`${t.slice(0, 7)}-01`).toISOString();
  if (range === "all") return null;
  return new Date(today.getTime() - 29 * DAY).toISOString();
}

type Day = { calls: number; cost: number; byTier: Record<Tier, number> };
const empty = (): Day => ({ calls: 0, cost: 0, byTier: { lite: 0, flash: 0, live: 0 } });

export default async function AiCostsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const range = RANGES.some(([k]) => k === sp.range) ? sp.range! : "30d";
  const from = fromOf(range);
  const sb = await createClient();
  const { data: st, error: stErr } = await sb.from("settings").select("ai_rates").eq("id", 1).maybeSingle();
  const rates = ratesFrom((st as any)?.ai_rates);

  const rows: any[] = [];
  let error: string | null = stErr ? "ยังไม่ได้รัน update_0023_ai_cost.sql ใน Supabase" : null;
  for (let off = 0; !error && off < 200_000; off += 1000) {
    let q = sb.from("calls").select("id, started_at, ai_usage").not("ai_usage", "is", null).order("started_at", { ascending: false }).order("id").range(off, off + 999);
    if (from) q = q.gte("started_at", from);
    const { data, error: e } = await q;
    if (e) { error = e.message.includes("ai_usage") ? "ยังไม่ได้รัน update_0023_ai_cost.sql ใน Supabase" : e.message; break; }
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }

  const byDay = new Map<string, Day>();
  const total = empty();
  for (const r of rows) {
    const c = costOf(r.ai_usage, rates);
    const d = ymdBKK(new Date(r.started_at));
    const v = byDay.get(d) ?? empty();
    for (const x of [v, total]) { x.calls++; x.cost += c.total; for (const t of TIERS) x.byTier[t] += c.byTier[t]; }
    byDay.set(d, v);
  }
  const days = [...byDay.entries()].sort(([a], [b]) => b.localeCompare(a));
  const maxCost = Math.max(0.01, ...days.map(([, v]) => v.cost));
  const label = RANGES.find(([k]) => k === range)?.[1] ?? "";

  return (
    <>
      <Top title="ค่าใช้จ่าย AI" sub={`${label} · คิดจาก token ที่ใช้จริงต่อสาย × ราคาต่อ 1 ล้าน token · 1 USD = ${rates.usd_thb} บาท`} />
      <div className="view">
        <nav className="segtabs" aria-label="ประเภทค่าใช้จ่าย">
          <Link href="/costs">ค่าโทร</Link>
          <Link href="/costs/ai" className="on" aria-current="page">ค่า AI</Link>
        </nav>
        {error && <p className="banner err">{error}</p>}
        <div className="chips" style={{ margin: "12px 0" }}>
          {RANGES.map(([k, l]) => <Link key={k} href={k === "30d" ? "/costs/ai" : `/costs/ai?range=${k}`} className={`fchip ${range === k ? "on" : ""}`}>{l}</Link>)}
        </div>

        <div className="kpis">
          <div className="card kpi ac"><span className="lbl">ค่า AI รวม</span><span className="val">฿{baht(total.cost)}</span><span className="sub">≈ ${(total.cost / rates.usd_thb).toFixed(2)}</span></div>
          <div className="card kpi cb"><span className="lbl">เฉลี่ยต่อสาย</span><span className="val">฿{baht(total.calls ? total.cost / total.calls : 0)}</span><span className="sub">จาก {total.calls.toLocaleString("th-TH")} สายที่มีข้อมูล</span></div>
          {TIERS.map((t, i) => (
            <div key={t} className={`card kpi ${["ok", "wa", "ac"][i]}`}><span className="lbl">{TIER_LABEL[t].split(" (")[0]}</span><span className="val">฿{baht(total.byTier[t])}</span><span className="sub">{TIER_LABEL[t].match(/\((.*)\)/)?.[1]}</span></div>
          ))}
        </div>

        <div className="card">
          <div className="card-h"><h3>สรุปรายวัน</h3><span className="hint">{days.length} วัน</span></div>
          <div className="tbl-wrap">
            <table className="tbl stack" style={{ minWidth: 640 }}>
              <thead><tr><th>วันที่</th><th style={{ textAlign: "right" }}>สาย</th>{TIERS.map((t) => <th key={t} style={{ textAlign: "right" }}>{TIER_LABEL[t].split(" (")[0].replace("Gemini ", "")}</th>)}<th style={{ textAlign: "right" }}>รวม (บาท)</th><th style={{ width: "18%" }}></th></tr></thead>
              <tbody>
                {days.map(([d, v]) => (
                  <tr key={d}>
                    <td data-label="วันที่">{thDay(d)}</td>
                    <td data-label="สาย" className="mono" style={{ textAlign: "right" }}>{v.calls}</td>
                    {TIERS.map((t) => <td key={t} data-label={t} className="mono" style={{ textAlign: "right" }}>{baht(v.byTier[t])}</td>)}
                    <td data-label="รวม" className="mono" style={{ textAlign: "right" }}><b>{baht(v.cost)}</b></td>
                    <td aria-hidden="true"><div className="bar" style={{ margin: 0 }}><i style={{ width: `${(v.cost / maxCost) * 100}%` }} /></div></td>
                  </tr>
                ))}
                {!days.length && <tr><td colSpan={7} className="empty">ยังไม่มีข้อมูลค่า AI ในช่วงนี้ (เริ่มนับตั้งแต่ลง v156)</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        <form action={saveAiRates} className="card card-b" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h3 style={{ margin: 0 }}>ราคา Gemini (USD ต่อ 1 ล้าน token)</h3>
          <p className="small muted" style={{ margin: 0 }}>ตั้งให้ตรงกับหน้าราคาของ Google และบิลจริงใน AI Studio · เปลี่ยนแล้วคำนวณย้อนหลังทั้งหมด · ตัวเลขเป็นค่าประมาณ</p>
          <label>1 USD = <input name="usd_thb" type="number" step="0.01" min="1" defaultValue={rates.usd_thb} style={{ width: 90 }} /> บาท</label>
          <div className="tbl-wrap">
            <table className="tbl" style={{ minWidth: 560 }}>
              <thead><tr><th>รุ่น</th><th>ข้อความเข้า</th><th>เสียงเข้า</th><th>ข้อความออก</th><th>เสียงออก</th></tr></thead>
              <tbody>
                {TIERS.map((t) => (
                  <tr key={t}>
                    <td>{TIER_LABEL[t]}</td>
                    {(["text_in", "audio_in", "out", "audio_out"] as const).map((k) => (
                      <td key={k}><input name={`${t}.${k}`} type="number" step="0.01" min="0" defaultValue={rates[t][k]} style={{ width: 80 }} disabled={t !== "live" && k === "audio_out"} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div><button className="btn sm primary">บันทึกราคา</button></div>
        </form>
      </div>
    </>
  );
}
