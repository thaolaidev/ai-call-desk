import { Top } from "@/components/Top";
import { loadMkt } from "@/lib/mkt-live";
import { contentReady, listArticles } from "@/lib/content-api";

export const dynamic = "force-dynamic";

/** สถานะการเชื่อมต่อข้อมูลการตลาด · ค่าลับทั้งหมดใส่ใน Vercel → Settings → Environment Variables เท่านั้น */
export default async function Connect() {
  const [m, ca] = await Promise.all([loadMkt(7), contentReady() ? listArticles(1, 1) : Promise.resolve(null)]);
  const env = (k: string) => !!process.env[k];
  const items = [
    { name: "Google Analytics 4", logo: "GA", color: "#F9AB00", ok: m.gaLive, err: m.errors.find((e) => e.startsWith("GA4")), set: env("GA4_PROPERTY_ID") && env("GOOGLE_SA_EMAIL") && env("GOOGLE_SA_KEY"), use: "คนเข้าเว็บ แหล่งที่มา หน้ายอดนิยม conversion",
      vars: ["GA4_PROPERTY_ID", "GOOGLE_SA_EMAIL", "GOOGLE_SA_KEY"],
      steps: ["Google Cloud → สร้าง Service Account → สร้างคีย์แบบ JSON", "GA4 → ผู้ดูแลระบบ → การจัดการสิทธิ์เข้าถึงพร็อพเพอร์ตี้ → เพิ่มอีเมล Service Account สิทธิ์ ผู้มีสิทธิ์อ่าน", "คัดลอก Property ID (ตัวเลข) จาก GA4 → รายละเอียดพร็อพเพอร์ตี้"] },
    { name: "Google Search Console", logo: "SC", color: "#4285F4", ok: m.gscLive, err: m.errors.find((e) => e.startsWith("Search")), set: env("GSC_SITE") && env("GOOGLE_SA_EMAIL") && env("GOOGLE_SA_KEY"), use: "คลิก อันดับ คีย์เวิร์ด หน้าที่ขึ้นใน Google",
      vars: ["GSC_SITE (เช่น sc-domain:thaolai.com)", "GOOGLE_SA_EMAIL", "GOOGLE_SA_KEY"],
      steps: ["ใช้ Service Account ตัวเดียวกับ GA4", "Search Console → การตั้งค่า → ผู้ใช้และสิทธิ์ → เพิ่มอีเมล Service Account สิทธิ์ แบบจำกัด"] },
    { name: "Meta Ads", logo: "f", color: "#1877F2", ok: env("META_ADS_TOKEN") && env("META_AD_ACCOUNT"), err: undefined as string | undefined, set: false, use: "ค่าโฆษณา lead ต้นทุนต่อ lead",
      vars: ["META_ADS_TOKEN", "META_AD_ACCOUNT (act_xxxxxxxx)"],
      steps: ["Business Manager → ผู้ใช้ระบบ (System User) → สร้าง token สิทธิ์ ads_read", "คัดลอก Ad Account ID"] },
    { name: "ระบบบทความ thaolai.com", logo: "T", color: "#793807", ok: !!ca?.ok, err: ca && !ca.ok ? `ระบบบทความ: ${ca.error.message}` : (undefined as string | undefined), set: contentReady(), use: "เผยแพร่บทความจากที่นี่ขึ้น thaolai.com/blog",
      vars: ["THAOLAI_CONTENT_API", "THAOLAI_CONTENT_KEY"],
      steps: ["THAOLAI_CONTENT_API = base URL ของ API เช่น https://thaolai.com/api/content (ไม่ต้องมี / ท้าย)", "THAOLAI_CONTENT_KEY = API key ที่ dev ให้ (ห้ามส่งทางแชท)", "รันไฟล์ update_0024_mkt_posts.sql ใน Supabase หนึ่งครั้ง (ตารางเก็บบทความ)"] },
  ];
  return (
    <>
      <Top title="เชื่อมต่อข้อมูล" sub="ใส่ค่าที่ Vercel → Settings → Environment Variables แล้ว Redeploy · ห้ามส่ง key ทางแชท" />
      <div className="view">
        {items.map((i) => (
          <div key={i.name} className="card mpad conn">
            <span className="logo" style={{ background: i.color, color: "#fff" }}>{i.logo}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><h3>{i.name}</h3><span className={`pill ${i.ok ? "ok" : i.err ? "bad" : "wa"}`}>{i.ok ? "เชื่อมแล้ว · ดึงข้อมูลได้" : i.err ? "ใส่ค่าแล้ว แต่ดึงข้อมูลไม่ได้" : "ยังไม่เชื่อม"}</span></div>
              <p className="mhint" style={{ marginTop: 2 }}>ใช้แสดง: {i.use}</p>
              {i.err && <p className="banner err" style={{ marginTop: 8 }}>{i.err}</p>}
              <ol className="steps">{i.steps.map((s) => <li key={s}>{s}</li>)}</ol>
              <p className="mhint" style={{ marginTop: 8 }}>ค่าใน Vercel: {i.vars.map((v) => <code key={v} className="k" style={{ marginRight: 6 }}>{v}</code>)}</p>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
