/** ช่วงวันที่ของตัวกรองหน้าผลการโทร / export (เวลาไทย) */
const DAY = 24 * 3600_000;
export const ymdBKK = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const startBKK = (ymd: string) => new Date(`${ymd}T00:00:00+07:00`);
/** ช่วงวันที่ตามตัวกรอง → [from, to) เป็น ISO (null = ไม่จำกัด) */
export function rangeOf(range: string, from?: string, to?: string): { from: string | null; to: string | null; label: string } {
  const today = startBKK(ymdBKK(new Date()));
  const ok = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (range === "custom" && (ok(from) || ok(to))) {
    const f = ok(from) ? startBKK(from!) : null;
    const t2 = ok(to) ? new Date(startBKK(to!).getTime() + DAY) : null;
    return { from: f?.toISOString() ?? null, to: t2?.toISOString() ?? null, label: `${from ?? "…"} ถึง ${to ?? "…"}` };
  }
  if (range === "yesterday") return { from: new Date(today.getTime() - DAY).toISOString(), to: today.toISOString(), label: "เมื่อวาน" };
  if (range === "7d") return { from: new Date(today.getTime() - 6 * DAY).toISOString(), to: null, label: "7 วันล่าสุด" };
  if (range === "30d") return { from: new Date(today.getTime() - 29 * DAY).toISOString(), to: null, label: "30 วันล่าสุด" };
  if (range === "all") return { from: null, to: null, label: "ทั้งหมด" };
  return { from: today.toISOString(), to: null, label: "วันนี้" };
}
