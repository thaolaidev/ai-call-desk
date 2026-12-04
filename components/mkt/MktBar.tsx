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
  return <p className="demo-note">ข้อมูลตัวอย่าง (ตัวเลขสมมติ) · จะเป็นข้อมูลจริงเมื่อเชื่อม {what} ที่เมนู <Link href="/marketing/connect">เชื่อมต่อข้อมูล</Link></p>;
}
