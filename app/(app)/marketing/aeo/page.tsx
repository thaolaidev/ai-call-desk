import { Top } from "@/components/Top";
import { HBars } from "@/components/mkt/Charts";
import { DemoNote } from "@/components/mkt/MktBar";
import { AI_PROMPTS, fmt } from "@/lib/mkt-demo";
import { loadMkt } from "@/lib/mkt-live";

export const dynamic = "force-dynamic";
const Mark = ({ v }: { v: boolean }) => <span className={`pill ${v ? "ok" : "bad"}`}>{v ? "พูดถึง" : "ไม่พูดถึง"}</span>;

export default async function Aeo() {
  const m = await loadMkt(30);
  const ai = m.aiSources;
  const total = AI_PROMPTS.length * 3, hit = AI_PROMPTS.reduce((a, p) => a + +p.chatgpt + +p.gemini + +p.perplexity, 0);
  return (
    <>
      <Top title="AEO · AI พูดถึงเราไหม" sub="ติดตามว่า ChatGPT / Gemini / Perplexity แนะนำเท่าไหร่ดอทคอมเมื่อมีคนถาม" />
      <div className="view">
        <DemoNote what="ตารางคำถามที่ถาม AI (ตัวถาม AI อัตโนมัติจะทำในขั้นถัดไป)" />
        <div className="kpis">
          <div className="card kpi cb"><span className="lbl">AI พูดถึงเรา</span><span className="val">{Math.round((hit / total) * 100)}%</span><span className="sub">{hit} จาก {total} คำตอบ</span></div>
          <div className="card kpi ac"><span className="lbl">คนเข้าเว็บจาก AI (30 วัน)</span><span className="val">{fmt(ai.reduce((a, s) => a + s.users, 0))}</span><span className="sub">{m.gaLive ? "ข้อมูลจริงจาก GA4" : "ตัวอย่าง (ยังไม่เชื่อม GA4)"}</span></div>
          <div className="card kpi ok"><span className="lbl">คำถามที่ติดตาม</span><span className="val">{AI_PROMPTS.length}</span><span className="sub">ถาม AI ซ้ำทุกสัปดาห์</span></div>
        </div>
        <div className="card">
          <div className="card-h"><h3>คำถามที่ติดตาม</h3><button className="btn sm" type="button" disabled>+ เพิ่มคำถาม</button></div>
          <div className="tbl-wrap"><table className="mtbl"><thead><tr><th>คนถาม AI ว่า</th><th>ChatGPT</th><th>Gemini</th><th>Perplexity</th><th>AI แนะนำคู่แข่ง</th></tr></thead>
            <tbody>{AI_PROMPTS.map((p) => <tr key={p.q}><td>{p.q}</td><td><Mark v={p.chatgpt} /></td><td><Mark v={p.gemini} /></td><td><Mark v={p.perplexity} /></td><td className="mhint">{p.rival}</td></tr>)}</tbody></table></div>
        </div>
        <div className="mgrid2">
          <div className="card"><div className="card-h"><h3>คนเข้าเว็บจาก AI</h3><span className="mhint">30 วัน</span></div><div className="mpad">{ai.length ? <HBars rows={ai.map((s) => ({ name: s.name, v: s.users, ai: true }))} /> : <p className="mhint" style={{ margin: 0 }}>30 วันนี้ยังไม่มีคนเข้าจาก AI</p>}</div></div>
          <div className="card"><div className="card-h"><h3>ทำให้ AI พูดถึงเรามากขึ้น</h3></div>
            <ul className="mpad steps">
              <li>บทความตอบคำถามตรงๆ ในย่อหน้าแรก + มี FAQ (schema)</li>
              <li>ข้อมูลบริษัทชัดเจน: 11 ปี · 2,000+ ดีล · ห้อง 30,000+ (หน้า About + Organization schema)</li>
              <li>ไม่บล็อก AI crawler ใน robots.txt (GPTBot, PerplexityBot, Google-Extended)</li>
              <li>ถูกพูดถึงบนเว็บอื่น: Pantip, รีวิว, ข่าว</li>
            </ul></div>
        </div>
      </div>
    </>
  );
}
