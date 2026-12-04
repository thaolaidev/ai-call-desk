/** ค่า AI (Gemini): นับจาก token ที่บันทึกไว้ต่อสาย × ราคาต่อ 1 ล้าน token (USD) × อัตราแลกเปลี่ยน */
export type Tier = "lite" | "flash" | "live";
export type Rates = { usd_thb: number } & Record<Tier, { text_in: number; audio_in: number; out: number; audio_out: number }>;
export type Usage = Record<string, { text_in?: number; audio_in?: number; out?: number; audio_out?: number; calls?: number }>;

// ราคาตั้งต้นโดยประมาณ (USD ต่อ 1 ล้าน token) — แก้ได้ในหน้าค่าใช้จ่าย ให้ตรงกับหน้าราคาของ Google / บิลจริง
export const DEFAULT_RATES: Rates = {
  usd_thb: 33,
  lite: { text_in: 0.1, audio_in: 0.3, out: 0.4, audio_out: 0 },
  flash: { text_in: 0.3, audio_in: 1, out: 2.5, audio_out: 0 },
  live: { text_in: 0.75, audio_in: 3, out: 4.5, audio_out: 12 },
};
export const TIER_LABEL: Record<Tier, string> = { lite: "Gemini Flash-Lite (ถอดเสียง/งานย่อย)", flash: "Gemini Flash (ฟังคำตอบ/คิดคำตอบ/สรุปทั้งสาย)", live: "Gemini Live (คุยสดเรียลไทม์)" };

export function tierOf(model: string): Tier {
  const m = model.toLowerCase();
  return m.includes("live") ? "live" : m.includes("lite") ? "lite" : "flash";
}
export function ratesFrom(v: any): Rates {
  const r: any = structuredClone(DEFAULT_RATES);
  if (v && typeof v === "object") {
    if (Number(v.usd_thb) > 0) r.usd_thb = Number(v.usd_thb);
    for (const t of ["lite", "flash", "live"] as Tier[]) for (const k of ["text_in", "audio_in", "out", "audio_out"]) {
      const n = Number(v?.[t]?.[k]);
      if (Number.isFinite(n) && n >= 0) r[t][k] = n;
    }
  }
  return r as Rates;
}
/** ค่า AI ของ 1 สาย แยกตามประเภท (บาท) */
export function costOf(u: Usage | null | undefined, rates: Rates): { total: number; byTier: Record<Tier, number>; tokens: number } {
  const byTier: Record<Tier, number> = { lite: 0, flash: 0, live: 0 };
  let tokens = 0;
  for (const [model, x] of Object.entries(u ?? {})) {
    const t = tierOf(model), r = rates[t];
    const usd = ((x.text_in ?? 0) * r.text_in + (x.audio_in ?? 0) * r.audio_in + (x.out ?? 0) * r.out + (x.audio_out ?? 0) * (r.audio_out || r.out)) / 1e6;
    byTier[t] += usd * rates.usd_thb;
    tokens += (x.text_in ?? 0) + (x.audio_in ?? 0) + (x.out ?? 0) + (x.audio_out ?? 0);
  }
  return { total: byTier.lite + byTier.flash + byTier.live, byTier, tokens };
}
/** รวม usage 2 ชุด (ระหว่างสายจาก VPS + สรุปทั้งสายจากเว็บ) */
export function mergeUsage(a: Usage | null | undefined, b: Usage | null | undefined): Usage | null {
  const out: Usage = structuredClone(a ?? {});
  for (const [m, x] of Object.entries(b ?? {})) {
    const y = (out[m] ??= { text_in: 0, audio_in: 0, out: 0, audio_out: 0, calls: 0 });
    for (const k of ["text_in", "audio_in", "out", "audio_out", "calls"] as const) y[k] = (y[k] ?? 0) + (x[k] ?? 0);
  }
  return Object.keys(out).length ? out : null;
}
/** usageMetadata ของ Gemini (REST) → Usage ของรุ่นนั้น */
export function usageFromMeta(model: string, um: any): Usage | null {
  if (!um) return null;
  const sum = (arr: any[], mod: string) => (arr ?? []).filter((d) => d.modality === mod).reduce((a, d) => a + (Number(d.tokenCount) || 0), 0);
  const audioIn = sum(um.promptTokensDetails, "AUDIO");
  const outAll = (Number(um.candidatesTokenCount) || 0) + (Number(um.thoughtsTokenCount) || 0);
  return { [model]: { text_in: Math.max(0, (Number(um.promptTokenCount) || 0) - audioIn), audio_in: audioIn, out: outAll, audio_out: 0, calls: 1 } };
}
