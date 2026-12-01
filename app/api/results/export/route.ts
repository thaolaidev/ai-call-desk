import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { STATUS } from "@/lib/status";
import { rangeOf } from "@/lib/range";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const csv = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const bkk = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "";

/**
 * ดาวน์โหลดบทสนทนาทุกสาย (CSV เปิดด้วย Excel ได้) ตามตัวกรองของหน้าผลการโทร
 * ?range=today|yesterday|7d|30d|all|custom &from &to &seg=new|old &all=1 (รวมสายที่ไม่ได้คุย)
 */
export async function GET(req: NextRequest) {
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const rg = rangeOf(sp.get("range") ?? "today", sp.get("from") ?? undefined, sp.get("to") ?? undefined);
  const seg = sp.get("seg");
  const withAll = sp.get("all") === "1";

  const rows: any[] = [];
  for (let off = 0; off < 100_000; off += 1000) {
    let q = sb.from("calls")
      .select("id, started_at, duration_sec, attempt, outcome, segment, summary, ended_reason, transcript, analysis, leads!calls_lead_id_fkey(condo, phone, code, external_id)")
      .eq("state", "ended").order("started_at", { ascending: false }).order("id").range(off, off + 999);
    if (!withAll) q = q.like("ended_reason", "answered%");
    if (seg === "new" || seg === "old") q = q.eq("segment", seg);
    if (rg.from) q = q.gte("started_at", rg.from);
    if (rg.to) q = q.lt("started_at", rg.to);
    const { data, error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }

  const head = ["วันที่เวลา", "ห้องโทร", "รหัสทรัพย์ / เลขข้อความ", "คอนโด", "เบอร์", "ครั้งที่", "ผล", "ยาว (วินาที)", "สรุปโดย AI", "คำถาม–คำตอบระหว่างสาย", "บทสนทนาทั้งสาย (AI ถอดหลังวาง)", "คำถามนอกบทที่ AI ตอบ", "ควรฟังซ้ำ"];
  const lines = rows.map((c) => {
    const l = Array.isArray(c.leads) ? c.leads[0] : c.leads;
    const a = (c.analysis ?? {}) as Record<string, any>;
    const ref = l?.code ? String(l.code) : /^msg-(\d+)/.exec(String(l?.external_id ?? ""))?.[1] ? `#${/^msg-(\d+)/.exec(String(l.external_id))![1]}` : "";
    const turns = (Array.isArray(c.transcript) ? c.transcript : [])
      .map((t: any) => `${t.role === "owner" ? "เจ้าของ" : t.role === "system" ? "บอท" : t.role}: ${t.text ?? ""}`).join("\n");
    return [
      bkk(c.started_at), (c.segment ?? "") === "old" ? "Check สถานะห้อง" : "Check ทรัพย์ใหม่", ref, l?.condo ?? "", l?.phone ?? "",
      c.attempt ?? "", STATUS[c.outcome]?.label ?? c.outcome ?? "", c.duration_sec ?? "", c.summary ?? "",
      turns, a.transcript_full ?? "", a.owner_questions ?? "", a.needs_review ?? "",
    ].map(csv).join(",");
  });
  const body = "﻿" + [head.map(csv).join(","), ...lines].join("\r\n"); // BOM ให้ Excel อ่านภาษาไทยถูก
  const name = `call-scripts-${new Date().toISOString().slice(0, 10)}.csv`;
  return new NextResponse(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` } });
}
