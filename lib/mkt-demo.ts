/**
 * ข้อมูลตัวอย่างของเมนูการตลาด (ใช้แสดงหน้าตาก่อนเชื่อม GA4 / Search Console / Meta)
 * ตัวเลขคงที่ทุกครั้ง (สุ่มแบบมี seed) · เมื่อเชื่อมข้อมูลจริงแล้วจะแทนที่ด้วยข้อมูลจาก API
 */
export type DayPt = { date: string; users: number; newUsers: number; sessions: number; clicks: number; impressions: number };

const DAY = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
function rng(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

export function demoDays(n = 365): DayPt[] {
  const r = rng(7), end = Date.now();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(end - (n - 1 - i) * DAY);
    const wk = [0.78, 1.05, 1.08, 1.06, 1.02, 0.95, 0.8][d.getUTCDay()];
    const users = Math.round((1400 + (i * 1000) / n * 1.0) * wk * (0.9 + r() * 0.2));
    const impressions = Math.round(users * (4.2 + r()));
    return { date: ymd(d), users, newUsers: Math.round(users * (0.62 + r() * 0.08)), sessions: Math.round(users * 1.34), clicks: Math.round(impressions * (0.024 + r() * 0.006)), impressions };
  });
}
export const sumBy = <T,>(a: T[], k: keyof T) => a.reduce((x, y) => x + (Number(y[k]) || 0), 0);
export function monthly(days: DayPt[], k: keyof DayPt = "users") {
  const m = new Map<string, number>();
  for (const d of days) m.set(d.date.slice(0, 7), (m.get(d.date.slice(0, 7)) ?? 0) + (Number(d[k]) || 0));
  return [...m.entries()].slice(-12).map(([month, v]) => ({ month, v }));
}
export const pctDelta = (a: number, b: number) => (b ? ((a - b) / b) * 100 : 0);

