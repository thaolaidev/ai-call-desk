import Link from "next/link";
import { RANGES } from "@/lib/mkt-demo";

/** แถบเลือกช่วงวันที่ + ป้ายข้อมูลตัวอย่าง (ใช้ทุกหน้าในเมนูการตลาด) */
export function RangeChips({ base, range }: { base: string; range: number }) {
  return (
    <div className="chips">
      {RANGES.map(([k, l]) => <Link key={k} href={k === "30" ? base : `${base}?range=${k}`} className={`fchip ${String(range) === k ? "on" : ""}`}>{l}</Link>)}
    </div>
  );
}
export function DemoNote({ what = "GA4" }: { what?: string }) {
  return <p className="demo-note">ส่วนของ {what} เป็นข้อมูลตัวอย่าง (ตัวเลขสมมติ) · จะเป็นข้อมูลจริงเมื่อเชื่อมที่เมนู <Link href="/marketing/connect">เชื่อมต่อข้อมูล</Link></p>;
}

/** ป้ายบอกว่าหน้านี้ใช้ข้อมูลจริงหรือตัวอย่าง + แสดงข้อผิดพลาดตอนดึงข้อมูล */
export function LiveNote({ m, need }: { m: { gaLive: boolean; gscLive: boolean; errors: string[] }; need: ("ga" | "gsc")[] }) {
  const miss = need.filter((k) => (k === "ga" ? !m.gaLive : !m.gscLive)).map((k) => (k === "ga" ? "GA4" : "Search Console"));
  return (
    <>
      {m.errors.map((e) => <p key={e} className="banner err">ดึงข้อมูลไม่ได้ · {e}</p>)}
      {miss.length ? <DemoNote what={miss.join(" และ ")} /> : <p className="mhint" style={{ margin: 0 }}>● ข้อมูลจริงจาก {need.map((k) => (k === "ga" ? "GA4" : "Search Console")).join(" + ")} · อัปเดตทุก 10 นาที</p>}
    </>
  );
}
