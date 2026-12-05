"use client";
import { useState, useTransition } from "react";
import { importFromThaolai } from "@/app/(app)/marketing/posts/actions";

/** ปุ่มดึงบทความที่อยู่บน thaolai.com เข้ามา */
export function ImportPosts({ disabled }: { disabled?: boolean }) {
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState("");
  return (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
      <button type="button" className="btn sm" disabled={busy || disabled} title={disabled ? "ยังไม่ได้เชื่อม API บทความ" : ""}
        onClick={() => start(async () => { const r = await importFromThaolai(); setMsg(r.message ?? ""); if (r.ok) location.reload(); })}>
        {busy ? "กำลังดึง…" : "↻ ดึงจาก thaolai.com"}</button>
      {msg && <span className="mhint">{msg}</span>}
    </span>
  );
}