export const SOURCES = [
  { name: "Google (ค้นหา)", users: 21840 }, { name: "เข้าเว็บตรง", users: 9120 }, { name: "Facebook", users: 6410 },
  { name: "LINE", users: 4880 }, { name: "โฆษณา", users: 3210 }, { name: "เว็บอื่นแนะนำ", users: 1450 },
  { name: "ChatGPT", users: 640, ai: true }, { name: "Gemini", users: 280, ai: true }, { name: "Perplexity", users: 95, ai: true },
];
export const PAGES = [
  { title: "หน้าแรก", path: "/", users: 18420, sec: 72 }, { title: "สินทรัพย์ทั้งหมด", path: "/assets", users: 12960, sec: 165 },
  { title: "คอนโดติด BTS/MRT", path: "/assets?near=bts", users: 6310, sec: 128 }, { title: "Ideo Sukhumvit 93", path: "/condo/ideo-sukhumvit-93", users: 2140, sec: 111 },
  { title: "ปล่อยเช่าคอนโดต้องเสียภาษีอะไรบ้าง", path: "/blog/condo-rental-tax-guide", users: 1870, sec: 214 }, { title: "ลงประกาศฟรี", path: "/post-property", users: 1620, sec: 96 },
];
export const DEVICES = [{ name: "มือถือ", v: 74 }, { name: "คอมพิวเตอร์", v: 23 }, { name: "แท็บเล็ต", v: 3 }];
export const CITIES = [{ name: "กรุงเทพฯ", v: 31240 }, { name: "นนทบุรี", v: 4120 }, { name: "สมุทรปราการ", v: 2870 }, { name: "ปทุมธานี", v: 1980 }, { name: "ต่างประเทศ", v: 2410 }];
export const CONVERSIONS = [{ name: "ทักไลน์", v: 236 }, { name: "ลงประกาศฟรี", v: 98 }, { name: "กดโทร", v: 54 }, { name: "ฟอร์มหาห้อง", v: 24 }];
export const QUERIES = [
  { q: "คอนโดให้เช่า อโศก", clicks: 412, imp: 9820, pos: 6.4 }, { q: "เช่าคอนโด ใกล้ bts", clicks: 288, imp: 7310, pos: 8.1 },
  { q: "thaolai", clicks: 1960, imp: 2410, pos: 1.1 }, { q: "เท่าไหร่ดอทคอม", clicks: 1240, imp: 1530, pos: 1.0 },
  { q: "ปล่อยเช่าคอนโด เสียภาษี", clicks: 96, imp: 3940, pos: 11.2 }, { q: "คอนโด pet friendly กรุงเทพ", clicks: 61, imp: 2880, pos: 13.7 },
  { q: "คอนโดใกล้มหาลัย", clicks: 154, imp: 4120, pos: 7.6 }, { q: "ideo sukhumvit 93 ให้เช่า", clicks: 133, imp: 1870, pos: 4.2 },
  { q: "เงินประกันค่าเช่าคอนโด กี่เดือน", clicks: 22, imp: 1640, pos: 16.9 }, { q: "สัญญาเช่าคอนโด", clicks: 31, imp: 2210, pos: 18.4 },
];
export const AI_PROMPTS = [
  { q: "หาคอนโดให้เช่าแถวอโศก แนะนำเว็บไหนดี", chatgpt: true, gemini: false, perplexity: true, rival: "DDproperty, Hipflat" },
  { q: "ฝากปล่อยเช่าคอนโดกับเอเจนต์ไหนดี", chatgpt: false, gemini: false, perplexity: false, rival: "Plus Property, FazWaz" },
  { q: "เว็บหาห้องเช่าคอนโดที่อัปเดตสถานะห้องว่าง", chatgpt: true, gemini: true, perplexity: false, rival: "Livinginsider" },
  { q: "ปล่อยเช่าคอนโดต้องเสียภาษีอะไรบ้าง", chatgpt: false, gemini: true, perplexity: true, rival: "กรมสรรพากร, DDproperty" },
  { q: "คอนโด pet friendly ให้เช่า กรุงเทพ", chatgpt: false, gemini: false, perplexity: true, rival: "Hipflat" },
];
export const CAMPAIGNS = [
  { name: "เจ้าของปล่อยเช่า · Lead form", status: "on", spend: 18400, reach: 182000, clicks: 3920, leads: 214 },
  { name: "ผู้เช่า · คอนโดติด BTS", status: "on", spend: 12600, reach: 241000, clicks: 6120, leads: 132 },
  { name: "Retarget · เข้าเว็บแล้วไม่ทัก", status: "on", spend: 5200, reach: 38000, clicks: 1410, leads: 61 },
  { name: "Pet friendly (ทดลอง)", status: "off", spend: 2100, reach: 26000, clicks: 520, leads: 9 },
];
export const POSTS = [
  { slug: "condo-rental-tax-guide", title: "ปล่อยเช่าคอนโดต้องเสียภาษีอะไรบ้าง สรุปให้เจ้าของห้องเข้าใจง่าย", cat: "คู่มือเจ้าของห้อง", status: "published", date: "2026-12-03", score: 86, clicks: 412, pos: 9.4, kw: "ปล่อยเช่าคอนโด ภาษี" },
  { slug: "deposit-advance-rent", title: "เงินประกันกับค่าเช่าล่วงหน้า เก็บกี่เดือนถึงจะเหมาะ", cat: "คู่มือเจ้าของห้อง", status: "published", date: "2026-12-01", score: 78, clicks: 188, pos: 12.1, kw: "เงินประกันค่าเช่า" },
  { slug: "foreign-tenant-checklist", title: "ให้ชาวต่างชาติเช่าคอนโด ต้องเช็กอะไรบ้าง", cat: "คู่มือเจ้าของห้อง", status: "review", date: "2026-12-08", score: 71, clicks: 0, pos: null, kw: "ผู้เช่าต่างชาติ" },
  { slug: "first-condo-rent-checklist", title: "เช่าคอนโดครั้งแรก เช็กลิสต์ก่อนเซ็นสัญญา", cat: "คู่มือผู้เช่า", status: "draft", date: "2026-12-12", score: 54, clicks: 0, pos: null, kw: "เช่าคอนโดครั้งแรก" },
  { slug: "condo-near-bts-phaholyothin", title: "รวมคอนโดใกล้ BTS พหลโยธิน 59 ราคาเช่าเริ่มหมื่นต้นๆ", cat: "รีวิวทำเล", status: "scheduled", date: "2026-12-10", score: 82, clicks: 0, pos: null, kw: "คอนโดใกล้ bts พหลโยธิน" },
  { slug: "pet-friendly-condo-bangkok", title: "คอนโด Pet Friendly ในกรุงเทพฯ เลือกยังไงให้อยู่สบาย", cat: "คู่มือผู้เช่า", status: "published", date: "2026-11-15", score: 74, clicks: 96, pos: 15.8, kw: "คอนโด pet friendly" },
];
export const POST_STATUS: Record<string, { label: string; tone: string }> = {
  published: { label: "เผยแพร่แล้ว", tone: "ok" }, scheduled: { label: "ตั้งเวลาไว้", tone: "cb" }, review: { label: "รอตรวจ", tone: "wa" }, draft: { label: "ร่าง", tone: "" },
};
export const fmt = (n: number) => Math.round(n).toLocaleString("th-TH");
export const baht = (n: number) => `฿${Math.round(n).toLocaleString("th-TH")}`;
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
export const RANGES = [["7", "7 วัน"], ["30", "30 วัน"], ["90", "90 วัน"], ["365", "12 เดือน"]] as const;
export const rangeN = (r?: string) => (["7", "30", "90", "365"].includes(String(r)) ? Number(r) : 30);
