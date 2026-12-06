import { createClient } from "@/lib/supabase/server";
import { safeRedirect } from "@/lib/oauth";
import { decide } from "./actions";

export const dynamic = "force-dynamic";
type SP = Record<string, string | undefined>;

/** หน้าอนุญาตให้โปรแกรมภายนอก (Cursor / Grok / Claude ฯลฯ) เข้าถึงระบบผ่าน MCP */
export default async function Authorize({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ru = safeRedirect(sp.redirect_uri ?? "");
  const bad = !ru ? "redirect_uri ไม่ถูกต้อง" : sp.response_type !== "code" ? "response_type ต้องเป็น code" : !sp.code_challenge || (sp.code_challenge_method ?? "S256") !== "S256" ? "ต้องใช้ PKCE (S256)" : null;
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  const { data: team } = await sb.rpc("is_team");
  return (
    <main className="login">
      <form className="card" action={decide}>
        <div>
          <h1>อนุญาตการเชื่อมต่อ</h1>
          <p className="muted small">ระบบห้องโทร AI · Thaolai.com</p>
        </div>
        {bad ? <p className="banner err">{bad}</p> : !team ? <p className="banner err">บัญชี {user?.email} ไม่อยู่ในทีม อนุญาตไม่ได้</p> : (
          <>
            <p>โปรแกรมที่ <b>{ru!.host || ru!.protocol}</b> ขอเข้าถึงระบบผ่าน MCP:</p>
            <ul className="steps">
              <li>อ่านผลการโทร ห้อง สถิติ ค่า AI และข้อมูลการตลาด (เบอร์โทรถูกปิดบางส่วน)</li>
              <li>เขียน บันทึก และเผยแพร่บทความขึ้น thaolai.com</li>
            </ul>
            <p className="muted small">อนุญาตในนามของ {user?.email} · ถอนสิทธิ์ทั้งหมดได้โดยเปลี่ยนค่า MCP_TOKEN ใน Vercel</p>
            <input type="hidden" name="redirect_uri" value={sp.redirect_uri} />
            <input type="hidden" name="state" value={sp.state ?? ""} />
            <input type="hidden" name="client_id" value={sp.client_id ?? ""} />
            <input type="hidden" name="code_challenge" value={sp.code_challenge} />
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn primary" name="allow" value="1">อนุญาต</button>
              <button className="btn" name="allow" value="0">ไม่อนุญาต</button>
            </div>
          </>
        )}
      </form>
    </main>
  );
}
