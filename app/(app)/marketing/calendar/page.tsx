import Link from "next/link";
import { Top } from "@/components/Top";
import { DemoNote } from "@/components/mkt/MktBar";
import { POSTS } from "@/lib/mkt-demo";

export const dynamic = "force-dynamic";
const WD = ["จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."];
const ymd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

export default async function Calendar({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const sp = await searchParams;
  const today = ymd(new Date());
  const ym = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : today.slice(0, 7);
  const [y, m] = ym.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)), days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // เริ่มวันจันทร์
  const cells = Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => { const d = i - lead + 1; return d >= 1 && d <= days ? `${ym}-${String(d).padStart(2, "0")}` : null; });
  const shift = (k: number) => { const d = new Date(Date.UTC(y, m - 1 + k, 1)); return d.toISOString().slice(0, 7); };
  const title = first.toLocaleDateString("th-TH", { month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <>
      <Top title="ปฏิทินคอนเทนต์" sub="วางแผนวันลงบทความ · ร่าง → รอตรวจ → ตั้งเวลา → เผยแพร่">
        <div className="chips"><Link className="btn sm" href={`/marketing/calendar?m=${shift(-1)}`}>‹</Link><b style={{ alignSelf: "center", padding: "0 6px" }}>{title}</b><Link className="btn sm" href={`/marketing/calendar?m=${shift(1)}`}>›</Link><Link className="btn sm primary" href="/marketing/posts/new">+ เขียนบทความ</Link></div>
      </Top>
      <div className="view">
        <DemoNote what="ระบบบทความ" />
        <div className="card" style={{ overflow: "hidden" }}>
          <div className="cal">
            {WD.map((w) => <div key={w} className="hd">{w}</div>)}
            {cells.map((d, i) => (
              <div key={i} className={`${d ? "" : "muted-d"} ${d === today ? "today" : ""}`}>
                {d && <b style={{ fontSize: 12 }}>{Number(d.slice(8))}</b>}
                {d && POSTS.filter((p) => p.date === d).map((p) => (
                  <Link key={p.slug} href={`/marketing/posts/new?edit=${p.slug}`} className={`ev ${p.status === "published" ? "pub" : p.status === "draft" ? "draft" : ""}`} style={{ textDecoration: "none" }}>{p.title}</Link>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="chips mhint"><span className="pill ok">เผยแพร่แล้ว</span><span className="pill wa">ตั้งเวลา / รอตรวจ</span><span className="pill">ร่าง</span></div>
      </div>
    </>
  );
}
