"use client";
import { useEffect, useState } from "react";

/** popup เมื่อ AI (Gemini) ใช้งานไม่ได้ เช่น เครดิตหมด · เช็กทุก 1 นาที · "รับทราบ" = ซ่อนจนกว่าจะเกิดใหม่ */
export function AiAlert() {
  const [a, setA] = useState<{ alert: string | null; at: string | null }>({ alert: null, at: null });
  const [hidden, setHidden] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    const load = () => fetch("/api/ai-alert", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (!stop && j) setA(j); }).catch(() => {});
    try { setHidden(localStorage.getItem("ai-alert-seen")); } catch {}
    load();
    const t = setInterval(load, 60_000);
    return () => { stop = true; clearInterval(t); };
  }, []);
  if (!a.alert || (a.at && hidden === a.at)) return null;
  const credit = /402|credit|billing|prepayment/i.test(a.alert);
  const seen = () => { try { if (a.at) localStorage.setItem("ai-alert-seen", a.at); } catch {} setHidden(a.at); };
  const when = a.at ? new Date(a.at).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" }) : "";
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="ai-alert-t" style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(20,14,6,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div className="card" style={{ maxWidth: 440, width: "100%", padding: 22, boxShadow: "0 12px 40px rgba(0,0,0,.25)" }}>
        <h2 id="ai-alert-t" style={{ margin: "0 0 8px", fontSize: 20 }}>⚠️ {credit ? "เครดิต AI (Gemini) หมด" : "AI ใช้งานไม่ได้"}</h2>
        <p style={{ margin: "0 0 10px", lineHeight: 1.7 }}>
          ระบบโทรฟังคำตอบเจ้าของไม่ได้ ห้องโทรถูกพักไว้ (รอคิว) อัตโนมัติ{credit ? " · เติมเครดิตใน AI Studio แล้วตั้งห้องกลับเป็น “โทรทันที”" : ""}
        </p>
        <p className="small muted" style={{ margin: "0 0 14px", wordBreak: "break-word" }}>{when} · {a.alert.slice(0, 180)}</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {credit && <a className="btn primary" href="https://aistudio.google.com/" target="_blank" rel="noreferrer">ไปเติมเครดิต</a>}
          <a className="btn" href="/calling">ไปหน้าห้องโทร</a>
          <button className="btn" type="button" onClick={seen}>รับทราบ</button>
        </div>
      </div>
    </div>
  );
}
