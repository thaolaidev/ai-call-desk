"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const P: Record<string, React.ReactNode> = {
  dash: <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>,
  leads: <><path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20" /><circle cx="10" cy="8" r="3.5" /><path d="M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35" /><path d="M15.5 4.6a3.5 3.5 0 0 1 0 6.8" /></>,
  calling: <><path d="M21 16.5v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 1.1 3.7 2 2 0 0 1 3.1 1.5h3a2 2 0 0 1 2 1.7c.13.96.36 1.9.7 2.8a2 2 0 0 1-.45 2.1L7.1 9.4a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.45c.9.34 1.84.57 2.8.7a2 2 0 0 1 1.7 2z" /><path d="M15 2.5a6.5 6.5 0 0 1 6.5 6.5" /><path d="M15 6a3 3 0 0 1 3 3" /></>,
  phone: <path d="M21 16.5v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 1.1 3.7 2 2 0 0 1 3.1 1.5h3a2 2 0 0 1 2 1.7c.13.96.36 1.9.7 2.8a2 2 0 0 1-.45 2.1L7.1 9.4a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.45c.9.34 1.84.57 2.8.7a2 2 0 0 1 1.7 2z" />,
  script: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /><path d="M9 17v-3" /><path d="M12 17v-6" /><path d="M15 17v-2" /></>,
  condos: <><path d="M4 21V8l8-5 8 5v13" /><path d="M9 21v-6h6v6" /><path d="M9 10h.01M15 10h.01" /></>,
  prices: <><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" /><circle cx="7.5" cy="7.5" r="1.5" /></>,
  results: <><path d="M9 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2" /><rect x="9" y="2.5" width="6" height="3.5" rx="1" /><path d="m9 14 2 2 4-4" /></>,
  costs: <><rect x="2.5" y="6" width="19" height="13" rx="2" /><circle cx="12" cy="12.5" r="2.5" /><path d="M6 9.5h.01M18 15.5h.01" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></>,
  chart: <><path d="M3 3v18h18" /><path d="m7 15 4-4 3 3 6-6" /></>,
  eye: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  spark: <><path d="M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4z" /><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" /></>,
  ads: <><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></>,
  doc: <><path d="M4 4h12l4 4v12H4z" /><path d="M8 10h8M8 14h8M8 18h5" /></>,
  pen: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z" /></>,
  key: <><path d="M4 7h16M4 12h10M4 17h7" /><circle cx="18" cy="16" r="3" /></>,
  cal: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  link: <><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" /><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" /></>,
};

type Item = { href: string; label: string; icon: string; exact?: boolean; soon?: boolean };
const GROUPS: { id: string; label: string; icon: string; badge?: string; items: Item[] }[] = [
  {
    id: "call", label: "ห้องโทร", icon: "phone", items: [
      { href: "/", label: "แดชบอร์ด", icon: "dash", exact: true },
      { href: "/leads", label: "กองลีด", icon: "leads" },
      { href: "/calling", label: "คิวโทร", icon: "calling" },
      { href: "/script", label: "บทโทร", icon: "script" },
      { href: "/condos", label: "คลังชื่อคอนโด", icon: "condos" },
      { href: "/prices", label: "คลังราคา", icon: "prices" },
      { href: "/results", label: "ผลการโทร", icon: "results" },
      { href: "/costs", label: "ค่าใช้จ่าย", icon: "costs" },
      { href: "/settings", label: "ตั้งค่า", icon: "settings" },
    ],
  },
  {
    id: "mkt", label: "การตลาด", icon: "chart", badge: "ใหม่", items: [
      { href: "/marketing", label: "ภาพรวม", icon: "dash", exact: true },
      { href: "/marketing/traffic", label: "ผู้เข้าชมเว็บ", icon: "eye" },
      { href: "/marketing/seo", label: "SEO", icon: "search" },
      { href: "/marketing/aeo", label: "AEO", icon: "spark" },
      { href: "/marketing/ads", label: "โฆษณา", icon: "ads" },
      { href: "/marketing/posts", label: "บทความ", icon: "doc", exact: true },
      { href: "/marketing/posts/new", label: "เขียนบทความ", icon: "pen" },
      { href: "/marketing/keywords", label: "คีย์เวิร์ด", icon: "key" },
      { href: "/marketing/calendar", label: "ปฏิทินคอนเทนต์", icon: "cal" },
      { href: "/marketing/connect", label: "เชื่อมต่อข้อมูล", icon: "link" },
    ],
  },
];

const Ic = ({ k, cls = "nav-ic" }: { k: string; cls?: string }) => (
  <svg className={cls} viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[k]}</svg>
);

/** เมนู 2 ชั้น: หมวด (ห้องโทร / การตลาด) → เมนูย่อย · หมวดที่มีหน้าปัจจุบันกางอยู่เสมอ */
export function Nav() {
  const path = usePathname();
  const isOn = (i: Item) => (i.exact ? path === i.href : path === i.href || path.startsWith(i.href + "/"));
  const current = GROUPS.find((g) => g.items.some(isOn))?.id ?? "call";
  const [open, setOpen] = useState<Record<string, boolean>>({ [current]: true });
  useEffect(() => { setOpen((o) => ({ ...o, [current]: true })); }, [current]);
  return (
    <nav className="nav" aria-label="เมนูหลัก">
      {GROUPS.map((g) => {
        const exp = !!open[g.id];
        return (
          <div key={g.id} className="nav-group" data-open={exp}>
            <button type="button" className="nav-gh" aria-expanded={exp} onClick={() => setOpen((o) => ({ ...o, [g.id]: !exp }))}>
              <span className="nav-gic"><Ic k={g.icon} cls="" /></span>
              {g.label}
              {g.badge && <span className="nav-badge">{g.badge}</span>}
              <svg className="nav-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            {exp && (
              <div className="nav-sub">
                {g.items.map((i) => {
                  const on = isOn(i);
                  return (
                    <Link key={i.href} href={i.href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>
                      <Ic k={i.icon} />
                      {i.label}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
