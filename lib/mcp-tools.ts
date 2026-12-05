/**
 * เครื่องมือ (tools) ของ MCP server ระบบห้องโทร AI · อ่านอย่างเดียว ไม่แก้ข้อมูล
 * ใช้ service-role (ข้าม RLS) เพราะเรียกจากบอทภายนอก — ป้องกันด้วย MCP_TOKEN ที่ /api/mcp
 * เบอร์โทรเจ้าของถูกปิดบางส่วน (ส่งข้อมูลออกไปให้ AI ภายนอก)
 */
import { createAdminClient } from "@/lib/supabase/admin";
import { STATUS } from "@/lib/status";
import { costOf, ratesFrom } from "@/lib/aicost";
import { loadMkt } from "@/lib/mkt-live";
import { alertKind } from "@/lib/ai-alert";

type Args = Record<string, any>;
type Tool = { name: string; description: string; inputSchema: Record<string, unknown>; run: (a: Args) => Promise<unknown> };

const TZ = "Asia/Bangkok";
const label = (s?: string | null) => (s ? STATUS[s]?.label ?? s : null);
const maskPhone = (p?: string | null) => { const d = String(p ?? "").replace(/\D/g, ""); return d.length >= 7 ? `${d.slice(0, 3)}-xxx-${d.slice(-4)}` : d ? "xxx" : null; };
const segName = (s?: string | null) => (s === "old" ? "Check สถานะห้อง (ทรัพย์เดิม)" : s === "new" ? "Check ทรัพย์ใหม่" : s ?? null);
const thTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("th-TH", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" }) : null);
const clamp = (v: unknown, def: number, min: number, max: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
/** เวลาเริ่มวัน (เวลาไทย) ย้อนหลัง k วัน เป็น ISO */
function dayStart(k = 0) {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() - k * 86_400_000));
  return new Date(`${ymd}T00:00:00+07:00`).toISOString();
}
const like = (s: string) => `%${s.replace(/[%_,()]/g, " ").trim()}%`;

function leadOut(l: any) {
  return {
    id: l.id, code: l.code ?? null, condo: l.condo, unit: l.unit ?? null, rent: l.rent ?? null, owner: l.owner_name ?? null, phone: maskPhone(l.phone),
    room: segName(l.segment), status: l.status, status_th: label(l.status), attempts: l.attempts ?? 0,
    next_call_at: thTime(l.next_call_at), last_summary: l.last_summary ?? null, pet_friendly: l.pet_friendly ?? null, updated_at: thTime(l.updated_at),
  };
}
function callOut(c: any, withDetail = false) {
  const a = c.analysis ?? {};
  return {
    id: c.id, started_at: thTime(c.started_at), duration_sec: c.duration_sec ?? null, attempt: c.attempt ?? null, room: segName(c.segment),
    condo: c.leads?.condo ?? null, unit: c.leads?.unit ?? null, code: c.leads?.code ?? null, lead_id: c.lead_id,
    outcome: c.outcome ?? null, outcome_th: label(c.outcome), summary: c.summary ?? null,
    needs_review: a.needs_review ?? null,
    ...(withDetail ? {
      details: {
        room_available: a.room_available ?? null, ready_now: a.ready_now ?? null, available_from: a.available_from ?? null,
        price_confirmed: a.price_confirmed ?? null, owner_price: a.owner_price ?? null, accepts_foreigners: a.accepts_foreigners ?? null,
        foreign_exclude: a.foreign_exclude ?? null, pet_friendly: a.pet_friendly ?? null, owner_agreed_profile: a.owner_agreed_profile ?? null,
        owner_questions: a.owner_questions ?? null, answers: a.answer_text ?? null,
      },
      transcript: Array.isArray(c.transcript) ? c.transcript.slice(0, 80).map((t: any) => ({ who: t.role ?? t.who, text: t.text })) : [],
    } : {}),
  };
}

