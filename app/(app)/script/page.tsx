import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { CHANGED_AT, STEPS, STEP_KEYS, yalecomName } from "@/lib/script";
import { Top } from "@/components/Top";
import { StepUpload } from "@/components/StepUpload";
import { SaveButton } from "@/components/SaveButton";
import { deleteStepAudio, saveFaq, saveLive, savePlaylist } from "./actions";
import { buildPlaybackList, loadPlaylist, WAIT_FILE } from "@/lib/playlist";

export const dynamic = "force-dynamic";

type Row = { step_key: string; path: string; file_name: string | null; size_bytes: number | null; uploaded_at: string };

export default async function ScriptPage() {
  const sb = await createClient();
  const [{ data, error }, { count: condoReady }, { data: faq, error: faqErr }, { data: liveSet, error: liveErr }, { data: phrases, count: phraseCount }] = await Promise.all([
    sb.from("script_audio").select("*"),
    sb.from("condo_audio").select("condo", { count: "exact", head: true }).not("path", "is", null),
    sb.from("settings").select("ai_faq, ai_faq_on").eq("id", 1).maybeSingle(),
    sb.from("settings").select("ai_live_on, ai_live_phones").eq("id", 1).maybeSingle(),
    sb.from("tts_phrases").select("text, path, uses", { count: "exact" }).order("uses", { ascending: false }).limit(40),
  ]);
  const { data: engSet, error: engErr } = await sb.from("settings").select("ai_live_engine").eq("id", 1).maybeSingle();
  const engine = (engSet as any)?.ai_live_engine === "gemini" ? "gemini" : "classic";
  const rows = new Map<string, Row>(((data ?? []) as Row[]).map((r) => [r.step_key, r]));
  const playlist = await loadPlaylist(sb);
  const preview = buildPlaybackList(playlist, "[ชื่อคอนโด]");
  const missingOn = playlist.filter((p) => p.enabled && !rows.has(p.key)).map((p) => p.key);
  const done = STEP_KEYS.filter((k) => rows.has(k)).length;

  const bucket = sb.storage.from("script-audio");
  const urlOf = (r: Row) => bucket.getPublicUrl(r.path).data.publicUrl;
  const dlOf = (k: string, r: Row) => bucket.getPublicUrl(r.path, { download: `${yalecomName(k)}.${r.path.split(".").pop()}` }).data.publicUrl;

  const Card = ({ k }: { k: string }) => {
    const s = STEPS[k];
    const r = rows.get(k);
    return (
      <div className={`step ${r ? "has" : ""}`}>
        <div className="step-h">
          <span className="step-no">{s.key}</span>
          <b>{s.title}</b>
          {r && CHANGED_AT[k] && Date.parse(r.uploaded_at) < Date.parse(CHANGED_AT[k])
            ? <span className="pill t-wa">บทเปลี่ยน · อัดใหม่</span>
            : <span className={`pill ${r ? "t-ok" : "t-wa"}`}>{r ? "มีไฟล์แล้ว" : "ยังไม่มีไฟล์"}</span>}
        </div>
        <p className="step-txt">“{s.text}”</p>
        {r && <audio controls preload="none" src={urlOf(r)} />}
        <div className="step-f">
          <StepUpload step={k} has={!!r} />
          {r && (
            <>
              <a className="small" href={dlOf(k, r)}>ดาวน์โหลด ({yalecomName(k)})</a>
              <form action={deleteStepAudio}><input type="hidden" name="step" value={k} /><button className="linkbtn small">ลบ</button></form>
            </>
          )}
        </div>
      </div>
    );
  };
  const Fork = ({ label }: { label: string }) => <div className="fork">{label}</div>;
  const Down = () => <div className="down" aria-hidden="true">↓</div>;

  return (
    <>
      <Top title="บทโทร" sub={`ใช้ทั้งห้องทรัพย์ใหม่และทรัพย์เดิม · อัปโหลดไฟล์เสียงแล้ว ${done} / ${STEP_KEYS.length} ท่อน`}>
        {done > 0 && <a className="btn" href="/api/script/zip">ดาวน์โหลดทั้งหมด (zip) ส่ง Yalecom</a>}
      </Top>
      <div className="view">
        {error && <p className="banner err">{error.message} · ให้รัน update_0008_script_audio.sql ใน Supabase ก่อน</p>}

        <form className="card" action={saveFaq} style={{ marginBottom: 18 }}>
          <div className="card-h">
            <h2>ตอบคำถามนอกบท (AI)</h2>
            <label className="toggle small"><input type="checkbox" name="ai_faq_on" defaultChecked={!!faq?.ai_faq_on} disabled={!!faqErr} />เปิดใช้</label>
          </div>
          <div className="card-b" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {faqErr && <p className="banner err">ให้รัน update_0020_faq.sql ใน Supabase ก่อน</p>}
            <p className="hint">เจ้าของถามเรื่องที่ไม่อยู่ในบท (เช่น ลูกค้าทำงานอะไร จะมาดูวันไหน คิดค่าคอมไหม) → AI ตอบสั้นๆ จากข้อมูลด้านล่างเท่านั้น ด้วยเสียง Botnoi แล้วถามข้อเดิมต่อ · ไม่มีข้อมูลเรื่องนั้น → ตอบว่าแอดมินจะติดต่อกลับไปแจ้ง · ตอบได้ไม่เกิน 2 ครั้งต่อสาย · เจ้าของรอฟังคำตอบประมาณ 2–4 วินาที</p>
            <textarea name="ai_faq" defaultValue={faq?.ai_faq ?? ""} rows={12} disabled={!!faqErr}
              placeholder={"ตัวอย่าง\nบริษัท: เท่าไหร่ดอทคอม เป็นเอเจนต์หาผู้เช่าคอนโด\nลูกค้า: ทำงานบริษัท สัญญา 1 ปี เข้าอยู่ได้ภายในเดือนนี้\nค่าคอม: ตามมาตรฐาน 1 เดือนสำหรับสัญญา 1 ปี (เก็บเมื่อทำสัญญาสำเร็จ)\nนัดดูห้อง: แอดมินจะโทรนัดวันเวลาอีกครั้ง\nห้ามตอบ: ห้ามต่อราคาแทนเจ้าของ ห้ามรับปากวันทำสัญญา"}
              style={{ width: "100%", padding: 10, border: "1px solid var(--line)", borderRadius: 8, background: "var(--surface)", fontFamily: "inherit", fontSize: 14, lineHeight: 1.6 }} />
            <div><SaveButton className="btn primary" /></div>
          </div>
        </form>

        <form className="card" action={saveLive} style={{ marginBottom: 18 }}>
          <div className="card-h">
            <h2>โหมดคุยสด (ทดลอง)</h2>
            <label className="toggle small"><input type="checkbox" name="ai_live_on" defaultChecked={!!liveSet?.ai_live_on} disabled={!!liveErr} />เปิดใช้</label>
          </div>
          <div className="card-b" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {liveErr && <p className="banner err">ให้รัน update_0021_live.sql ใน Supabase ก่อน</p>}
            <p className="hint">ทักทายและถามห้องว่างด้วยเสียงที่อัดไว้ จากนั้น AI คิดคำพูดเองทั้งสาย (ถามห้องว่าง → พร้อมเข้าอยู่ → ราคา → สัตว์เลี้ยง → ต่างชาติ และตอบคำถามจากข้อมูลในกล่อง “ตอบคำถามนอกบท”) พูดด้วยเสียง Botnoi · ประโยคที่เคยแปลงเสียงแล้วเก็บไว้ใช้ซ้ำ ไม่เสียพอยต์ซ้ำ · เจ้าของรอฟังประมาณ 2–4 วินาทีต่อตา (ประโยคที่มีในคลังเร็วกว่า)</p>
            <fieldset style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "8px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
              <legend className="hint" style={{ padding: "0 4px" }}>รูปแบบการคุย</legend>
              {engErr && <p className="banner err">ให้รัน update_0022_live_engine.sql ใน Supabase ก่อน</p>}
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}><input type="radio" name="ai_live_engine" value="classic" defaultChecked={engine === "classic"} disabled={!!engErr || !!liveErr} />
                <span><b>แบบเดิม</b> · เสียง Botnoi + เสียงอัดของบท · AI ถอดเสียงแล้วคิดคำตอบทีละตา</span></label>
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}><input type="radio" name="ai_live_engine" value="gemini" defaultChecked={engine === "gemini"} disabled={!!engErr || !!liveErr} />
                <span><b>Gemini Live</b> · เสียงผู้หญิงของ Gemini คุยเรียลไทม์ ตอบไวไม่ถึง 1 วินาที เจ้าของพูดแทรกได้ · ไม่ใช้เสียงอัดและ Botnoi · ประมาณ 0.5 บาท/นาที (ทดลอง)</span></label>
            </fieldset>
            <label className="hint" htmlFor="ai_live_phones">เบอร์ทดลอง: ใส่เบอร์ทีมงาน (คั่นด้วยเว้นวรรคหรือจุลภาค) → ใช้โหมดคุยสดเฉพาะเบอร์เหล่านี้ · เว้นว่าง = ทุกสาย</label>
            <input id="ai_live_phones" name="ai_live_phones" defaultValue={liveSet?.ai_live_phones ?? ""} placeholder="0812345678, 0898765432" disabled={!!liveErr}
              style={{ width: "100%", padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--surface)" }} />
            <div><SaveButton className="btn primary" /></div>
            {!liveErr && (
              <details>
                <summary className="hint">คลังประโยคที่แปลงเสียงแล้ว {phraseCount ?? 0} ประโยค (ใช้บ่อยสุด 40 อันดับ)</summary>
                <table className="tbl" style={{ marginTop: 8 }}>
                  <thead><tr><th>ประโยค</th><th style={{ width: 80 }}>ใช้ (ครั้ง)</th><th style={{ width: 220 }}>เสียง</th></tr></thead>
                  <tbody>
                    {(phrases ?? []).map((p: any) => (
                      <tr key={p.text}><td>{p.text}</td><td className="mono">{p.uses}</td><td><audio controls preload="none" src={bucket.getPublicUrl(p.path).data.publicUrl} style={{ height: 28, width: 200 }} /></td></tr>
                    ))}
                    {!phrases?.length && <tr><td colSpan={3} className="hint">ยังไม่มี · จะเริ่มเก็บเมื่อมีสายในโหมดคุยสดหรือตอบคำถามนอกบท</td></tr>}
                  </tbody>
                </table>
              </details>
            )}
          </div>
        </form>

        <form className="card" action={savePlaylist} style={{ marginBottom: 18 }}>
          <div className="card-h">
            <h2>ลำดับที่เล่นในสาย</h2>
            <span className="hint">บอทถาม → รอเจ้าของตอบ (เงียบ 3 วินาที = ตอบจบ) → พูดท่อนถัดไป</span>
          </div>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>ท่อน</th><th>เล่นในสาย</th><th>ไฟล์</th></tr></thead>
              <tbody>
                {playlist.map((p) => (
                  <tr key={p.key}>
                    <td><span className="step-no">{p.key}</span> {STEPS[p.key].title}</td>
                    <td><label className="toggle"><input type="checkbox" name={`on_${p.key}`} defaultChecked={p.enabled} aria-label={`เล่นท่อน ${p.key}`} />เล่น</label></td>
                    <td>{rows.has(p.key) ? <span className="pill t-ok">มีแล้ว</span> : <span className="pill t-wa">ยังไม่มี</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card-b" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {missingOn.length > 0 && <p className="banner">ท่อนที่เปิดเล่นแต่ยังไม่มีไฟล์: {missingOn.join(", ")}</p>}
            <p className="hint">ลำดับที่จะส่งให้ Yalecom: <span className="mono">{preview.join(" → ").replaceAll(`${WAIT_FILE} → `, "·").replaceAll(WAIT_FILE, "·")}</span> (· = เงียบ 1 วินาที)</p>
            <p className="hint">ท่อน 04-1 / 04-2 (ราคา) ปิดไว้ก่อน จนกว่าจะมีเสียงราคาห้อง · ท่อน 06A และกฎ 07 เปิดได้ แต่จะเล่นทุกสาย เพราะระบบแยกทางตามคำตอบไม่ได้</p>
            <div><SaveButton label="บันทึกลำดับ" className="btn primary" /></div>
          </div>
        </form>

        <div className="flow">
          <div className="or">“รับทราบค่ะ” เล่นทันทีหลังเจ้าของตอบจบทุกคำถาม ระหว่างรอ AI ตีความคำตอบ</div>
          <Card k="ack" />
          <div className="end">เริ่มบทโทร</div>
          <Card k="01-1" />
          <div className="or">เว้น 1 วินาที</div>
          <Card k="01-2" />
          <div className="or">เว้น 1 วินาที</div>
          <Card k="01-3" />
          <Down />
          <Card k="02-1" />
          <Down />
          <div className="step condo">
            <div className="step-h"><span className="step-no">ชื่อ</span><b>ชื่อคอนโด (จากคลัง)</b></div>
            <p className="step-txt">Botnoi อ่านให้อัตโนมัติ เก็บไว้ใช้ซ้ำ · มีเสียงแล้ว {condoReady ?? 0} โครงการ · ดู/แก้ที่ <Link href="/condos">คลังชื่อคอนโด</Link></p>
          </div>
          <Down />
          <Card k="02-2" />

          <div className="branches">
            <section className="branch bad" aria-label="ทางห้องไม่ว่าง">
              <Fork label="ห้องไม่ว่าง" />
              <Card k="02B" />
              <div className="end">วางสายทันที · ผล: ไม่ว่าง</div>
            </section>

            <section className="branch good" aria-label="ทางห้องว่าง">
              <Fork label="ห้องว่าง · สอบถามรายละเอียด" />
              <Card k="03" />
              <div className="or">ถ้าตอบว่าพร้อมเข้าอยู่เลย ข้าม 03-1 และ 03-2</div>
              <Card k="03-1" /><Down /><Card k="03-2" />
              <Down />
              <Card k="04-1" />
              <Down />
              <div className="step condo">
                <div className="step-h"><span className="step-no">ราคา</span><b>ราคาห้อง (ต่อห้อง)</b></div>
                <p className="step-txt">เช่น “หนึ่งหมื่นห้าพัน” · ดึงจาก <Link href="/prices">คลังราคา</Link> ตามราคาของลีด · ลีดไม่มีราคา → ข้ามท่อนนี้</p>
              </div>
              <Down />
              <Card k="04-2" />
              <Down />
              <Card k="05" />
              <div className="branches inner">
                <section className="branch">
                  <Fork label="รับต่างชาติ" />
                  <div className="or">บอกสัญชาติเฉพาะเมื่อเจ้าของถามว่า “ผู้เช่าชาติไหน” · สุ่ม A หรือ B</div>
                  <Card k="06A" />
                  <Card k="06B" />
                  <Down />
                  <Card k="09A" />
                  <div className="end">จบสาย · ผล: ว่าง รับต่างชาติ</div>
                </section>
                <section className="branch">
                  <Fork label="ไม่รับต่างชาติ · อธิบายกฎ" />
                  <Card k="07-1" /><Down /><Card k="07-2" /><Down /><Card k="07-3" /><Down /><Card k="07-4" /><Down />
                  <Card k="07-5" />
                  <div className="or">รอเจ้าของตอบ → “รับทราบค่ะ”</div>
                  <Card k="08" />
                  <Down />
                  <Card k="09" />
                  <div className="end">จบสาย · ผล: ว่าง ไม่รับต่างชาติ</div>
                </section>
              </div>
            </section>
          </div>
        </div>
      </div>
    </>
  );
}
