/**
 * ดึงข้อมูลจริงจาก GA4 (Analytics Data API) และ Search Console
 * ยืนยันตัวด้วย Service Account (GOOGLE_SA_EMAIL + GOOGLE_SA_KEY) · ไม่ใช้ไลบรารีเพิ่ม
 * ส่วนไหนยังไม่เชื่อม/ดึงไม่ได้ → ใช้ข้อมูลตัวอย่างแทน และบอกในหน้าว่าส่วนไหนเป็นตัวอย่าง
 * ผลลัพธ์จำไว้ 10 นาที (ลดการเรียก API)
 */
import { createSign } from "node:crypto";
import { demoDays, monthly, sumBy, SOURCES, PAGES, DEVICES, CITIES, CONVERSIONS, QUERIES, type DayPt } from "@/lib/mkt-demo";

const TTL = 10 * 60_000;
const cache = new Map<string, { t: number; v: unknown }>();
async function memo<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const c = cache.get(key);
  if (c && Date.now() - c.t < TTL) return c.v as T;
  const v = await fn();
  cache.set(key, { t: Date.now(), v });
  return v;
}

/* ---------- Google auth (JWT → access token) ---------- */
function creds() {
  let email = (process.env.GOOGLE_SA_EMAIL ?? "").trim();
  let key = (process.env.GOOGLE_SA_KEY ?? "").trim();
  if (key.startsWith("{")) { // เผื่อวางไฟล์ JSON ทั้งไฟล์
    try { const j = JSON.parse(key); key = j.private_key ?? ""; email ||= j.client_email ?? ""; } catch { /* ใช้ค่าเดิม */ }
  }
  key = key.replace(/^"+|"+$/g, "").replace(/\\n/g, "\n").trim();
  return { email, key };
}
export const gaReady = () => !!(process.env.GA4_PROPERTY_ID && creds().email && creds().key);
export const gscReady = () => !!(process.env.GSC_SITE && creds().email && creds().key);

let tok: { v: string; exp: number } | null = null;
async function token(): Promise<string> {
  if (tok && tok.exp > Date.now() + 60_000) return tok.v;
  const { email, key } = creds();
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: email, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
    scope: "https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/webmasters.readonly",
  })}`;
  let sig: string;
  try { sig = createSign("RSA-SHA256").update(unsigned).sign(key, "base64url"); }
  catch { throw new Error("GOOGLE_SA_KEY อ่านไม่ได้ — ต้องเป็นค่า private_key ตั้งแต่ -----BEGIN PRIVATE KEY----- ถึง -----END PRIVATE KEY-----"); }
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }),
    cache: "no-store",
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google login ไม่ผ่าน: ${j.error_description ?? j.error ?? r.status}`);
  tok = { v: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return tok.v;
}
async function gpost(url: string, body: unknown) {
  const r = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${await token()}`, "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message ?? `HTTP ${r.status}`);
  return j;
}

/* ---------- GA4 ---------- */
type Row = { d: string[]; m: number[] };
async function ga(body: Record<string, unknown>): Promise<Row[]> {
  return memo(`ga:${JSON.stringify(body)}`, async () => {
    const j = await gpost(`https://analyticsdata.googleapis.com/v1beta/properties/${process.env.GA4_PROPERTY_ID}:runReport`, body);
    return ((j.rows ?? []) as any[]).map((r) => ({ d: (r.dimensionValues ?? []).map((x: any) => x.value), m: (r.metricValues ?? []).map((x: any) => Number(x.value) || 0) }));
  });
}
const R = (startDate: string, endDate = "today") => [{ startDate, endDate }];
const ago = (k: number) => (k <= 0 ? "today" : `${k}daysAgo`);

