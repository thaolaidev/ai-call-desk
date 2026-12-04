/** กราฟแบบ SVG ล้วน (render ฝั่ง server ไม่ต้องใช้ไลบรารี) */
const thShort = (ymd: string) => new Date(`${ymd}T12:00:00+07:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short" });
const thMonth = (ym: string) => new Date(`${ym}-15T12:00:00+07:00`).toLocaleDateString("th-TH", { month: "short" });
const kfmt = (v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : `${Math.round(v)}`);
const niceMax = (m: number) => { const p = 10 ** Math.floor(Math.log10(Math.max(1, m))); return Math.ceil(m / p) * p; };

type Series = { key: string; color: string; fill?: boolean; label: string };
export function LineChart({ data, series, label }: { data: Record<string, any>[]; series: Series[]; label: string }) {
  const W = 640, H = 230, L = 44, R = 12, T = 12, B = 28;
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0))));
  const X = (i: number) => L + (data.length > 1 ? i / (data.length - 1) : 0.5) * (W - L - R);
  const Y = (v: number) => T + (1 - v / max) * (H - T - B);
  const path = (k: string) => data.map((d, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(Number(d[k]) || 0).toFixed(1)}`).join("");
  const step = Math.max(1, Math.round(data.length / 6));
  return (
    <svg className="mchart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <g key={f}><line x1={L} x2={W - R} y1={Y(max * f)} y2={Y(max * f)} style={{ stroke: "var(--line)" }} />
          <text x={L - 6} y={Y(max * f) + 4} textAnchor="end" fontSize="11" style={{ fill: "var(--muted)" }}>{kfmt(max * f)}</text></g>
      ))}
      {series.filter((s) => s.fill).map((s) => <path key={`f-${s.key}`} d={`${path(s.key)}L${X(data.length - 1)} ${Y(0)}L${X(0)} ${Y(0)}Z`} style={{ fill: s.color }} fillOpacity={0.08} />)}
      {series.map((s) => <path key={s.key} d={path(s.key)} fill="none" style={{ stroke: s.color }} strokeWidth={2.2} strokeLinejoin="round" />)}
      {data.map((d, i) => (i % step === 0 || i === data.length - 1) && (
        <text key={i} x={X(i)} y={H - 8} textAnchor="middle" fontSize="11" style={{ fill: "var(--muted)" }}>{thShort(d.date)}</text>
      ))}
    </svg>
  );
}

export function MonthBars({ data, label }: { data: { month: string; v: number }[]; label: string }) {
  const W = 380, H = 230, L = 38, R = 6, T = 12, B = 28;
  const max = niceMax(Math.max(1, ...data.map((d) => d.v)));
  const bw = (W - L - R) / Math.max(1, data.length);
  return (
    <svg className="mchart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {[0, 0.5, 1].map((f) => {
        const y = T + (1 - f) * (H - T - B);
        return <g key={f}><line x1={L} x2={W - R} y1={y} y2={y} style={{ stroke: "var(--line)" }} /><text x={L - 5} y={y + 4} textAnchor="end" fontSize="10.5" style={{ fill: "var(--muted)" }}>{kfmt(max * f)}</text></g>;
      })}
      {data.map((d, i) => {
        const h = (d.v / max) * (H - T - B), x = L + i * bw + bw * 0.18, last = i === data.length - 1;
        return (
          <g key={d.month}>
            <rect x={x} y={H - B - h} width={bw * 0.64} height={h} rx={3} style={{ fill: last ? "#E3B92A" : "var(--accent)" }} fillOpacity={last ? 0.6 : 0.85}><title>{`${d.month}: ${d.v.toLocaleString("th-TH")}${last ? " (ยังไม่ครบเดือน)" : ""}`}</title></rect>
            <text x={x + bw * 0.32} y={H - 9} textAnchor="middle" fontSize="10" style={{ fill: "var(--muted)" }}>{thMonth(d.month)}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function HBars({ rows, unit = "" }: { rows: { name: string; v: number; ai?: boolean }[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.v));
  return (
    <div className="src">
      {rows.map((r) => (
        <div key={r.name} className="src-row">
          <span>{r.name}{r.ai && <span className="tag-ai">AI</span>}</span>
          <span className="bar"><i className={r.ai ? "ai" : ""} style={{ width: `${Math.max(2, (r.v / max) * 100)}%` }} /></span>
          <span className="n">{r.v.toLocaleString("th-TH")}{unit}</span>
        </div>
      ))}
    </div>
  );
}

export function Delta({ v, invert = false }: { v: number; invert?: boolean }) {
  const good = invert ? v <= 0 : v >= 0;
  return <span className={`delta ${good ? "up" : "down"}`}>{v >= 0 ? "▲" : "▼"} {Math.abs(v).toFixed(1)}% เทียบช่วงก่อน</span>;
}