export const TOOLS: Tool[] = [
  {
    name: "get_overview",
    description: "ภาพรวมระบบโทรวันนี้: จำนวนสายตามผล (ว่าง/ไม่ว่าง/ไม่รับสาย ฯลฯ), คิวรอโทร, สถานะห้องโทร (เปิด/พัก), ค่า AI วันนี้ (บาท)",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run() {
      const db = createAdminClient();
      const since = dayStart(0);
      const [calls, queue, rooms, set] = await Promise.all([
        db.from("calls").select("outcome, ai_usage, segment").gte("started_at", since).limit(5000),
        db.from("leads").select("segment, status", { count: "exact" }).in("status", ["queued", "callback", "noanswer", "unclear"]).limit(5000),
        db.from("call_rooms").select("*"),
        db.from("settings").select("ai_rates, ai_alert").eq("id", 1).single(),
      ]);
      const rates = ratesFrom(set.data?.ai_rates);
      const by: Record<string, number> = {};
      let cost = 0;
      for (const c of (calls.data ?? []) as any[]) { const k = label(c.outcome) ?? "กำลังโทร/ยังไม่จบ"; by[k] = (by[k] ?? 0) + 1; cost += costOf(c.ai_usage, rates).total; }
      return {
        date: new Date().toLocaleDateString("th-TH", { timeZone: TZ, dateStyle: "full" }),
        calls_today: (calls.data ?? []).length, by_outcome: by, ai_cost_today_thb: Math.round(cost * 100) / 100,
        waiting_in_queue: queue.count ?? (queue.data ?? []).length,
        rooms: ((rooms.data ?? []) as any[]).map((r) => ({ room: segName(r.segment), mode: r.chat_mode ?? (r.running ? "running" : "stopped"), daily_cap: r.daily_cap })),
        ai_alert: set.data?.ai_alert ?? null,
      };
    },
  },
  {
    name: "ai_status",
    description: "เช็กว่า AI (Gemini) ของระบบโทรใช้งานได้ไหม เช่น เครดิตหมด / API key ใช้ไม่ได้ · ห้องโทรถูกพักอยู่หรือเปล่า · ควรเรียกเมื่อผู้ใช้ถามเรื่องเครดิตหรือระบบโทรไม่ทำงาน",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run() {
      const db = createAdminClient();
      const [set, rooms, last] = await Promise.all([
        db.from("settings").select("ai_alert, ai_alert_at").eq("id", 1).single(),
        db.from("call_rooms").select("*"),
        db.from("calls").select("started_at, ended_reason").order("started_at", { ascending: false }).limit(20),
      ]);
      const alert = (set.data as any)?.ai_alert ?? null;
      const sttErrors = ((last.data ?? []) as any[]).filter((c) => /stt error/.test(c.ended_reason ?? "")).length;
      return {
        ok: !alert, problem: alert ? alertKind(alert) : null, detail: alert, since: thTime((set.data as any)?.ai_alert_at),
        recent_calls_ai_failed: `${sttErrors} จาก ${(last.data ?? []).length} สายล่าสุด`,
        rooms: ((rooms.data ?? []) as any[]).map((r) => ({ room: segName(r.segment), mode: r.chat_mode ?? null })),
        how_to_fix: alert ? (alertKind(alert).includes("เครดิต") ? "เติมเครดิตที่ Google AI Studio (Billing) แล้วตั้งห้องโทรกลับเป็น โทรทันที" : "เช็ก GEMINI_API_KEY บน VPS / หน้า Billing ของ Google AI Studio") : null,
      };
    },
  },
  {
    name: "call_stats",
    description: "สถิติผลการโทรรายวันย้อนหลัง N วัน (สูงสุด 90): จำนวนสาย, รับสาย, ว่าง, ไม่ว่าง, ไม่รับสาย, ค่า AI ต่อวัน (บาท)",
    inputSchema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 90, description: "จำนวนวันย้อนหลัง (ค่าเริ่มต้น 7)" } }, additionalProperties: false },
    async run(a) {
      const days = clamp(a.days, 7, 1, 90);
      const db = createAdminClient();
      const [{ data }, set] = await Promise.all([
        db.from("calls").select("started_at, outcome, ai_usage, duration_sec").gte("started_at", dayStart(days - 1)).order("started_at").limit(20000),
        db.from("settings").select("ai_rates").eq("id", 1).single(),
      ]);
      const rates = ratesFrom(set.data?.ai_rates);
      const m = new Map<string, any>();
      for (const c of (data ?? []) as any[]) {
        const d = new Date(c.started_at).toLocaleDateString("en-CA", { timeZone: TZ });
        const x = m.get(d) ?? { date: d, calls: 0, answered: 0, available: 0, not_available: 0, no_answer: 0, unclear: 0, ai_cost_thb: 0 };
        x.calls++;
        if (c.outcome && c.outcome !== "noanswer" && c.outcome !== "invalid") x.answered++;
        if (String(c.outcome ?? "").startsWith("avail")) x.available++;
        if (c.outcome === "not_avail") x.not_available++;
        if (c.outcome === "noanswer") x.no_answer++;
        if (c.outcome === "unclear") x.unclear++;
        x.ai_cost_thb = Math.round((x.ai_cost_thb + costOf(c.ai_usage, rates).total) * 100) / 100;
        m.set(d, x);
      }
      return { days, rows: [...m.values()] };
    },
  },
  {
    name: "search_leads",
    description: "ค้นหาห้อง/ทรัพย์ในระบบโทร ตามชื่อคอนโด รหัสทรัพย์ หรือสถานะ · คืนสถานะล่าสุด จำนวนครั้งที่โทร สรุปล่าสุด (เบอร์โทรถูกปิดบางส่วน)",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        query: { type: "string", description: "ชื่อคอนโด / รหัสทรัพย์ / ชื่อเจ้าของ (ไม่ใส่ = ทั้งหมด)" },
        status: { type: "string", enum: Object.keys(STATUS), description: "กรองตามสถานะ เช่น avail_ok, not_avail, noanswer, queued" },
        room: { type: "string", enum: ["new", "old"], description: "new = Check ทรัพย์ใหม่, old = Check สถานะห้อง" },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
    },
    async run(a) {
      const db = createAdminClient();
      let q = db.from("leads").select("*").order("updated_at", { ascending: false }).limit(clamp(a.limit, 20, 1, 50));
      if (a.query) { const s = like(String(a.query)); q = q.or(`condo.ilike.${s},code.ilike.${s},owner_name.ilike.${s},unit.ilike.${s}`); }
      if (a.status) q = q.eq("status", String(a.status));
      if (a.room) q = q.eq("segment", String(a.room));
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return { count: (data ?? []).length, leads: (data ?? []).map(leadOut) };
    },
  },
  {
    name: "get_lead",
    description: "รายละเอียดห้อง 1 ห้อง พร้อมประวัติการโทรทั้งหมด (ผลแต่ละสาย + สรุป)",
    inputSchema: { type: "object", required: ["lead_id"], additionalProperties: false, properties: { lead_id: { type: "string", description: "id จาก search_leads" } } },
    async run(a) {
      const db = createAdminClient();
      const { data: l, error } = await db.from("leads").select("*").eq("id", String(a.lead_id)).maybeSingle();
      if (error) throw new Error(error.message);
      if (!l) return { error: "ไม่พบห้องนี้" };
      const { data: calls } = await db.from("calls").select("*, leads!calls_lead_id_fkey(condo,unit,code)").eq("lead_id", l.id).order("started_at", { ascending: false }).limit(30);
      return { lead: leadOut(l), calls: (calls ?? []).map((c: any) => callOut(c)) };
    },
  },
  {
    name: "list_calls",
    description: "รายการสายล่าสุด กรองตามผล/ห้องโทร/ช่วงวัน · ใช้ตอบคำถามเช่น 'วันนี้มีห้องว่างอะไรบ้าง' หรือ 'สายไหนควรฟังซ้ำ'",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        days: { type: "integer", minimum: 1, maximum: 60, description: "ย้อนหลังกี่วัน (1 = วันนี้, ค่าเริ่มต้น 1)" },
        outcome: { type: "string", enum: ["avail", "avail_ok", "avail_profile", "avail_no", "not_avail", "callback", "dnc", "wrong_number", "noanswer", "unclear", "invalid", "any_avail"], description: "any_avail = ว่างทุกแบบ" },
        room: { type: "string", enum: ["new", "old"] },
        needs_review: { type: "boolean", description: "true = เฉพาะสายที่ AI ติดธงควรฟังซ้ำ" },
        limit: { type: "integer", minimum: 1, maximum: 100 },
      },
    },
    async run(a) {
      const db = createAdminClient();
      let q = db.from("calls").select("*, leads!calls_lead_id_fkey(condo,unit,code)").eq("state", "ended").gte("started_at", dayStart(clamp(a.days, 1, 1, 60) - 1))
        .order("started_at", { ascending: false }).limit(clamp(a.limit, 30, 1, 100));
      if (a.outcome === "any_avail") q = q.like("outcome", "avail%");
      else if (a.outcome) q = q.eq("outcome", String(a.outcome));
      if (a.room) q = q.eq("segment", String(a.room));
      if (a.needs_review) q = q.not("analysis->>needs_review", "is", null);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return { count: (data ?? []).length, calls: (data ?? []).map((c: any) => callOut(c)) };
    },
  },
  {
    name: "get_call",
    description: "รายละเอียดสาย 1 สาย: ผล, สรุป, คำตอบรายข้อ (ว่าง/ราคา/ต่างชาติ/สัตว์เลี้ยง), คำถามของเจ้าของ, บทสนทนา",
    inputSchema: { type: "object", required: ["call_id"], additionalProperties: false, properties: { call_id: { type: "string" } } },
    async run(a) {
      const db = createAdminClient();
      const { data, error } = await db.from("calls").select("*, leads!calls_lead_id_fkey(condo,unit,code)").eq("id", String(a.call_id)).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? callOut(data, true) : { error: "ไม่พบสายนี้" };
    },
  },
  {
    name: "owner_questions",
    description: "คำถามที่เจ้าของห้องถามระหว่างสาย (นอกบท) ย้อนหลัง N วัน นับความถี่ · ใช้หาไอเดียคอนเทนต์/ปรับบทพูด",
    inputSchema: { type: "object", additionalProperties: false, properties: { days: { type: "integer", minimum: 1, maximum: 90 } } },
    async run(a) {
      const db = createAdminClient();
      const { data } = await db.from("calls").select("q:analysis->>owner_questions").gte("started_at", dayStart(clamp(a.days, 30, 1, 90) - 1)).not("analysis->>owner_questions", "is", null).limit(5000);
      const m = new Map<string, number>();
      for (const r of (data ?? []) as any[]) for (const q of String(r.q ?? "").split(/\s*·\s*/)) { const t = q.replace(/["“”]/g, "").trim(); if (t.length >= 4) m.set(t, (m.get(t) ?? 0) + 1); }
      return { questions: [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 50).map(([question, times]) => ({ question, times })) };
    },
  },
  {
    name: "ai_costs",
    description: "ค่า AI (Gemini) รวมเป็นบาท ย้อนหลัง N วัน แยกตามประเภทงาน และค่าเฉลี่ยต่อสาย",
    inputSchema: { type: "object", additionalProperties: false, properties: { days: { type: "integer", minimum: 1, maximum: 90 } } },
    async run(a) {
      const days = clamp(a.days, 30, 1, 90);
      const db = createAdminClient();
      const [{ data }, set] = await Promise.all([
        db.from("calls").select("ai_usage").gte("started_at", dayStart(days - 1)).not("ai_usage", "is", null).limit(20000),
        db.from("settings").select("ai_rates").eq("id", 1).single(),
      ]);
      const rates = ratesFrom(set.data?.ai_rates);
      let total = 0; const byTier: Record<string, number> = {};
      for (const c of (data ?? []) as any[]) { const x = costOf(c.ai_usage, rates); total += x.total; for (const [k, v] of Object.entries(x.byTier)) byTier[k] = (byTier[k] ?? 0) + v; }
      const n = (data ?? []).length;
      const r2 = (v: number) => Math.round(v * 100) / 100;
      return { days, calls_with_ai: n, total_thb: r2(total), per_call_thb: n ? r2(total / n) : 0, by_type_thb: Object.fromEntries(Object.entries(byTier).map(([k, v]) => [k, r2(v)])) };
    },
  },
  {
    name: "marketing_overview",
    description: "ข้อมูลการตลาดของ thaolai.com ย้อนหลัง 7/30/90/365 วัน จาก GA4 + Search Console: ผู้ใช้, ผู้ใช้ใหม่, session, แหล่งที่มา, หน้ายอดนิยม, คลิก/อันดับใน Google, คีย์เวิร์ดยอดนิยม",
    inputSchema: { type: "object", additionalProperties: false, properties: { days: { type: "integer", enum: [7, 30, 90, 365] } } },
    async run(a) {
      const n = [7, 30, 90, 365].includes(Number(a.days)) ? Number(a.days) : 30;
      const m = await loadMkt(n);
      return {
        days: n, live_data: { ga4: m.gaLive, search_console: m.gscLive }, errors: m.errors,
        note: m.gaLive && m.gscLive ? null : "บางส่วนเป็นข้อมูลตัวอย่าง (ยังไม่เชื่อมหรือดึงไม่ได้)",
        users: m.tot.users, users_prev_period: m.prev.users, new_users: m.tot.newUsers, sessions: m.tot.sessions,
        avg_engagement_sec: Math.round(m.tot.avgSec), key_events: m.tot.conv, today_users: m.today, this_month_users: m.month.users,
        sources: m.sources.slice(0, 12), ai_sources: m.aiSources, top_pages: m.pages.slice(0, 15).map((p) => ({ ...p, sec: Math.round(p.sec) })),
        seo: { clicks: m.seo.clicks, impressions: m.seo.imp, ctr_pct: m.seo.imp ? Math.round((m.seo.clicks / m.seo.imp) * 1000) / 10 : 0, avg_position: Math.round(m.seo.pos * 10) / 10, data_until: m.seo.lastDate },
        top_queries: [...m.queries].sort((x, y) => y.clicks - x.clicks).slice(0, 25).map((q) => ({ ...q, pos: Math.round(q.pos * 10) / 10 })),
        near_page_one: m.queries.filter((q) => q.pos >= 4.5 && q.pos <= 20).sort((x, y) => y.imp - x.imp).slice(0, 15).map((q) => ({ ...q, pos: Math.round(q.pos * 10) / 10 })),
      };
    },
  },
  {
    name: "list_posts",
    description: "บทความการตลาดในระบบ (ร่าง/รอตรวจ/ตั้งเวลา/เผยแพร่แล้ว) พร้อม URL บน thaolai.com และคะแนน SEO",
    inputSchema: { type: "object", additionalProperties: false, properties: { status: { type: "string", enum: ["draft", "review", "scheduled", "published"] }, limit: { type: "integer", minimum: 1, maximum: 100 } } },
    async run(a) {
      const db = createAdminClient();
      let q = db.from("mkt_posts").select("id,title,slug,keyword,status,publish_at,score,remote_url,sync_error,updated_at").neq("status", "deleted").order("updated_at", { ascending: false }).limit(clamp(a.limit, 30, 1, 100));
      if (a.status) q = q.eq("status", String(a.status));
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return { count: (data ?? []).length, posts: ((data ?? []) as any[]).map((p) => ({ ...p, publish_at: thTime(p.publish_at), updated_at: thTime(p.updated_at) })) };
    },
  },
];