/* ---------- Search Console ---------- */
async function gsc(body: Record<string, unknown>): Promise<{ keys: string[]; clicks: number; impressions: number; ctr: number; position: number }[]> {
  return memo(`gsc:${JSON.stringify(body)}`, async () => {
    const j = await gpost(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(process.env.GSC_SITE!)}/searchAnalytics/query`, { dataState: "all", ...body });
    return j.rows ?? [];
  });
}
const bkk = (offsetDays = 0) => {
  const d = new Date(Date.now() - offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
};
const ga2ymd = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

/* ---------- ป้ายภาษาไทย ---------- */
const CHANNEL: Record<string, string> = {
  "Organic Search": "ค้นหา (Google ฯลฯ)", Direct: "เข้าเว็บตรง", "Organic Social": "โซเชียล (ไม่ใช่โฆษณา)", "Paid Social": "โฆษณาโซเชียล",
  "Paid Search": "โฆษณา Google", Referral: "เว็บอื่นแนะนำ", Unassigned: "ไม่ทราบที่มา", Email: "อีเมล", "Organic Video": "วิดีโอ",
  "Cross-network": "โฆษณาหลายช่องทาง", Display: "โฆษณาแบนเนอร์", "Organic Shopping": "ช้อปปิ้ง", "Paid Other": "โฆษณาอื่นๆ",
};
const AI_RE = /chatgpt|openai|gemini|bard|perplexity|copilot|claude|deepseek|grok|meta\.ai/i;
const aiName = (s: string) =>
  /chatgpt|openai/i.test(s) ? "ChatGPT" : /gemini|bard/i.test(s) ? "Gemini" : /perplexity/i.test(s) ? "Perplexity" : /copilot/i.test(s) ? "Copilot"
    : /claude/i.test(s) ? "Claude" : /deepseek/i.test(s) ? "DeepSeek" : /grok/i.test(s) ? "Grok" : s;
const DEVICE: Record<string, string> = { mobile: "มือถือ", desktop: "คอมพิวเตอร์", tablet: "แท็บเล็ต", smarttv: "ทีวี" };
const CITY: Record<string, string> = { Bangkok: "กรุงเทพฯ", Nonthaburi: "นนทบุรี", "Samut Prakan": "สมุทรปราการ", "Pathum Thani": "ปทุมธานี", "Chiang Mai": "เชียงใหม่", Chonburi: "ชลบุรี", "Chon Buri": "ชลบุรี", "(not set)": "ไม่ทราบ" };

/* ---------- รูปแบบข้อมูลที่หน้าเว็บใช้ ---------- */
export type Totals = { users: number; newUsers: number; sessions: number; engRate: number; avgSec: number; conv: number };
export type Mkt = {
  gaLive: boolean; gscLive: boolean; errors: string[];
  days: DayPt[];                         // n วันล่าสุด (ผู้ใช้จาก GA4 + คลิกจาก GSC)
  today: number; yesterday: number;
  tot: Totals; prev: Totals;
  month: { users: number; days: number; prevUsers: number };
  monthly: { month: string; v: number }[];
  sources: { name: string; users: number; ai?: boolean }[];
  aiSources: { name: string; users: number }[];
  pages: { title: string; path: string; users: number; sec: number }[];
  devices: { name: string; v: number }[]; cities: { name: string; v: number }[];
  conversions: { name: string; v: number }[];
  seo: { clicks: number; imp: number; pos: number; prevClicks: number; prevImp: number; prevPos: number; lastDate: string | null };
  queries: { q: string; clicks: number; imp: number; pos: number }[];
  seoPages: { path: string; clicks: number; imp: number; pos: number }[];
};

/* ---------- ข้อมูลตัวอย่าง (ส่วนที่ยังไม่เชื่อม) ---------- */
function demo(n: number): Omit<Mkt, "gaLive" | "gscLive" | "errors"> {
  const all = demoDays(730), cur = all.slice(-n), prev = all.slice(-2 * n, -n);
  const last = all.at(-1)!.date.slice(0, 7), tm = all.filter((d) => d.date.startsWith(last));
  const tot = (a: DayPt[]): Totals => ({ users: sumBy(a, "users"), newUsers: sumBy(a, "newUsers"), sessions: sumBy(a, "sessions"), engRate: 0.61, avgSec: 134, conv: Math.round(sumBy(a, "users") / 160) });
  return {
    days: cur, today: all.at(-1)!.users, yesterday: all.at(-2)!.users, tot: tot(cur), prev: tot(prev),
    month: { users: sumBy(tm, "users"), days: tm.length, prevUsers: sumBy(all.filter((d) => !d.date.startsWith(last)).slice(-30).slice(0, tm.length), "users") },
    monthly: monthly(all), sources: SOURCES, aiSources: SOURCES.filter((s) => s.ai), pages: PAGES, devices: DEVICES, cities: CITIES, conversions: CONVERSIONS,
    seo: { clicks: sumBy(cur, "clicks"), imp: sumBy(cur, "impressions"), pos: 14.8, prevClicks: sumBy(prev, "clicks"), prevImp: sumBy(prev, "impressions"), prevPos: 15.8, lastDate: null },
    queries: QUERIES, seoPages: PAGES.map((p, k) => ({ path: p.path, clicks: Math.round(p.users * 0.42), imp: p.users * 9, pos: 3 + k * 2.7 })),
  };
}

/* ---------- GA4 ส่วนจริง ---------- */
async function loadGa(n: number) {
  const span = Math.max(n, 8);
  const TOT = [{ name: "totalUsers" }, { name: "newUsers" }, { name: "sessions" }, { name: "engagementRate" }, { name: "userEngagementDuration" }, { name: "activeUsers" }, { name: "keyEvents" }];
  const toTot = (r?: Row): Totals => { const m = r?.m ?? []; return { users: m[0] ?? 0, newUsers: m[1] ?? 0, sessions: m[2] ?? 0, engRate: m[3] ?? 0, avgSec: m[5] ? (m[4] ?? 0) / m[5] : 0, conv: m[6] ?? 0 }; };
  const dom = Number(bkk().slice(8, 10)); // วันที่ของเดือนนี้
  const [daily, cur, prev, mon, pmon, months, ch, src, pg, dev, city, ev] = await Promise.all([
    ga({ dateRanges: R(ago(span - 1)), dimensions: [{ name: "date" }], metrics: [{ name: "totalUsers" }, { name: "newUsers" }, { name: "sessions" }], orderBys: [{ dimension: { dimensionName: "date" } }], limit: 1000 }),
    ga({ dateRanges: R(ago(n - 1)), metrics: TOT }),
    ga({ dateRanges: R(ago(2 * n - 1), ago(n)), metrics: TOT }),
    ga({ dateRanges: R(ago(dom - 1)), metrics: [{ name: "totalUsers" }] }),
    ga({ dateRanges: R(`${bkk(dom).slice(0, 8)}01`, `${bkk(dom).slice(0, 8)}${String(Math.min(dom, Number(bkk(dom).slice(8, 10)))).padStart(2, "0")}`), metrics: [{ name: "totalUsers" }] }),
    ga({ dateRanges: R("400daysAgo"), dimensions: [{ name: "yearMonth" }], metrics: [{ name: "totalUsers" }], orderBys: [{ dimension: { dimensionName: "yearMonth" } }] }),
    ga({ dateRanges: R(ago(n - 1)), dimensions: [{ name: "sessionDefaultChannelGroup" }], metrics: [{ name: "totalUsers" }], orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }], limit: 12 }),
    ga({ dateRanges: R(ago(n - 1)), dimensions: [{ name: "sessionSource" }], metrics: [{ name: "totalUsers" }], orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }], limit: 500 }),
    ga({ dateRanges: R(ago(n - 1)), dimensions: [{ name: "pagePath" }, { name: "pageTitle" }], metrics: [{ name: "totalUsers" }, { name: "userEngagementDuration" }, { name: "activeUsers" }], orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }], limit: 30 }),
    ga({ dateRanges: R(ago(n - 1)), dimensions: [{ name: "deviceCategory" }], metrics: [{ name: "totalUsers" }] }),
    ga({ dateRanges: R(ago(n - 1)), dimensions: [{ name: "city" }], metrics: [{ name: "totalUsers" }], orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }], limit: 6 }),
    ga({ dateRanges: R(ago(n - 1)), dimensions: [{ name: "eventName" }], metrics: [{ name: "keyEvents" }], orderBys: [{ metric: { metricName: "keyEvents" }, desc: true }], limit: 20 }),
  ]);
  // รายวัน: เติมวันที่ไม่มีข้อมูลเป็น 0
  const byDate = new Map(daily.map((r) => [ga2ymd(r.d[0]), r.m]));
  const days: DayPt[] = Array.from({ length: span }, (_, i) => { const date = bkk(span - 1 - i), m = byDate.get(date) ?? [0, 0, 0]; return { date, users: m[0], newUsers: m[1], sessions: m[2], clicks: 0, impressions: 0 }; });
  const aiMap = new Map<string, number>();
  for (const r of src) if (AI_RE.test(r.d[0])) aiMap.set(aiName(r.d[0]), (aiMap.get(aiName(r.d[0])) ?? 0) + r.m[0]);
  const aiSources = [...aiMap.entries()].map(([name, users]) => ({ name, users })).sort((a, b) => b.users - a.users);
  const devTotal = dev.reduce((a, r) => a + r.m[0], 0) || 1;
  return {
    days, today: days.at(-1)!.users, yesterday: days.at(-2)!.users, tot: toTot(cur[0]), prev: toTot(prev[0]),
    month: { users: mon[0]?.m[0] ?? 0, days: dom, prevUsers: pmon[0]?.m[0] ?? 0 },
    monthly: months.slice(-12).map((r) => ({ month: `${r.d[0].slice(0, 4)}-${r.d[0].slice(4, 6)}`, v: r.m[0] })),
    sources: [...ch.map((r) => ({ name: CHANNEL[r.d[0]] ?? r.d[0], users: r.m[0] })), ...aiSources.map((s) => ({ ...s, ai: true }))],
    aiSources,
    pages: pg.map((r) => ({ title: r.d[1] && r.d[1] !== "(not set)" ? r.d[1].replace(/\s*[|\-–]\s*(Thaolai|เท่าไหร่).*$/i, "") : r.d[0], path: r.d[0], users: r.m[0], sec: r.m[2] ? r.m[1] / r.m[2] : 0 })),
    devices: dev.map((r) => ({ name: DEVICE[r.d[0]] ?? r.d[0], v: Math.round((r.m[0] / devTotal) * 100) })).sort((a, b) => b.v - a.v),
    cities: city.map((r) => ({ name: CITY[r.d[0]] ?? r.d[0], v: r.m[0] })),
    conversions: ev.filter((r) => r.m[0] > 0).map((r) => ({ name: r.d[0], v: r.m[0] })),
  };
}

/* ---------- Search Console ส่วนจริง ---------- */
async function loadGsc(n: number) {
  const end = bkk(), start = bkk(n - 1), pEnd = bkk(n), pStart = bkk(2 * n - 1);
  const [daily, cur, prev, qs, pgs] = await Promise.all([
    gsc({ startDate: start, endDate: end, dimensions: ["date"], rowLimit: 1000 }),
    gsc({ startDate: start, endDate: end }),
    gsc({ startDate: pStart, endDate: pEnd }),
    gsc({ startDate: start, endDate: end, dimensions: ["query"], rowLimit: 500 }),
    gsc({ startDate: start, endDate: end, dimensions: ["page"], rowLimit: 50 }),
  ]);
  const path = (u: string) => { try { const x = new URL(u); return decodeURIComponent(x.pathname + x.search); } catch { return u; } };
  return {
    daily: new Map(daily.map((r) => [r.keys[0], r])),
    lastDate: daily.length ? daily.map((r) => r.keys[0]).sort().at(-1)! : null,
    seo: { clicks: cur[0]?.clicks ?? 0, imp: cur[0]?.impressions ?? 0, pos: cur[0]?.position ?? 0, prevClicks: prev[0]?.clicks ?? 0, prevImp: prev[0]?.impressions ?? 0, prevPos: prev[0]?.position ?? 0 },
    queries: qs.map((r) => ({ q: r.keys[0], clicks: r.clicks, imp: r.impressions, pos: r.position })),
    seoPages: pgs.map((r) => ({ path: path(r.keys[0]), clicks: r.clicks, imp: r.impressions, pos: r.position })),
  };
}

/** ข้อมูลการตลาดทั้งหมดของช่วง n วัน (ส่วนไหนดึงไม่ได้ใช้ตัวอย่างแทน) */
export async function loadMkt(n: number): Promise<Mkt> {
  const d = demo(n), errors: string[] = [];
  const [g, s] = await Promise.all([
    gaReady() ? loadGa(n).catch((e) => { errors.push(`GA4: ${e.message}`); return null; }) : null,
    gscReady() ? loadGsc(n).catch((e) => { errors.push(`Search Console: ${e.message}`); return null; }) : null,
  ]);
  const base = g ? { ...d, ...g } : d;
  let days = base.days.slice(-n);
  if (s) days = days.map((x) => { const r = s.daily.get(x.date); return { ...x, clicks: r?.clicks ?? 0, impressions: r?.impressions ?? 0 }; });
  else if (g) days = days.map((x, i) => ({ ...x, clicks: d.days[i]?.clicks ?? 0, impressions: d.days[i]?.impressions ?? 0 }));
  return {
    ...base, days, gaLive: !!g, gscLive: !!s, errors,
    ...(s ? { seo: { ...s.seo, lastDate: s.lastDate }, queries: s.queries, seoPages: s.seoPages } : {}),
  };
}
