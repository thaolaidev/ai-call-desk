// Thaolai voice server: คุมบทโทรผ่าน Asterisk (ARI) — เล่นไฟล์ Botnoi, ฟังคำตอบ, แยกทางทันที
// ไม่ใช้ไลบรารีภายนอก (Node 22: fetch, WebSocket, FormData มีในตัว) · ต้องมี ffmpeg ในเครื่อง
import http from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { readFile, writeFile, unlink, stat, rename } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const env = (k, d) => process.env[k] ?? d;
const CFG = {
  port: Number(env("PORT", 8090)),
  host: env("LISTEN_HOST", "0.0.0.0"),
  secret: env("VOICE_SECRET", ""),
  ari: env("ARI_URL", "http://127.0.0.1:8088").replace(/\/+$/, ""),
  ariUser: env("ARI_USER", "thaolai"),
  ariPass: env("ARI_PASSWORD", ""),
  resultUrl: env("WEB_RESULT_URL", ""),
  geminiKey: env("GEMINI_API_KEY", ""),
  geminiModel: env("GEMINI_MODEL", "gemini-3.5-flash-lite"),
  // คำถามสำคัญ (ห้องว่างไหม) ใช้รุ่นที่ฟังแม่นกว่า เพราะ "ไม่ว่าง" กับ "ยังว่าง" เสียงคล้ายกันมากทางโทรศัพท์
  geminiModelKey: env("GEMINI_MODEL_KEY", "gemini-3.8-flash"),
  geminiUrl: env("GEMINI_URL", "https://generativelanguage.googleapis.com/v1beta/models"),
  endpoint: env("SIP_ENDPOINT", "PJSIP/{number}@yalecom"),
  callerId: env("CALLER_ID", ""),
  sounds: env("SOUNDS_DIR", "/var/lib/asterisk/sounds/thaolai"),
  recDir: env("REC_DIR", "/var/spool/asterisk/recording"),
  maxCalls: Number(env("MAX_CALLS", 6)),
  ringTimeout: Number(env("RING_TIMEOUT", 30)),
  listenMax: Number(env("LISTEN_MAX_SEC", 7)),
  listenSilence: Number(env("LISTEN_SILENCE_SEC", 1)),
};
const APP = "thaolai";
const ANSWER_MAX_SEC = 30; // เจ้าของพูดยาวได้สูงสุดต่อคำตอบ
const TALK_QUIET_MS = 1000; // พูดแล้วเงียบ 1 วินาที = ตอบจบ (ตรวจจับเสียงพูด)
const NO_ANSWER_SEC = 2; // ถามแล้วเจ้าของไม่พูดภายใน 2 วินาที = ไม่ตอบ → ถามซ้ำ
const WAIT_QUIET_MAX_MS = 15_000; // ก่อนบอทพูด รอให้เจ้าของพูดจบ (นานสุด 15 วินาที)
const log = (...a) => console.log(new Date().toISOString(), ...a);
mkdirSync(CFG.sounds, { recursive: true });

// ---------- ARI ----------
const auth = "Basic " + Buffer.from(`${CFG.ariUser}:${CFG.ariPass}`).toString("base64");
async function ari(method, path, query = {}, body) {
  const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, String(v)]));
  const res = await fetch(`${CFG.ari}/ari${path}${qs.size ? `?${qs}` : ""}`, {
    method,
    headers: { Authorization: auth, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`ARI ${method} ${path} → ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const waiters = new Map(); // key → resolve (playback:<id>, recording:<name>)
const sessions = new Map(); // channelId → session
let wsUp = false;

let ws = null;
let lastUp = Date.now();
function connectEvents() {
  // subscribeAll: ได้ event ของสายตั้งแต่เริ่มโทร (รวมสายที่ไม่รับ/เบอร์ผิด) ไม่พลาดแม้สายตัดเร็ว
  const url = `${CFG.ari.replace(/^http/, "ws")}/ari/events?app=${APP}&subscribeAll=true&api_key=${encodeURIComponent(`${CFG.ariUser}:${CFG.ariPass}`)}`;
  try { ws?.close(); } catch {}
  const sock = new WebSocket(url);
  ws = sock;
  sock.onopen = () => { if (ws !== sock) return; wsUp = true; lastUp = Date.now(); log("ARI connected"); };
  sock.onclose = () => { if (ws !== sock) return; if (wsUp) log("ARI disconnected"); wsUp = false; };
  sock.onerror = () => {};
  sock.onmessage = (m) => {
    let e;
    try { e = JSON.parse(typeof m.data === "string" ? m.data : Buffer.from(m.data).toString()); } catch { return; }
    onEvent(e).catch((err) => log("event error", err.message));
  };
}

// เฝ้าการเชื่อมต่อ: หลุดเมื่อไหร่ต่อใหม่ทุก 5 วินาที · หลุดนานเกิน 2 นาที → ปิดตัวเองให้ Docker เปิดใหม่
setInterval(async () => {
  if (wsUp) {
    lastUp = Date.now();
    // เช็กว่า Asterisk ยังตอบจริง (กรณีโดนรีสตาร์ทแต่ socket ไม่รู้ตัว)
    try { await ari("GET", "/asterisk/ping"); } catch { log("ARI ping failed, reconnect"); wsUp = false; connectEvents(); }
    return;
  }
  if (Date.now() - lastUp > 120_000 && sessions.size === 0) { log("ARI down > 2 min, exiting for restart"); process.exit(1); }
  connectEvents();
}, 5000);

function wait(s, key, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => { waiters.delete(key); s.pending.delete(key); resolve({ timeout: true }); }, ms);
    s.pending.add(key);
    waiters.set(key, (v) => { clearTimeout(t); waiters.delete(key); s.pending.delete(key); resolve(v ?? {}); });
  });
}
function release(key, v) { waiters.get(key)?.(v); }

async function onEvent(e) {
  const chId = e.channel?.id;
  const s = chId ? sessions.get(chId) : null;
  switch (e.type) {
    case "StasisStart":
      if (s && !s.started) {
        s.started = true;
        s.mixAt = Date.now(); // MixMonitor เริ่มอัดไฟล์ rx ก่อนเข้า Stasis เล็กน้อย
        // เปิดตรวจจับเสียงพูดของเจ้าของ → บอทจะไม่พูดแทรกระหว่างที่เจ้าของยังพูดอยู่
        await ari("POST", `/channels/${s.id}/variable`, { variable: "TALK_DETECT(set)", value: `${TALK_QUIET_MS},256` }).then(() => { s.talkDetect = true; log(s.callId, "talk detect on"); }).catch((err) => log(s.callId, "talk detect off", err.message));
        s.answered = true; s.answeredAt = Date.now(); runFlow(s).catch((err) => { log(s.callId, "flow error", err.message); hangup(s); }); }
      break;
    case "ChannelTalkingStarted":
      if (s) { s.talking = true; s.talkStarts.push(Date.now()); if (s.rec) s.rec.talked = true; }
      break;
    case "ChannelTalkingFinished":
      if (s) {
        s.talking = false;
        release(`quiet:${s.id}`);
        // เจ้าของพูดจบแล้ว (เงียบ 1 วินาที) → หยุดอัดเลย ไม่ต้องรอ Asterisk นับเงียบ
        if (s.rec?.talked) ari("POST", `/recordings/live/${s.rec.name}/stop`).catch(() => {});
      }
      break;
    case "ChannelStateChange":
      if (s && e.channel.state === "Up" && !s.answered) { s.answered = true; s.answeredAt = Date.now(); }
      break;
    case "ChannelDestroyed":
      if (s) { s.cause = e.cause; s.gone = true; for (const k of [...s.pending]) release(k, { hangup: true }); finish(s); }
      break;
    case "PlaybackFinished":
      if (e.playback?.state === "failed") {
        log("playback failed", e.playback.media_uri);
        // ลบไฟล์ใน cache ทิ้ง สายถัดไปจะดาวน์โหลดและแปลงใหม่
        const f = String(e.playback.media_uri ?? "").replace(/^sound:/, "");
        if (f.startsWith(CFG.sounds)) unlink(`${f}.wav`).catch(() => {});
      }
      release(`playback:${e.playback.id}`, {});
      break;
    case "RecordingFinished":
    case "RecordingFailed":
      release(`recording:${e.recording.name}`, { failed: e.type === "RecordingFailed" });
      break;
  }
}

// ---------- เสียง ----------
/** ดาวน์โหลดไฟล์เสียงแล้วแปลงเป็น wav 8kHz mono ที่ Asterisk เล่นได้ (เก็บ cache ตาม URL) */
async function prepare(url) {
  if (!url) return null;
  const name = createHash("sha1").update(`v2:${url}`).digest("hex").slice(0, 20);
  const out = `${CFG.sounds}/${name}.wav`;
  if (!existsSync(out)) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`โหลดไฟล์เสียงไม่ได้ ${res.status}: ${url}`);
    const tmp = `/tmp/${name}-${Date.now()}`;
    const part = `${CFG.sounds}/${name}.part.wav`;
    await writeFile(tmp, Buffer.from(await res.arrayBuffer()));
    try {
      // แปลงลงไฟล์ชั่วคราวก่อน แล้วค่อยเปลี่ยนชื่อ → ไม่มีไฟล์ครึ่งๆ กลางๆ ค้างใน cache
      // ตัดช่วงเงียบหัว-ท้ายไฟล์ (ไฟล์จาก Botnoi มักมีเงียบติดมา ทำให้สายเว้นจังหวะนาน)
      const trim = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.15,areverse";
      await run("ffmpeg", ["-loglevel", "error", "-y", "-i", tmp, "-af", trim, "-ar", "8000", "-ac", "1", "-acodec", "pcm_s16le", part]);
      if ((await stat(part)).size < 1000) throw new Error(`ไฟล์เสียงว่างหรือเสีย: ${url}`);
      await rename(part, out);
    } finally {
      await unlink(tmp).catch(() => {});
      await unlink(part).catch(() => {});
    }
  }
  return `${CFG.sounds}/${name}`; // path เต็ม (Asterisk รับ sound:/path/file โดยไม่ต้องใส่นามสกุล)
}

/** ถ้าเจ้าของยังพูดอยู่ รอจนพูดจบก่อน (กันบอทพูดแทรก) */
async function waitQuiet(s, maxMs = WAIT_QUIET_MAX_MS) {
  if (!s.talking || s.gone) return;
  log(s.callId, "owner still talking, waiting");
  await wait(s, `quiet:${s.id}`, maxMs);
}

async function play(s, sound) {
  if (!sound || s.gone) return;
  await waitQuiet(s);
  if (s.gone) return;
  const id = randomUUID();
  const done = wait(s, `playback:${id}`, 180_000);
  try { await ari("POST", `/channels/${s.id}/play/${id}`, { media: `sound:${sound}` }); }
  catch (err) { release(`playback:${id}`); if (s.gone) return; throw err; }
  await done;
}

/** อัดคำตอบสั้นๆ ของเจ้าของ (หยุดเมื่อเงียบ) แล้วให้ Gemini ตีความ */
/** ตัดเสียงฝั่งเจ้าของจากไฟล์ rx (MixMonitor) ช่วงเวลา fromMs–toMs → wav ใหม่ · null = ทำไม่ได้ */
async function cutRx(s, fromMs, toMs, out) {
  if (!s.mixAt) return null;
  await new Promise((r) => setTimeout(r, 300)); // รอ Asterisk เขียนเสียงล่าสุดลงไฟล์
  const buf = await readFile(`${CFG.recDir}/rx-${s.callId}.wav`).catch(() => null);
  if (!buf || buf.length < 1000) return null;
  const at = (ms) => 44 + Math.max(0, Math.round(((ms - s.mixAt) / 1000) * 8000)) * 2; // wav 8kHz 16-bit mono
  const a = Math.min(at(fromMs), buf.length), b = Math.min(at(toMs), buf.length);
  if (b - a < 8000) return null; // สั้นกว่า 0.5 วินาที
  const data = buf.subarray(a, b);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8); h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(8000, 24); h.writeUInt32LE(16000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(data.length, 40);
  await writeFile(out, Buffer.concat([h, data]));
  return out;
}

/** อัดเสียง 1 ช่วง หยุดเมื่อเจ้าของเงียบตามที่กำหนด */
async function recordOnce(s, name) {
  const done = wait(s, `recording:${name}`, (ANSWER_MAX_SEC + 5) * 1000);
  // Asterisk หยุดอัดเมื่อเงียบ NO_ANSWER_SEC (ทั้งตอนยังไม่เริ่มพูด = ไม่ตอบ และตอนพูดจบ = สำรอง)
  // ถ้าตรวจจับเสียงพูดได้ → หยุดเร็วขึ้นทันทีที่เจ้าของพูดจบ (เงียบ 1 วินาที) ดูที่ ChannelTalkingFinished
  s.rec = { name, talked: !!s.talking }; // เริ่มพูดมาก่อนแล้ว (พูดสวนตอนบอทถาม) ก็นับว่าพูดแล้ว
  try {
    await ari("POST", `/channels/${s.id}/record`, {
      name, format: "wav", maxDurationSeconds: ANSWER_MAX_SEC, maxSilenceSeconds: NO_ANSWER_SEC, ifExists: "overwrite", beep: "false", terminateOn: "none",
    });
  } catch (err) { s.rec = null; release(`recording:${name}`); if (s.gone) return null; throw err; }
  const r = await done;
  s.lastTalked = !!s.rec?.talked; // ระหว่างอัดช่วงนี้ ตรวจพบเสียงคนพูดไหม
  s.rec = null;
  if (r.hangup || s.gone) return null;
  return `${CFG.recDir}/${name}.wav`;
}

/** อัดคำตอบของเจ้าของ 1 ครั้ง (รวมช่วงพูดสวน/พูดต่อ) → { file } | { intent: "silent" | "hangup" } */
async function captureAnswer(s, kind) {
  if (s.gone) return { intent: "hangup" };
  const name = `ans-${s.callId}-${++s.turn}`;
  const recStart = Date.now();
  // เจ้าของเริ่มพูดตั้งแต่บอทยังถามไม่จบ (พูดสวน) → คำตอบบางส่วน/ทั้งหมดอยู่ก่อนเริ่มอัด
  const overlapAt = s.talkStarts.find((t) => t >= s.qStart && t < recStart - 150);
  const first = await recordOnce(s, name);
  if (!first) return { intent: "hangup" };
  let heardVoice = s.lastTalked || !!overlapAt;
  // เจ้าของเว้นจังหวะแล้วพูดต่อ → อัดต่ออีกช่วง แล้วรวมเป็นคำตอบเดียว (สูงสุด 3 ช่วง)
  const parts = [first];
  for (let i = 1; i <= 2 && s.talking && !s.gone; i++) {
    log(s.callId, kind, "owner continued, recording more");
    const more = await recordOnce(s, `${name}-c${i}`);
    if (!more) return { intent: "hangup" };
    heardVoice = true;
    parts.push(more);
  }
  // ส่วนที่เจ้าของพูดสวนก่อนเริ่มอัด → ดึงจากไฟล์ rx มาต่อหน้าคำตอบ
  if (overlapAt) {
    const pre = await cutRx(s, overlapAt - 400, recStart, `${CFG.recDir}/${name}-ov.wav`);
    if (pre) { log(s.callId, kind, `owner spoke over the question (${recStart - overlapAt}ms early)`); parts.unshift(pre); }
  }
  const sizes = await Promise.all(parts.map((f) => stat(f).then((x) => x.size).catch(() => 0)));
  const usable = parts.filter((_, i) => sizes[i] > 1000);
  parts.length = 0; parts.push(...(usable.length ? usable : [first]));
  let file = parts[0];
  if (parts.length > 1) {
    file = `${CFG.recDir}/${name}-all.wav`;
    await run("ffmpeg", ["-loglevel", "error", "-y", ...parts.flatMap((f) => ["-i", f]), "-filter_complex", `concat=n=${parts.length}:v=0:a=1`, "-ar", "8000", "-ac", "1", file]).catch(() => { file = first; });
  }
  const size = await stat(file).then((x) => x.size).catch(() => 0);
  if (size < 8000) return log(s.callId, kind, "no answer"), { intent: "silent", text: "" }; // < ~0.5 วินาที = ไม่ได้พูด
  // ตรวจจับเสียงพูดเปิดอยู่ แต่ไม่พบเสียงคนพูดเลยตลอดช่วงอัด = เงียบ / เสียงรบกวน / เสียงบอทเอง
  // ไม่ส่งไปถอดเสียง (AI ถอดเสียงเงียบแล้วเดาเป็นคำพูดได้ เช่น "ว่างค่ะ")
  if (s.talkDetect && !heardVoice) return log(s.callId, kind, "no voice detected, treat as silent"), { intent: "silent", text: "" };
  return { file };
}

async function listen(s, kind, question) {
  const cap = await captureAnswer(s, kind);
  if (!cap.file) return cap;
  const file = cap.file;
  const [a] = await Promise.all([understand(kind, question, await readFile(file)), s.on("ack") ? play(s, s.snd.ack) : null]);
  s.answers.push({ step: kind, question, ...a });
  log(s.callId, kind, JSON.stringify(a));
  return a;
}

const KINDS = {
  avail: 'ห้องยังว่างไหม → intent: "yes" (ว่าง/ยังว่าง) | "no" (ไม่ว่าง/มีคนเช่า/มีผู้เช่าแล้ว/ติดสัญญา/ขายแล้ว) | "callback" (ไม่สะดวก ให้โทรใหม่) | "dnc" (ไม่ให้ติดต่อ/ไม่ฝากเอเจนต์) | "wrong" (ไม่ใช่เจ้าของ) | "ask_price" (ยังไม่ตอบว่าว่างไหม แต่ถามกลับเรื่องราคา เช่น "ราคาเท่าไหร่" "ลูกค้าดูไว้ราคาเท่าไหร่") | "ask_condo" (ยังไม่ตอบ แต่ถามกลับว่าห้องไหน/คอนโดไหน/อะไรนะ ฟังชื่อไม่ทัน) | "unclear" · asks_price = true ถ้าเจ้าของถามราคา · asks_condo = true ถ้าถามว่าคอนโดไหน/ห้องไหน\n' +
    'ระวังเป็นพิเศษ: "ไม่ว่าง" กับ "ยังว่าง" ฟังคล้ายกันมากทางโทรศัพท์ ให้ฟังพยางค์แรกให้ชัด ("ไม่" เสียงสั้น สระ ไ / "ยัง" มีตัวสะกด ง) และดูคำอื่นประกอบ เช่น "มีคนเช่าแล้ว" "ไม่ค่ะ" · ถ้าไม่แน่ใจ ให้ตอบ "unclear"',
  ready: 'พร้อมเข้าอยู่เลยไหม → intent: "yes" | "no" | "unclear" · ถ้าบอกวันที่/เดือนที่ว่าง ให้ใส่ available_from',
  date: 'ว่างวันที่เท่าไหร่ → intent: "answered" | "unclear" · available_from = วันที่ตามที่เจ้าของพูด',
  month: 'เดือนไหน → intent: "answered" | "unclear" · available_from = เดือนตามที่เจ้าของพูด',
  price: 'ราคาห้องตามที่บอทพูดถูกไหม → intent: "yes" | "no" | "unclear" · ถ้าเจ้าของบอกราคาใหม่ ใส่ owner_price (ตัวเลขบาท)',
  foreign: 'เจ้าของรับลูกค้าต่างชาติไหม → intent: "yes" (รับ · รวมถึงไม่รับแค่บางสัญชาติ เช่น "ไม่รับจีนกับอินเดีย" = รับชาติอื่น ให้ใส่ excluded_nationalities) | "no" (ไม่รับต่างชาติเลย/รับแต่คนไทย) | "ask" (ยังไม่ตอบว่ารับไหม แต่ถามกลับว่าลูกค้าชาติไหน เช่น "ชาติไหน" "คนที่ไหน") | "unclear" · asks_nationality = true ถ้าเจ้าของถามว่าผู้เช่า/ลูกค้าชาติไหน (ทั้งกรณี ask และ yes)',
  rules: 'บอทเพิ่งอธิบายกฎตรวจห้องของบริษัท เจ้าของเปลี่ยนใจรับลูกค้าต่างชาติไหม → intent: "yes" (โอเค/รับได้/ถ้าแบบนี้รับ) | "no" (ยังไม่รับ/รับแต่คนไทย) | "unclear" (แค่รับฟัง เช่น ค่ะ ครับ อืม)',
  pet: 'รับสัตว์เลี้ยงไหม → intent: "yes" (รับ/ได้/เลี้ยงได้/สัตว์เล็กได้/รับแค่แมว) | "no" (ไม่รับ/ไม่ได้/ห้ามเลี้ยง/นิติไม่ให้) | "unclear"',
  pet_kind: 'รับทั้งหมาและแมวไหม → intent: "yes" (ได้ทั้งคู่) | "no" (ไม่ได้ทั้งคู่ / รับแค่อย่างใดอย่างหนึ่ง) | "unclear" · ถ้ารับแค่บางชนิด ให้ text บอกชนิดที่รับตามที่เจ้าของพูด',
  profile: 'ให้แอดมินส่งโปรไฟล์ลูกค้าให้พิจารณาก่อนดีไหม → intent: "yes" (ได้/ส่งมาได้/ลองดู) | "no" (ไม่ต้อง/ไม่รับ/ไม่สนใจ) | "unclear"',
};

/** ตรวจ intent กับข้อความที่ถอดได้ ถ้าข้อความมีคำปฏิเสธชัดเจนแต่ intent เป็น yes → แก้เป็น no */
const NEG = {
  avail: /ไม่ว่าง|ไม่ได้ว่าง|ไม่ค่อยว่าง|มี(คน|ผู้)(เช่า|อยู่|จอง)|ผู้เช่า(อยู่|แล้ว)|เช่า(ไป)?แล้ว|ขาย(ไป)?แล้ว|ปล่อย(ไป)?แล้ว|ไม่มีห้อง|ไม่เหลือ|ติด(ผู้เช่า|สัญญา|จอง)|ไม่ปล่อย|จองแล้ว|มีคนจอง|เต็มแล้ว/,
  foreign: /ไม่รับ|ไม่เอา(ต่างชาติ|ฝรั่ง)?|เฉพาะคนไทย|คนไทยเท่านั้น|รับแต่คนไทย/,
  profile: /ไม่ต้อง|ไม่สะดวก|ไม่สนใจ|ไม่เอา/,
  pet: /ไม่ได้|ห้าม|ไม่ให้เลี้ยง|ไม่อนุญาต|เลี้ยงไม่ได้/,
};
function checkText(kind, text, intent) {
  // ต่างชาติ: "ไม่รับจีนกับอินเดีย" = รับชาติอื่น → yes (ไม่ใช่ no)
  if (kind === "foreign" && partialForeign(text).length) return "yes";
  // สัตว์เลี้ยง: "หมาไม่ได้ แมวได้" = รับ (บางชนิด) ไม่ใช่ไม่รับ
  if (kind === "pet" && petOnly(text)) return "yes";
  const re = NEG[kind];
  // ห้องว่างไหม: ถ้าข้อความบอกชัดว่ามีผู้เช่าแล้ว/ไม่ว่าง แต่ AI ตีเป็น "ฟังไม่ชัด" หรือถามกลับ → ถือว่าไม่ว่าง
  if (kind === "avail" && re && ["unclear", "ask_price", "ask_condo"].includes(intent) && re.test(text.replace(/\s+/g, "")) && !/ยังว่าง|ว่างอยู่|ว่างค่ะ|ว่างครับ/.test(text.replace(/\s+/g, ""))) return "no";
  // คำถามใช่/ไม่ใช่ ตอบแค่ "ครับ" "ค่ะ" "ใช่" = ใช่ (เช่น ห้องยังว่างอยู่ไหมคะ → "ครับ" = ว่าง)
  if (YESNO_KINDS.has(kind) && intent !== "yes" && ACK_ONLY.test(String(text ?? "").trim())) return "yes";
  // ห้องว่างไหม: ได้ยินคำว่า "ว่าง" ชัดๆ (ไม่มีคำปฏิเสธ) แต่ AI ตีเป็นฟังไม่ชัด → ถือว่าว่าง แล้วถามข้อถัดไปต่อ
  if (kind === "avail" && ["unclear", "silent"].includes(intent) && saysAvail(text)) return "yes";
  if (!re || intent !== "yes") return intent;
  return re.test(text.replace(/\s+/g, "")) ? "no" : intent;
}
const YESNO_KINDS = new Set(["avail", "ready", "price", "pet", "pet_kind", "foreign", "profile"]);
/** ตอบรับสั้นๆ อย่างเดียว เช่น "ครับ" "ค่ะ" "ใช่ครับ" "อือ" "โอเค" */
const ACK_ONLY = /^(?:(?:ครับ|คับ|ค่ะ|คะ|ค่า|ข่า|ใช่|ถูกต้อง|ถูก|อือ|อืม|อื้อ|ฮะ|ฮับ|จ้ะ|จ้า|จ่ะ|โอเค|ok|okay|yes|ผม|ๆ)[\s,.!ๆ]*)+$/i;
/** ข้อความบอกว่าห้องว่าง เช่น "ว่างค่ะ" "ยังว่างอยู่" "ห้องว่างนะ" (ไม่นับ "ไม่ว่าง" "ไม่ได้ว่าง" "ว่างแล้วแต่มีคนจอง") */
function saysAvail(text) {
  const t = String(text ?? "").replace(/\s+/g, "");
  if (!t || NEG.avail.test(t)) return false;
  return /ว่าง/.test(t.replace(/(ยัง)?ไม่(ได้)?ว่าง|ว่างไม่/g, ""));
}

// สัญชาติที่เจ้าของอาจไม่รับเป็นบางชาติ
const NATS = ["จีน", "อินเดีย", "แขก", "ญี่ปุ่น", "เกาหลี", "เวียดนาม", "พม่า", "เมียนมา", "ลาว", "กัมพูชา", "เขมร", "ฟิลิปปินส์", "อินโดนีเซีย", "มาเลเซีย", "รัสเซีย", "อเมริกัน", "ฝรั่ง", "อาหรับ", "ตะวันออกกลาง", "แอฟริกา", "ไนจีเรีย", "ผิวสี", "ผิวดำ", "ปากีสถาน", "บังคลาเทศ", "เนปาล", "ไต้หวัน", "ฮ่องกง", "อิหร่าน", "อิสราเอล", "ยุโรป"];
const NAT_RE = new RegExp(`(${NATS.join("|")})`, "g");
/** "ไม่รับคนจีนกับอินเดีย" → ["จีน","อินเดีย"] · "ไม่รับต่างชาติ" / ไม่มีคำว่าไม่รับ → [] */
function partialForeign(text) {
  NAT_RE.lastIndex = 0;
  const s = String(text ?? "").replace(/\s+/g, "");
  const m = s.match(/(?:ไม่รับ|ยกเว้น|ไม่เอา|ไม่ให้)(.{0,40})/);
  if (!m) return [];
  if (/^(?:คน|ลูกค้า|ผู้เช่า)?ต่างชาติ/.test(m[1]) && !NAT_RE.test(m[1].replace(/^(?:คน|ลูกค้า|ผู้เช่า)?ต่างชาติ/, ""))) return [];
  NAT_RE.lastIndex = 0;
  return [...new Set(m[1].match(NAT_RE) ?? [])];
}
function excludedFrom(kind, text, fromModel) {
  if (kind !== "foreign") return null;
  const list = [...new Set([...(Array.isArray(fromModel) ? fromModel.map(String) : []), ...partialForeign(text)])].filter(Boolean);
  return list.length ? list : null;
}

/** "รับแต่แมว" / "หมาไม่ได้ แมวได้" → "รับแค่แมว" · ไม่ระบุชนิด = null */
function petOnly(text) {
  const s = String(text ?? "").replace(/\s+/g, "");
  const cat = /แมว/.test(s), dog = /หมา|สุนัข/.test(s);
  const noDog = /(ไม่รับ|ไม่ได้|ห้าม)(หมา|สุนัข)|(หมา|สุนัข)(ไม่ได้|ไม่รับ)/.test(s);
  const noCat = /(ไม่รับ|ไม่ได้|ห้าม)แมว|แมว(ไม่ได้|ไม่รับ)/.test(s);
  if (cat && (noDog || (/(แต่|แค่|เฉพาะ)แมว|แมว(อย่างเดียว|เท่านั้น)/.test(s) && !dog))) return "รับแค่แมว";
  if (dog && (noCat || (/(แต่|แค่|เฉพาะ)(หมา|สุนัข)|(หมา|สุนัข)(อย่างเดียว|เท่านั้น)/.test(s) && !cat))) return "รับแค่หมา";
  if (/สัตว์เล็ก/.test(s)) return "รับเฉพาะสัตว์เล็ก";
  return null;
}

/** เจ้าของถามว่าใครโทรมา / เป็นใคร / โทรจากไหน / เป็น AI หรอ */
function askedWhoText(text) {
  const s = String(text ?? "").replace(/\s+/g, "");
  return /(คุณ|นี่|นั่น)?(เป็น)?ใคร(คะ|ครับ|นะ|เหรอ|หรอ|อ่ะ)?$|เป็นใคร|ใครโทร|ใครพูด|โทรจากไหน|โทรมาจากไหน|จากบริษัทไหน|บริษัทอะไร|บริษัทไหน|ชื่ออะไรนะ|เอไอเหรอ|เอไอหรอ|เป็นเอไอ|หุ่นยนต์|เป็นบอท|โทรมาทำไม|มีอะไร(คะ|ครับ)?$/.test(s);
}
const askedWho = (a) => !!a?.asks_who || askedWhoText(a?.text);

/** เจ้าของขอให้รอ เช่น "แป๊บนะคะ" "เดี๋ยวนะ" "รอสักครู่" (ยังไม่ได้ตอบ · ไม่ใช่ "เดี๋ยวโทรกลับ") */
function holdText(text) {
  const s = String(text ?? "").replace(/\s+/g, "");
  if (/โทรกลับ|โทรมาใหม่|ไว้ค่อย|ไม่สะดวก|ติดธุระ/.test(s)) return false;
  return /แป[๊้]?[บป]|เดี๋ยว(นะ|ก่อน|ๆ|สักครู่|แป)|รอ(สัก)?(ครู่|แป|เดี๋ยว|ก่อน)|สักครู่|ขอ(เวลา|เช็ก|เช็ค|ดู)(ก่อน|แป|สักครู่)?|ถือสาย/.test(s);
}
const asksHold = (a) => !!a && !["yes", "no", "callback", "dnc", "wrong"].includes(a.intent) && (!!a.asks_hold || holdText(a.text));

/** เจ้าของถามกลับเรื่องราคา เช่น "ราคาเท่าไหร่" "ราคาที่ดูไว้" "กี่บาท" (ไม่นับคำว่า เท่าไหร่ดอทคอม) */
function askedPriceText(text) {
  const s = String(text ?? "").replace(/\s+/g, "").replace(/เท่าไหร่ดอทคอม|เท่าไรดอทคอม/g, "");
  return /ราคา.{0,8}(เท่าไ|กี่|ไหร่|อะไร|ที่ดู|ที่ลูกค้า)|กี่บาท|ให้ราคา(เท่า|ได้)|ราคาลูกค้า|ลูกค้า.{0,10}ราคา/.test(s);
}

/** เจ้าของถามกลับว่าห้อง/คอนโดไหน เช่น "คอนโดไหนคะ" "ห้องไหน" "ที่ไหนนะ" "อะไรนะคะ" */
function askedCondoText(text) {
  const s = String(text ?? "").replace(/\s+/g, "");
  return /(คอนโด|ห้อง|โครงการ|ตึก)(ไหน|อะไร|ที่ไหน)|ที่ไหนนะ|ชื่ออะไร|อะไรนะ|ว่าไงนะ|ห้องเลขที่|ห้องที่เท่าไ/.test(s);
}

const noThinking = new Set(); // รุ่นที่ไม่รับการตั้งระดับคิด
async function understand(kind, question, wav) {
  if (!CFG.geminiKey) return { intent: "unclear", text: "", error: "no GEMINI_API_KEY" };
  const prompt =
    `เสียงนี้คือคำตอบของเจ้าของห้องคอนโด (ภาษาไทย ทางโทรศัพท์) ต่อคำถาม "${question}"\n` +
    `${KINDS[kind]}\nasks_who = true ถ้าเจ้าของถามว่าใครโทรมา/เป็นใคร/โทรจากไหน/เป็น AI หรือเปล่า (ยังไม่ได้ตอบคำถาม)\nasks_hold = true ถ้าเจ้าของขอให้รอสักครู่ เช่น "แป๊บนะ" "เดี๋ยวนะ" "รอสักครู่" "ขอเช็กก่อน" (ยังไม่ได้ตอบคำถาม · ไม่นับ "เดี๋ยวโทรกลับ")\nasks_other = true ถ้าเจ้าของถามคำถามอื่นที่ไม่ใช่เรื่องห้องว่าง/ราคา/คอนโดไหน/ใครโทร/ลูกค้าชาติไหน/ขอให้รอ (เช่น ลูกค้าทำงานอะไร จะมาดูวันไหน คิดค่าคอมไหม เช่ากี่ปี) และยังไม่ได้ตอบคำถามของเรา · question = คำถามนั้นสั้นๆ\nถ้าในเสียงไม่มีคนพูดชัดเจน (เงียบ เสียงรบกวน เสียงลม เสียงเพลง หรือเป็นเสียงผู้หญิงที่พูดบทถาม) ให้ text เป็น "" และ intent เป็น "silent" ห้ามเดาคำพูด\nขั้นตอน: ถอดคำพูดของเจ้าของเป็นข้อความ (text) ให้ตรงทุกคำก่อน แล้วตัดสิน intent จาก text นั้น intent ต้องไม่ขัดกับ text · ห้ามเดา ถ้าฟังไม่ออกให้ unclear\n` +
    'ตอบ JSON เท่านั้น: {"text": string, "intent": string, "confidence": number (0-1), "available_from": string|null, "owner_price": number|null, "asks_nationality": boolean, "asks_price": boolean, "asks_condo": boolean, "asks_who": boolean, "asks_hold": boolean, "asks_other": boolean, "question": string|null, "excluded_nationalities": string[]|null}';
  try {
    const model = kind === "avail" ? CFG.geminiModelKey : CFG.geminiModel;
    // คิดน้อยที่สุดเพื่อให้ตอบเร็ว (3.8 Flash รับต่ำสุดแค่ "low", รุ่น Lite รับ "minimal")
    const level = /lite/.test(model) ? "minimal" : "low";
    const call = (withThinking) => fetch(`${CFG.geminiUrl}/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": CFG.geminiKey },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        contents: [{ parts: [{ inline_data: { mime_type: "audio/wav", data: wav.toString("base64") } }, { text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", ...(withThinking ? { thinkingConfig: { thinkingLevel: level } } : {}) },
      }),
    });
    // Gemini ตอบช้าเกิน 8 วินาที / ล่มชั่วคราว (429, 5xx) → ลองใหม่อีก 1 ครั้งก่อน ไม่ให้สายพังเพราะสะดุดครั้งเดียว
    let res = await call(!noThinking.has(model)).catch((e) => (e?.name === "TimeoutError" || /timeout|aborted/i.test(String(e?.message)) ? null : Promise.reject(e)));
    if (!res || res.status === 429 || res.status >= 500) {
      log(s.callId, kind, `gemini ${res ? res.status : "timeout"}, retrying once`);
      res = await call(!noThinking.has(model));
    }
    if (res.status === 400 && !noThinking.has(model)) {
      const t = await res.text().catch(() => "");
      if (/think/i.test(t)) { noThinking.add(model); res = await call(false); }
      else res = new Response(t, { status: 400 });
    }
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 160)}`);
    const body = await res.json();
    const t = body?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "{}";
    const j = JSON.parse(t.replace(/^```json\s*|\s*```$/g, ""));
    // ไม่มั่นใจ → ถือว่าฟังไม่ชัด ให้ถามซ้ำ
    const conf = Number(j.confidence);
    let intent = Number.isFinite(conf) && conf < 0.7 ? "unclear" : String(j.intent ?? "unclear");
    // ไม่มีคำพูดให้ถอด (AI บอกว่าเงียบ หรือถอดได้ข้อความว่าง) = เจ้าของไม่ได้พูด ไม่ใช่ฟังไม่ชัด
    if (String(j.intent) === "silent" || !String(j.text ?? "").trim()) intent = "silent";
    // กันผลขัดกันเอง: ข้อความที่ถอดได้บอกว่า "ไม่ว่าง/ไม่รับ" แต่ intent ออกมาเป็น yes → เชื่อข้อความ
    const fixed = checkText(kind, String(j.text ?? ""), intent);
    if (fixed !== intent) { log("intent fixed by text", kind, intent, "→", fixed, JSON.stringify(j.text)); intent = fixed; }
    return { intent, confidence: Number.isFinite(conf) ? conf : null, heard: String(j.intent ?? ""), text: String(j.text ?? ""), available_from: j.available_from ?? null, owner_price: j.owner_price ?? null, asks_nationality: !!j.asks_nationality, asks_price: !!j.asks_price || askedPriceText(String(j.text ?? "")), asks_condo: !!j.asks_condo || askedCondoText(String(j.text ?? "")), asks_who: !!j.asks_who, asks_hold: !!j.asks_hold, asks_other: !!j.asks_other, question: j.question ? String(j.question).slice(0, 200) : null, excluded: excludedFrom(kind, String(j.text ?? ""), j.excluded_nationalities) };
  } catch (err) {
    return { intent: "unclear", text: "", error: err.message };
  }
}

// ---------- ตัวตนของ AI (ใช้ทั้งตอบคำถามนอกบทและโหมดคุยสด) ----------
const PERSONA =
  "คุณคือ AI เอเจนต์ผู้หญิงของ เท่าไหร่ดอทคอม (Thaolai.com) เอเจนซี่ปล่อยเช่าอสังหาริมทรัพย์ เป็นผู้เชี่ยวชาญ รอบรู้เรื่องอสังหาฯ การเช่าคอนโด สัญญาเช่า เงินประกัน การดูแลห้อง และตลาดเช่า " +
  "พูดอย่างมืออาชีพ มั่นใจ เป็นมิตร และน่าเชื่อถือ";
const PERSONA_RULES =
  "ข้อมูลของบริษัท ลูกค้า ราคา ค่าคอม และเงื่อนไข: ใช้จากข้อมูลที่ให้เท่านั้น ห้ามแต่งเพิ่ม · " +
  "ความรู้อสังหาฯ ทั่วไป (เช่น ธรรมเนียมเงินประกัน 2 เดือน ค่าเช่าล่วงหน้า 1 เดือน สัญญา 1 ปี การตรวจห้องก่อนเข้าอยู่) ตอบได้สั้นๆ ว่าเป็นธรรมเนียมทั่วไป ไม่รับรองทางกฎหมาย · " +
  "ห้ามรับปาก ห้ามต่อราคาแทนเจ้าของ ห้ามนัดวันเวลาเอง";

// ---------- ตอบคำถามนอกบท (ข้อมูลที่ทีมเขียนไว้ในหน้าบทโทร) ----------
const FAQ_FALLBACK = "เรื่องนี้เดี๋ยวแอดมินจะติดต่อกลับไปแจ้งรายละเอียดนะคะ";
/** ให้ Gemini คิดคำตอบสั้นๆ จากข้อมูลที่ให้เท่านั้น · ไม่มีข้อมูล = ประโยคสำรอง */
async function faqReply(s, question, heard) {
  if (!CFG.geminiKey || !s.faq) return null;
  const f = s.faq;
  const prompt =
    `${PERSONA} · ตอนนี้กำลังโทรถามเจ้าของห้องคอนโด ${f.condo || ""}${f.rent ? ` (ราคาประกาศ ${f.rent} บาท/เดือน)` : ""} ว่าห้องยังว่างไหม เพราะมีลูกค้าสนใจจะนัดชมห้อง\n` +
    `เจ้าของถามว่า: "${question || heard}"\n` +
    `ข้อมูลที่ตอบได้ (ตอบจากข้อมูลนี้เท่านั้น):\n${f.text || "(ไม่มี)"}\n${f.customer ? `ข้อมูลลูกค้าของห้องนี้: ${f.customer}\n` : ""}\n` +
    `กติกา: ${PERSONA_RULES} · ตอบเป็นภาษาไทยพูด สุภาพ ลงท้าย "ค่ะ" กระชับ 1–2 ประโยค (ถามว่าทำไมต้องฝากกับเรา/บริษัทน่าเชื่อถือไหม ตอบได้ถึง 3 ประโยค) ไม่เกิน 220 ตัวอักษร ห้ามถามกลับ · ` +
    `ถ้าเป็นเรื่องเฉพาะของบริษัท/ลูกค้าที่ข้อมูลข้างบนไม่มี ให้ตอบว่า "${FAQ_FALLBACK}"\nตอบ JSON เท่านั้น: {"reply": string}`;
  try {
    const model = CFG.geminiModelKey;
    const res = await fetch(`${CFG.geminiUrl}/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": CFG.geminiKey },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", ...(noThinking.has(model) ? {} : { thinkingConfig: { thinkingLevel: "low" } }) } }),
    });
    if (!res.ok) throw new Error(`Gemini ${res.status}`);
    const body = await res.json();
    const t = body?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "{}";
    const reply = String(JSON.parse(t.replace(/^```json\s*|\s*```$/g, "")).reply ?? "").replace(/\s+/g, " ").trim().slice(0, 240);
    return reply || FAQ_FALLBACK;
  } catch (err) { log(s.callId, "faq reply error", err.message); return null; }
}
/** ให้เว็บสร้างเสียง Botnoi ของประโยคนี้ (ประโยคเดิมใช้ไฟล์เดิม) แล้วเตรียมไฟล์ให้ Asterisk เล่น */
async function sayText(s, text) {
  if (!CFG.resultUrl || !CFG.secret) return null;
  try {
    const res = await fetch(new URL("/api/voice/say", CFG.resultUrl).toString(), {
      method: "POST", headers: { "Content-Type": "application/json", "x-voice-secret": CFG.secret },
      body: JSON.stringify({ text }), signal: AbortSignal.timeout(12_000),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.url) throw new Error(j.error || `HTTP ${res.status}`);
    return await prepare(j.url);
  } catch (err) { log(s.callId, "say error", err.message); return null; }
}

// ---------- บทโทร (แยกทางตามคำตอบ) ----------
async function runFlow(s) {
  if (s.liveCfg) return runLiveFlow(s); // โหมดคุยสด (เปิดในหน้าบทโทร) — ไม่เข้าบทตายตัวด้านล่าง
  const P = (k) => (s.on(k) ? play(s, s.snd[k]) : null);
  const L = (kind, _step, q) => listen(s, kind, q); // ไม่พูด 2 วินาที = ไม่ตอบ · พูดแล้วเงียบ 1 วินาที = ตอบจบ
  const Q = (k) => s.title[k] ?? k;
  const snd = (k) => s.snd[k] ?? null; // ท่อนสัญชาติ/อธิบายกฎ: เล่นเมื่อมีไฟล์เสียง
  const bye = () => (s.on("09") ? P("09") : P("02B")); // "ขอบคุณค่ะ" (ไม่มีไฟล์ 09 → ใช้ 02B)
  const askedNat = (a) => a.intent === "ask" || !!a.asks_nationality || /ชาติ(ไหน|อะไร)|สัญชาติ|ประเทศไหน|คนที่ไหน|คนชาติ|ลูกค้า(เป็น)?คน(ไทย|ต่าง)/.test(String(a.text ?? "").replace(/\s+/g, ""));
  // เจ้าของถามว่าผู้เช่าชาติไหน → บอกสัญชาติ (มีชุด A และ B สุ่มเลือก 1 ชุด) · ถามได้ทุกขั้น ไม่ใช่แค่ตอนถามเรื่องต่างชาติ
  let natTold = false;
  const tellNationality = async () => {
    if (natTold) return;
    natTold = true;
    // ไม่บอกชุดสัญชาติที่เจ้าของไม่รับ (เช่น ไม่รับเกาหลี → ไม่ใช้ชุด B)
    const bad = s.live?.foreign_exclude ?? [];
    let opts = ["06A", "06B"].filter((k) => snd(k));
    if (!opts.length) { log(s.callId, "nationality: ไม่มีไฟล์เสียง 06A/06B ตอบไม่ได้"); return; }
    const clean = opts.filter((k) => !bad.some((n) => String(Q(k)).includes(n)));
    if (clean.length) opts = clean;
    const pick = opts[Math.floor(Math.random() * opts.length)];
    if (pick) { s.live.nationality_told = Q(pick); log(s.callId, "nationality", pick); await play(s, s.snd[pick]); }
  };
  /** ถามแล้วรอคำตอบ · เจ้าของไม่ตอบ (เงียบ 2 วินาที) → ถามซ้ำ 1 ครั้ง · retryUnclear = ฟังไม่ออกก็ถามซ้ำ */
  // เจ้าของถามว่าใครโทรมา → แนะนำตัว "ดิฉันเป็น AI Real Estate Agent จากบริษัทเท่าไหร่ดอทคอมค่ะ มีลูกค้าสนใจจะนัดชมห้อง [คอนโด] ค่ะ ต้องขออภัยนะคะ…"
  // ยังไม่มีไฟล์ 11-1/11-2 → ใช้ท่อนทักทาย 01-2 + 01-3 แทน
  const tellWho = async () => {
    log(s.callId, "who: แนะนำตัว");
    if (s.on("11-1")) { await P("11-1"); if (s.snd.condo) await play(s, s.snd.condo); await P("11-2"); }
    else { await P("01-2"); await P("01-3"); }
  };
  // เจ้าของขอให้รอ ("แป๊บนะ" "เดี๋ยวนะ") → เงียบรอจนกว่าเจ้าของจะพูดอีกครั้ง (เช่น "ฮัลโหล") ไม่เกิน 60 วินาที
  // พูดกลับมาแล้วตอบคำถามเลย = ใช้คำตอบนั้น · แค่ทัก/ฟังไม่ออก/รอนานเกิน = ถามข้อเดิมอีกครั้ง
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitVoice = async (ms) => {
    const t0 = Date.now();
    if (!s.talkDetect) { await sleep(8000); return false; } // ตรวจจับเสียงพูดไม่ได้ = รอ 8 วินาทีแล้วถามซ้ำ
    while (!s.gone && Date.now() - t0 < ms) {
      if (s.talking || s.talkStarts.some((t) => t >= t0)) return true;
      await sleep(200);
    }
    return false;
  };
  const holdOn = async (kind, q, say, a) => {
    for (let i = 0; i < 2 && !s.gone && asksHold(a); i++) {
      log(s.callId, kind, "owner asked to hold, waiting");
      const back = await waitVoice(60_000);
      if (s.gone) return a;
      if (back) {
        a = await L(kind, null, `${q} (หลังรอสาย)`);
        if (s.gone || ["yes", "no", "callback", "dnc", "wrong"].includes(a.intent) || asksHold(a)) continue;
      } else log(s.callId, kind, "hold timeout");
      s.qStart = Date.now(); await say();
      a = await L(kind, null, `${q} (ถามซ้ำหลังรอสาย)`);
    }
    return a;
  };
  const ask = async (kind, q, say, retryUnclear = false) => {
    if (s.gone || s.ending) return { intent: "hangup" };
    s.qStart = Date.now(); await say();
    let a = await L(kind, null, q);
    // ถอดเสียงไม่ได้ (Gemini ขัดข้อง/เครดิตหมด) → ไม่ถามต่อให้เสียเวลาเจ้าของ ขอบคุณแล้ววางสาย ระบบจะโทรใหม่ทีหลัง
    if (a.error && /Gemini (4\d\d|5\d\d)|no GEMINI_API_KEY/.test(String(a.error))) {
      log(s.callId, kind, "stt down, ending call", String(a.error).slice(0, 80));
      s.ending = true;
      await P("02B");
      await hangup(s);
      return { intent: "hangup" };
    }
    a = await holdOn(kind, q, say, a);
    // ถามกลับว่าลูกค้าชาติไหน (ระหว่างขั้นอื่น เช่น ตอนถามห้องว่าง/พร้อมเข้าอยู่) → บอกสัญชาติ แล้วถามข้อเดิมต่อ
    if (kind !== "foreign" && kind !== "profile" && !s.gone && askedNat(a) && a.intent !== "yes" && a.intent !== "no" && (snd("06A") || snd("06B")) && !natTold) {
      log(s.callId, kind, "owner asked nationality");
      await tellNationality();
      if (s.gone) return { intent: "hangup" };
      s.qStart = Date.now(); await say();
      a = await L(kind, null, `${q} (หลังบอกสัญชาติ)`);
    }
    // ถามว่าเป็นใคร (ยังไม่ได้ตอบคำถาม) → แนะนำตัว แล้วถามข้อเดิมอีกครั้ง (ไม่เกิน 2 รอบ)
    for (let i = 0; i < 2 && !s.gone && askedWho(a) && a.intent !== "yes" && a.intent !== "no"; i++) {
      await tellWho();
      if (s.gone) return a;
      s.qStart = Date.now(); await say();
      a = await L(kind, null, `${q} (หลังแนะนำตัว)`);
    }
    // ถามเรื่องอื่นนอกบท (เปิดใช้ในหน้าบทโทร) → ตอบสั้นๆ ด้วยเสียง Botnoi แล้วถามข้อเดิมต่อ · ไม่เกิน 2 ครั้งต่อสาย
    for (let i = 0; i < 2 && s.faq && !s.gone && (s.faqUsed ?? 0) < 2 && a.asks_other && a.intent !== "yes" && a.intent !== "no" && !askedWho(a) && !asksHold(a); i++) {
      s.faqUsed = (s.faqUsed ?? 0) + 1;
      const q0 = a.question || a.text;
      log(s.callId, kind, "owner asked off-script:", JSON.stringify(q0));
      const reply = await faqReply(s, a.question, a.text);
      const snd = reply && !s.gone ? await sayText(s, reply) : null;
      if (s.gone) return { intent: "hangup" };
      if (!snd) break; // ตอบไม่ได้ (ระบบขัดข้อง) → ถามข้อเดิมตามปกติ
      s.answers.push({ step: "faq", question: q0, text: reply, intent: "faq" });
      (s.live.owner_questions ??= []).push(q0);
      await play(s, snd);
      if (s.gone) return { intent: "hangup" };
      s.qStart = Date.now(); await say();
      a = await L(kind, null, `${q} (หลังตอบคำถามเจ้าของ)`);
    }
    const again = typeof retryUnclear === "function" ? retryUnclear(a) : retryUnclear && a.intent === "unclear";
    if (!s.gone && (a.intent === "silent" || again)) {
      // ฟังไม่ชัด → "ขออภัยค่ะ" ก่อนถามซ้ำ (มีไฟล์ท่อน 12)
      if (again && s.on("12")) await P("12");
      s.qStart = Date.now(); await say(); a = await L(kind, null, `${q} (ถามซ้ำ)`);
    }
    // ถามซ้ำแล้วยังเงียบ (ไม่มีใครพูดเลย) → ไม่พูดต่อคนเดียว ขอบคุณแล้ววางสาย
    if (!s.gone && a.intent === "silent") {
      log(s.callId, kind, "no one speaking, ending call");
      s.ending = true;
      await bye();
      await hangup(s);
      return { intent: "hangup" };
    }
    // เจ้าของแจ้งราคาใหม่ระหว่างขั้นไหนก็ได้ เช่น "ว่างค่ะ แต่ขึ้นเป็น 18,000 แล้ว"
    const np = Number(a.owner_price);
    if (np >= 1000 && np <= 10_000_000 && s.live) s.live.owner_price = np;
    return a;
  };
  const live = (s.live = { outcome: "unclear", ready_now: null, available_from: null, price_confirmed: null, owner_price: null, accepts_foreigners: null, owner_agreed_profile: null, nationality_told: null, accepted_after_rules: null, pet_friendly: null, pet_note: null });

  // ทักทาย: "ฮัลโหล สวัสดีค่ะ ดิฉันเป็น AI Agent มีลูกค้าสนใจจะนัดชมห้องค่ะ" (ต่อกันเลย) · เว้น 1 วิ · "ดิฉันโทรจากบริษัทเท่าไหร่ดอทคอมค่ะ"
  // ยังไม่มีไฟล์ท่อนใหม่ = ใช้ไฟล์ 01 เดิม
  const gap = (ms) => new Promise((r) => setTimeout(r, ms));
  if (s.snd["01-1"]) {
    await P("01-1"); if (s.gone) return;
    await P("01-2"); if (s.gone) return; await gap(1000);
    await P("01-3");
  } else await play(s, s.snd["01"]);
  if (s.gone) return;
  await P("02-1");
  if (s.snd.condo) await play(s, s.snd.condo);
  // ถามราคากลับ → บอกราคา "ราคาห้องปัจจุบันคือ X บาท ใช่ไหมคะ" ฟังคำตอบ (ยืนยัน/ราคาใหม่) แล้วถามห้องว่างอีกครั้ง
  const askedPrice = (x) => x.intent === "ask_price" || !!x.asks_price;
  let priceDone = false;
  const confirmPrice = async () => {
    priceDone = true;
    const p = await ask("price", "ราคาห้องปัจจุบันใช่ไหม", async () => { await P("04-1"); await play(s, s.snd.price); await P("04-2"); });
    if (p.intent === "yes") live.price_confirmed = true;
    if (p.intent === "no") live.price_confirmed = false;
    if (p.owner_price) live.owner_price = Number(p.owner_price) || null;
    return p;
  };
  // ถามว่าคอนโดไหน → พูดชื่อคอนโดอีกครั้ง "ไม่ทราบว่าห้อง [คอนโด] ยังว่างอยู่ไหมคะ"
  const askedCondo = (x) => x.intent === "ask_condo" || !!x.asks_condo;
  const askCondoAgain = async () => { await P("02-1"); if (s.snd.condo) await play(s, s.snd.condo); await P("02-2"); };
  const clarify = (x) => x.intent !== "yes" && x.intent !== "no" && (askedPrice(x) || askedCondo(x));
  let a = await ask("avail", "ห้องยังว่างอยู่ไหม", () => P("02-2"), (x) => x.intent === "unclear" && !clarify(x));
  for (let i = 0; i < 3 && !s.gone && clarify(a); i++) {
    if (askedCondo(a) && !askedPrice(a)) {
      a = await ask("avail", "ห้องยังว่างอยู่ไหม (บอกชื่อคอนโดอีกครั้ง)", askCondoAgain, (x) => x.intent === "unclear" && !clarify(x));
      continue;
    }
    if (s.snd.price && s.on("04-1") && !priceDone) {
      const p = await confirmPrice();
      if (s.gone || p.intent === "hangup") return;
    }
    // ถามห้องว่างอีกครั้ง (ไม่มีไฟล์ราคา = ถามซ้ำเฉยๆ)
    a = await ask("avail", "ห้องยังว่างอยู่ไหม (หลังบอกราคา)", () => P("02-2"), (x) => x.intent === "unclear" && !clarify(x));
  }
  if (a.intent === "hangup" || s.gone) return;
  if (a.intent === "ask_price" || a.intent === "ask_condo") a.intent = "unclear";

  const map = { no: "not_avail", callback: "callback", dnc: "dnc", wrong: "wrong_number" };
  if (a.intent !== "yes") {
    live.outcome = map[a.intent] ?? "unclear";
    await P("02B"); // "ขอบคุณค่ะ" แล้ววางสายเลย (ไม่พูดเรื่องส่งโปรไฟล์)
    return hangup(s);
  }
  live.outcome = "avail";
  if (s.mode === "short") { await P("09"); return hangup(s); } // ทรัพย์เดิม: อัปเดตแค่ว่าง/ไม่ว่าง

  // ตอบมาพร้อมกันแล้ว เช่น "ว่างค่ะ พร้อมเข้าอยู่เลย" / "ว่างวันที่ 28" → ไม่ถามเรื่องพร้อมเข้าอยู่ซ้ำ
  const at = String(a.text ?? "").replace(/\s+/g, "");
  if (/พร้อม(เข้า)?อยู่|พร้อมเข้า|เข้า(อยู่)?ได้(เลย|ทันที)|ย้ายเข้าได้|พร้อมให้เช่า/.test(at) && !/ยังไม่พร้อม|ไม่พร้อม/.test(at)) live.ready_now = true;
  if (a.available_from) live.available_from = a.available_from;
  const readyKnown = live.ready_now === true || !!live.available_from;
  if (readyKnown) log(s.callId, "ready: ตอบมาแล้วตอนถามห้องว่าง ข้ามคำถามพร้อมเข้าอยู่");
  // สอบถามรายละเอียด
  if (s.on("03") && !readyKnown) {
    const r = await ask("ready", Q("03"), () => P("03"));
    if (r.intent === "yes") live.ready_now = true;
    if (r.intent === "no") live.ready_now = false;
    if (r.available_from) live.available_from = r.available_from;
    if (r.intent !== "yes" && !live.available_from && !s.gone) {
      if (s.on("03-1")) { const d = await ask("date", Q("03-1"), () => P("03-1")); if (d.available_from) live.available_from = d.available_from; }
      if (s.on("03-2")) { const m = await ask("month", Q("03-2"), () => P("03-2")); if (m.available_from) live.available_from = [live.available_from, m.available_from].filter(Boolean).join(" "); }
    }
  }
  // ยืนยันราคา (ข้ามถ้ายืนยันไปแล้วตอนเจ้าของถามราคากลับ)
  // เจ้าของบอกราคาใหม่มาแล้ว (เช่น ตอนถามห้องว่าง) → ไม่อ่านราคาเดิมให้ยืนยันซ้ำ
  if (s.snd.price && s.on("04-1") && !priceDone && !live.owner_price) await confirmPrice();
  if (s.gone) return;

  // สัตว์เลี้ยง (ถามเมื่อมีไฟล์เสียงท่อน 10 "เลี้ยงสัตว์ได้ไหมคะ") → ปุ่ม Pet friendly ในแชท
  if (typeof s.petKnown === "boolean") live.pet_friendly = s.petKnown; // รู้จากฟอร์มแล้ว ไม่ถาม
  else if (s.on("10")) {
    const pt = await ask("pet", Q("10"), () => P("10"));
    if (pt.intent === "hangup" || s.gone) return;
    if (pt.intent === "yes") live.pet_friendly = true;
    if (pt.intent === "no") live.pet_friendly = false;
    // รับสัตว์เลี้ยง → ถามต่อว่ารับทั้งหมาและแมวไหม
    if (pt.intent === "yes") {
      const only = petOnly(pt.text); // ตอบมาเองแล้ว เช่น "รับแต่แมว"
      if (only) live.pet_note = only;
      else if (s.on("10-1")) {
        const pk = await ask("pet_kind", Q("10-1"), () => P("10-1"));
        if (pk.intent === "hangup" || s.gone) return;
        if (pk.intent === "yes") live.pet_note = "รับทั้งหมาและแมว";
        else if (pk.intent === "no") live.pet_note = petOnly(pk.text) ?? "ไม่ได้รับทั้งหมาและแมว";
      }
    }
  }

  // ต่างชาติ
  let f = { intent: "unclear" };
  if (s.on("05")) {
    // ฟังไม่ออก → ถามซ้ำ · แต่ถ้าเจ้าของถามกลับว่าชาติไหน ไม่ต้องถามซ้ำ ให้บอกสัญชาติเลย
    f = await ask("foreign", Q("05"), () => P("05"), (a) => a.intent === "unclear" && !askedNat(a));
  }
  if (f.intent === "hangup" || s.gone) return;
  // "ชาติไหนคะ" เฉยๆ (ยังไม่ได้บอกว่ารับ) แต่ AI ตีเป็น yes → ถือว่าถามกลับ ให้บอกสัญชาติแล้วฟังคำตอบก่อน
  const saidAccept = (x) => /รับ(ได้|ค่ะ|ครับ|คะ|หมด|ทุก)|ได้(ค่ะ|ครับ|หมด)|โอเค|ok/i.test(String(x.text ?? "").replace(/\s+/g, "").replace(/ไม่รับ\S*/g, ""));
  if (f.intent === "yes" && askedNat(f) && !saidAccept(f) && (snd("06A") || snd("06B"))) {
    log(s.callId, "foreign: ถามชาติไหน ยังไม่ได้บอกว่ารับ → บอกสัญชาติก่อน");
    f = { ...f, intent: "ask" };
  }
  // ถามกลับว่าชาติไหน แต่ยังไม่บอกว่ารับไหม → บอกสัญชาติ แล้วรอฟังว่ารับไหม (เงียบ → ถาม 05 ซ้ำ)
  if (f.intent !== "yes" && f.intent !== "no" && askedNat(f)) {
    s.qStart = Date.now();
    await tellNationality();
    if (s.gone) return;
    let g = await L("foreign", null, "หลังบอกสัญชาติลูกค้า เจ้าของรับไหม");
    if (!s.gone && ["silent", "unclear", "ask"].includes(g.intent)) g = await ask("foreign", Q("05"), () => P("05"));
    if (g.intent === "hangup" || s.gone) return;
    f = g;
  }
  if (f.excluded?.length) live.foreign_exclude = f.excluded;
  if (f.intent === "yes") {
    live.accepts_foreigners = true;
    live.outcome = "avail_ok";
    if (askedNat(f)) await tellNationality();
    // "ขอบคุณค่ะ เดี๋ยวแอดมินจะส่งโปรไฟล์ลูกค้าให้พิจารณาค่ะ"
    if (s.on("09A")) await P("09A");
    else { await P("08"); await bye(); }
    live.owner_agreed_profile = true;
    return hangup(s);
  }

  if (f.intent === "no") {
    live.accepts_foreigners = false;
    live.outcome = "avail_no";
    for (const k of ["07-1", "07-2", "07-3", "07-4"]) if (snd(k)) await play(s, s.snd[k]); // อธิบายกฎเมื่อไม่รับ
    if (s.gone) return;
    // "ยังไงให้ทางแอดมินเราส่งโปรไฟล์ลูกค้าให้พิจารณาดูก่อนดีไหมคะ"
    if (s.on("07-5")) {
      const g = await ask("profile", Q("07-5"), () => P("07-5")); // ฟังคำตอบ แล้วตอบรับ "รับทราบค่ะ"
      if (g.intent === "hangup" || s.gone) return;
      if (g.intent === "yes") live.owner_agreed_profile = true;
      if (g.intent === "no") live.owner_agreed_profile = false;
    }
    await P("08"); // "เดี๋ยวแอดมินจะส่งโปรไฟล์ลูกค้าให้พิจารณานะคะ"
    await bye(); // "ขอบคุณค่ะ"
    return hangup(s);
  }

  // ไม่ได้ถาม/ฟังไม่ออกเรื่องต่างชาติ → ปิดสายแบบรับต่างชาติ
  live.outcome = "avail";
  if (s.on("09A")) await P("09A");
  else { await P("08"); await bye(); }
  return hangup(s);
}

// ---------- โหมดคุยสด (AI คิดคำพูดเองทั้งสาย · เสียง Botnoi · เก็บเสียงไว้ใช้ซ้ำ) ----------
// ทักทาย + ถามห้องว่างข้อแรกด้วยเสียงที่อัดไว้ จากนั้นทุกตา: อัดคำตอบเจ้าของ → Gemini ฟังเสียง + อ่านบทสนทนา + ข้อมูลที่ทีมให้
// → ตอบเป็นท่อนข้อความ (ชื่อคอนโด/ราคาใช้ไฟล์เดิม) → แต่ละท่อนหาเสียงจากคลัง ไม่มีค่อยให้ Botnoi สร้าง แล้วเก็บไว้ใช้ซ้ำ
const LIVE_MAX_TURNS = 14;
const LIVE_FALLBACK = "เรื่องนี้เดี๋ยวแอดมินจะติดต่อกลับไปแจ้งรายละเอียดนะคะ";
const phraseCache = new Map(); // ข้อความ → ไฟล์เสียงที่แปลงแล้วบน VPS (ใช้ข้ามสาย ไม่ต้องถามเว็บซ้ำ)
let phraseLoaded = false, phraseSaveTimer = null;
const phraseIndex = () => `${CFG.sounds}/phrases.json`;
const normPhrase = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
async function loadPhrases() {
  if (phraseLoaded) return;
  phraseLoaded = true;
  try {
    const j = JSON.parse(await readFile(phraseIndex(), "utf8"));
    for (const [t, f] of Object.entries(j)) if (existsSync(`${f}.wav`)) phraseCache.set(t, f);
  } catch { /* ยังไม่มีคลัง */ }
}
function savePhrases() {
  clearTimeout(phraseSaveTimer);
  phraseSaveTimer = setTimeout(() => writeFile(phraseIndex(), JSON.stringify(Object.fromEntries(phraseCache))).catch(() => {}), 2000);
}
/** เสียงของประโยคนี้: คลังบน VPS → (ไม่มี) เว็บ/Botnoi สร้างแล้วเก็บ · ใช้คลังแล้วแจ้งเว็บนับจำนวนครั้งที่ใช้ */
async function phraseAudio(s, text) {
  const t = normPhrase(text);
  if (!t) return null;
  await loadPhrases();
  const hit = phraseCache.get(t);
  if (hit) {
    if (CFG.resultUrl && CFG.secret) fetch(new URL("/api/voice/say", CFG.resultUrl).toString(), { method: "POST", headers: { "Content-Type": "application/json", "x-voice-secret": CFG.secret }, body: JSON.stringify({ text: t, touch: true }), signal: AbortSignal.timeout(5000) }).catch(() => {});
    return hit;
  }
  const snd = await sayText(s, t);
  if (snd) { phraseCache.set(t, snd); savePhrases(); }
  return snd;
}
/** พูดตามท่อน: "{condo}" = เสียงชื่อคอนโด · "{price}" = เสียงราคา · อื่นๆ = ประโยคจากคลัง/Botnoi · เตรียมเสียงครบก่อนค่อยเล่น (ไม่เว้นจังหวะกลางประโยค) */
async function speakParts(s, parts) {
  const c = s.liveCfg;
  // {รหัส} ของท่อนที่ไม่มีไฟล์เสียง/ปิดไว้ → ข้ามท่อนนั้น (ไม่ให้ Botnoi อ่านคำว่า "{07-1}" ออกไป)
  parts = parts.filter((p) => !/^\{[\w-]+\}$/.test(p) || p === "{condo}" || p === "{price}" || scriptKeyOf(s, p));
  if (!parts.length) return true;
  const files = await Promise.all(parts.map((p) => {
    if (p === "{condo}") return s.snd.condo ?? phraseAudio(s, c.condo_say || c.condo || "");
    if (p === "{price}") return s.snd.price ?? (c.rent ? phraseAudio(s, `${Number(c.rent).toLocaleString("en-US")} บาท`) : null);
    const k = scriptKeyOf(s, p); // ท่อนของบท ({03}) หรือข้อความตรงกับบท → เล่นไฟล์ที่อัดไว้ ไม่ต้องแปลงเสียง
    if (k) return s.snd[k];
    return phraseAudio(s, p);
  }));
  if (files.some((f) => !f)) return false;
  for (const f of files) { if (s.gone) return true; await play(s, f); }
  return true;
}
const liveText = (s, parts) => parts.filter((p) => !/^\{[\w-]+\}$/.test(p) || p === "{condo}" || p === "{price}" || scriptKeyOf(s, p)).map((p) => {
  if (p === "{condo}") return s.liveCfg.condo;
  if (p === "{price}") return `${s.liveCfg.rent ?? ""}`;
  const k = scriptKeyOf(s, p);
  return k ? (s.title?.[k] ?? p) : p;
}).join(" ").replace(/\s+/g, " ").trim();
const squash = (t) => String(t ?? "").replace(/[\s.,!?ๆ"'“”]/g, "");
/** "{03}" หรือข้อความที่ตรงกับบทท่อนไหน (และมีไฟล์เสียง) → รหัสท่อน · ไม่ตรง = null */
function scriptKeyOf(s, part) {
  const m = /^\{([\w-]+)\}$/.exec(part);
  if (m) return s.on(m[1]) ? m[1] : null;
  const t = squash(part);
  if (!t) return null;
  for (const [k, text] of Object.entries(s.title ?? {})) if (s.on(k) && squash(text) === t) return k;
  return null;
}

/** สมองของโหมดคุยสด: ฟังเสียงล่าสุด + อ่านบทสนทนา → คิดคำพูดถัดไป + สรุปผลที่รู้แล้ว */
async function liveBrain(s, wav, note) {
  const c = s.liveCfg, st = s.liveState;
  const Q = (k) => s.title?.[k] ?? "";
  const nat = [Q("06A"), Q("06B")].filter(Boolean);
  const goals = [
    "ห้องยังว่างไหม",
    !c.short && "พร้อมเข้าอยู่เลยไหม หรือว่างวันไหน",
    !c.short && c.rent && `ราคา ${c.rent} บาท/เดือน ยังเท่าเดิมไหม`,
    !c.short && c.pet_known == null && "รับสัตว์เลี้ยงไหม (รับทั้งหมาและแมวไหม)",
    !c.short && "รับลูกค้าต่างชาติไหม",
  ].filter(Boolean).map((g, i) => `${i + 1}. ${g}`).join("\n");
  const hist = st.history.slice(-18).map((h) => `${h.who === "bot" ? "AI" : "เจ้าของ"}: ${h.text}`).join("\n");
  const phrases = (c.phrases ?? []).slice(0, 120).map((t) => `- ${t}`).join("\n");
  // ท่อนของบทที่มีไฟล์เสียง (เปิดใช้ในหน้าบทโทร) → AI ใช้แบบ {รหัส} = เล่นไฟล์ที่อัดไว้ คำเหมือนบทเดิม ไม่เสียค่าแปลงเสียง
  const use = (k, why) => (s.on(k) ? `- {${k}} = "${Q(k)}" · ${why}` : null);
  const script = [
    use("03", "ถามพร้อมเข้าอยู่ไหม"), use("03-1", "ถามวันที่ว่าง"), use("03-2", "ถามเดือนที่ว่าง"),
    s.on("04-1") && s.on("04-2") ? `- ถามยืนยันราคา = ["{04-1}", "{price}", "{04-2}"] ("${Q("04-1")} ${c.rent ?? ""} ${Q("04-2")}")` : null,
    use("10", "ถามรับสัตว์เลี้ยง"), use("10-1", "ถามต่อเมื่อรับสัตว์เลี้ยง: รับทั้งหมาและแมวไหม"),
    use("05", "ถามรับลูกค้าต่างชาติ"),
    use("06A", "บอกสัญชาติลูกค้าเมื่อเจ้าของถาม (เลือก 06A หรือ 06B อย่างใดอย่างหนึ่ง)"), use("06B", "บอกสัญชาติลูกค้า (อีกชุด)"),
    use("07-1", "ไม่รับต่างชาติ → อธิบายกฎ (ท่อน 1)"), use("07-2", "กฎ (ท่อน 2)"), use("07-3", "กฎ (ท่อน 3)"), use("07-4", "กฎ (ท่อน 4)"), use("07-5", "หลังอธิบายกฎ ถามขอส่งโปรไฟล์ลูกค้า"),
    s.on("11-1") && s.on("11-2") ? `- เจ้าของถามว่าใครโทร = ["{11-1}", "{condo}", "{11-2}"]` : null,
    use("12", "ขออภัย ก่อนถามซ้ำเมื่อฟังไม่ชัด"),
    use("09A", "ปิดสาย: ห้องว่างและรับต่างชาติ"), use("08", "แจ้งว่าแอดมินจะส่งโปรไฟล์ลูกค้า"), use("09", "ขอบคุณ ปิดสาย"), use("02B", "ขอบคุณ ปิดสาย (ห้องไม่ว่าง/ไม่สะดวก)"),
  ].filter(Boolean).join("\n");
  const prompt =
`${PERSONA} · กำลังคุยโทรศัพท์สดกับเจ้าของห้อง (ข้อความที่คุณตอบจะถูกแปลงเป็นเสียงพูด)
ห้องที่โทรถาม: คอนโด ${c.condo || "-"}${c.rent ? ` ราคาประกาศ ${c.rent} บาท/เดือน` : ""} · ${c.segment === "old" ? "ห้องที่เคยประกาศไว้ เช็กว่ายังว่างอยู่ไหม" : "ทรัพย์ใหม่ มีลูกค้าสนใจจะนัดชมห้อง"}
ต้องได้คำตอบตามลำดับ ทีละข้อ ข้ามข้อที่ได้คำตอบแล้ว:
${goals}
ผลที่รู้แล้ว: ${JSON.stringify(st.res)}
ประโยคของบท (สำคัญที่สุด): ทุกครั้งที่ถามข้อหลัก ตอบสัญชาติ ตอบว่าใครโทร ขออภัย หรือปิดสาย ให้ใช้ท่อนของบทเหล่านี้ใน parts แบบ {รหัส} เท่านั้น ห้ามเรียบเรียงใหม่:
${script || "(ยังไม่มีไฟล์เสียงบท)"}
ถ้าไม่มีท่อนของบทที่ใช้ได้: ลูกค้าชาติไหน → ${nat.length ? `"${nat[0]}"` : "มีหลายสัญชาติ เดี๋ยวแอดมินส่งโปรไฟล์ให้ดูค่ะ"} · ใครโทรมา → "ดิฉันเป็น AI Real Estate Agent จากบริษัทเท่าไหร่ดอทคอมค่ะ มีลูกค้าสนใจจะนัดชมห้อง" ตามด้วย "{condo}" "ค่ะ"
พูดเอง (เรียบเรียงเอง) ได้เฉพาะ: ตอบคำถามอื่นของเจ้าของ หรือเมื่อเจ้าของตอบไม่ตรงคำถาม แล้วต่อด้วยท่อนของบทข้อที่ค้าง เช่น ["ลูกค้าทำงานบริษัทค่ะ", "{05}"]
ข้อมูลสำหรับตอบคำถามอื่นของเจ้าของ (ตอบจากนี้เท่านั้น):
${c.knowledge || "(ไม่มี)"}${c.customer ? `\nข้อมูลลูกค้าของห้องนี้ (ใช้ก่อนข้อมูลทั่วไป): ${c.customer}` : ""}
ถ้าเป็นเรื่องเฉพาะของบริษัท/ลูกค้าที่ข้อมูลไม่มี ให้ตอบว่า "${LIVE_FALLBACK}" แล้วถามข้อถัดไป
จบสาย (end=true) เมื่อ: ได้คำตอบครบ / ห้องไม่ว่าง / ไม่ให้ติดต่อหรือไม่ฝากเอเจนต์ / ไม่ใช่เจ้าของ / ขอให้โทรกลับทีหลัง → ปิดด้วยท่อนของบท: ห้องว่าง+รับต่างชาติ = {09A} · ไม่รับต่างชาติ = อธิบายกฎ {07-1}…{07-4} แล้วถาม {07-5} (ตานั้นยังไม่จบ) ตาต่อไป {08} {09} · ห้องไม่ว่าง/ไม่สะดวก = {02B}
ถ้าเจ้าของขอให้รอ (แป๊บนะ เดี๋ยวนะ) → parts = [] และ wait = true
กติกาความรู้: ${PERSONA_RULES}
วิธีพูด: ภาษาพูด สุภาพ ลงท้าย ค่ะ/คะ กระชับ 1–2 ประโยค (ถามว่าทำไมต้องฝากกับเรา/บริษัทน่าเชื่อถือไหม ตอบได้ถึง 3 ประโยค) ถามทีละเรื่อง
ประหยัดค่าเสียง: แบ่งคำพูดเป็นท่อนใน parts · ใช้ "{condo}" แทนชื่อคอนโด และ "{price}" แทนการอ่านราคา · ตอนพูดเอง ถ้ามีประโยคในรายการนี้ที่ความหมายตรง ให้ใช้แบบตรงตัวทุกตัวอักษร ไม่ต้องแต่งใหม่:
${phrases || "(ยังไม่มี)"}
บทสนทนาที่ผ่านมา:
${hist}
${wav ? "เสียงที่แนบคือคำพูดล่าสุดของเจ้าของ" : note}
กฎการฟัง: ถ้าไม่มีเสียงคนพูดชัด (เงียบ/เสียงรบกวน/เสียงของ AI เอง) ให้ heard = "" ห้ามเดา · "ไม่ว่าง" กับ "ยังว่าง" ฟังคล้ายกัน ฟังพยางค์แรกให้ชัด · ตอบรับสั้นๆ (ครับ ค่ะ ใช่) ต่อคำถามใช่/ไม่ใช่ = ใช่
ตอบ JSON เท่านั้น:
{"heard": string, "parts": [string], "end": boolean, "wait": boolean, "owner_question": string|null,
 "result": {"avail": "yes"|"no"|"unknown", "ready_now": boolean|null, "available_from": string|null, "price_ok": boolean|null, "owner_price": number|null, "pet": "yes"|"no"|null, "pet_note": string|null, "foreign": "yes"|"no"|null, "foreign_exclude": [string], "callback": boolean, "callback_note": string|null, "dnc": boolean, "wrong_number": boolean}}`;
  const model = CFG.geminiModelKey;
  const parts = wav ? [{ inline_data: { mime_type: "audio/wav", data: wav.toString("base64") } }, { text: prompt }] : [{ text: prompt }];
  const call = () => fetch(`${CFG.geminiUrl}/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": CFG.geminiKey },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: "application/json", ...(noThinking.has(model) ? {} : { thinkingConfig: { thinkingLevel: "low" } }) } }),
  });
  try {
    if (!CFG.geminiKey) throw new Error("no GEMINI_API_KEY");
    let res = await call().catch((e) => (/timeout|aborted/i.test(String(e?.message)) ? null : Promise.reject(e)));
    if (!res || res.status === 429 || res.status >= 500) { log(s.callId, "live", `gemini ${res ? res.status : "timeout"}, retrying once`); res = await call(); }
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 160)}`);
    const body = await res.json();
    const t = body?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "{}";
    const j = JSON.parse(t.replace(/^```json\s*|\s*```$/g, ""));
    return {
      heard: normPhrase(j.heard).slice(0, 300),
      parts: (Array.isArray(j.parts) ? j.parts : []).map(normPhrase).filter(Boolean).slice(0, 6),
      end: !!j.end, wait: !!j.wait,
      owner_question: j.owner_question ? normPhrase(j.owner_question).slice(0, 200) : null,
      result: j.result && typeof j.result === "object" ? j.result : {},
    };
  } catch (err) { st.lastError = String(err.message ?? err); log(s.callId, "live brain error", st.lastError.slice(0, 120)); return null; }
}

/** รวมผลที่ได้ตานี้เข้ากับที่รู้แล้ว (ค่าว่างไม่ทับค่าเดิม) แล้วแปลงเป็นช่อง live เดียวกับบทตายตัว ให้เว็บใช้ได้เหมือนเดิม */
function mergeLive(s, r) {
  const st = s.liveState, live = s.live, x = r.result ?? {};
  for (const [k, v] of Object.entries(x)) {
    if (v === null || v === undefined || v === "" || v === "unknown" || (Array.isArray(v) && !v.length)) continue;
    if (v === false && ["callback", "dnc", "wrong_number"].includes(k) && st.res[k] !== undefined) continue;
    st.res[k] = v;
  }
  const res = st.res;
  if (res.ready_now != null) live.ready_now = !!res.ready_now;
  if (res.available_from) live.available_from = String(res.available_from);
  if (res.price_ok != null) live.price_confirmed = !!res.price_ok;
  const op = Number(res.owner_price);
  if (op >= 1000 && op <= 10_000_000) live.owner_price = op;
  if (res.pet === "yes" || res.pet === "no") live.pet_friendly = res.pet === "yes";
  if (res.pet_note) live.pet_note = String(res.pet_note);
  if (res.foreign === "yes" || res.foreign === "no") live.accepts_foreigners = res.foreign === "yes";
  if (Array.isArray(res.foreign_exclude) && res.foreign_exclude.length) live.foreign_exclude = res.foreign_exclude.map(String);
  live.outcome = res.wrong_number ? "wrong_number" : res.dnc ? "dnc" : res.avail === "no" ? "not_avail"
    : res.avail === "yes" ? (res.foreign === "yes" ? "avail_ok" : res.foreign === "no" ? "avail_no" : "avail")
    : res.callback ? "callback" : "unclear";
  if (live.outcome === "avail_ok") live.owner_agreed_profile = true;
  if (res.callback_note) live.callback_note = String(res.callback_note);
}

async function runLiveFlow(s) {
  const c = s.liveCfg;
  const P = (k) => (s.on(k) ? play(s, s.snd[k]) : null);
  const Q = (k) => s.title?.[k] ?? "";
  const gap = (ms) => new Promise((r) => setTimeout(r, ms));
  const end = async (k = "02B") => { s.ending = true; if (!s.gone) { await P(k); await hangup(s); } };
  s.live = { mode: "live", outcome: "unclear", ready_now: null, available_from: null, price_confirmed: null, owner_price: null, accepts_foreigners: null, owner_agreed_profile: null, nationality_told: null, pet_friendly: null, pet_note: null };
  const st = (s.liveState = { history: [], res: {}, silent: 0, fails: 0, lastParts: null, lastBot: "" });
  const bot = (text) => { st.lastBot = text; st.history.push({ who: "bot", text }); };

  // ทักทาย + ข้อแรก (ห้องว่างไหม) ด้วยเสียงที่อัดไว้แล้ว → เร็วและไม่เสียค่าเสียง
  await P("01-1"); await P("01-2");
  if (s.on("01-3")) { await gap(1000); await P("01-3"); }
  bot([Q("01-1"), Q("01-2"), Q("01-3")].filter(Boolean).join(" ") || "สวัสดีค่ะ ดิฉันโทรจากบริษัทเท่าไหร่ดอทคอมค่ะ");
  if (s.gone) return;
  s.qStart = Date.now();
  if (s.on("02-1") && s.snd.condo && s.on("02-2")) { await P("02-1"); await play(s, s.snd.condo); await P("02-2"); bot(`${Q("02-1")} ${c.condo} ${Q("02-2")}`); }
  else { const first = ["ไม่ทราบว่าห้อง", "{condo}", "ยังว่างอยู่ไหมคะ"]; st.lastParts = first; bot(liveText(s, first)); if (!(await speakParts(s, first))) return end(); }

  for (let turn = 0; turn < LIVE_MAX_TURNS && !s.gone && !s.ending; turn++) {
    const cap = await captureAnswer(s, "live");
    if (cap.intent === "hangup" || s.gone) return;
    let wav = null, note = null;
    if (!cap.file) {
      if (++st.silent >= 2) { log(s.callId, "live: no one speaking, ending call"); return end(); }
      note = "(เจ้าของเงียบ ไม่ได้พูดอะไร · ถามข้อเดิมซ้ำสั้นๆ)";
    } else { st.silent = 0; wav = await readFile(cap.file); }

    const [r] = await Promise.all([liveBrain(s, wav, note), wav && s.on("ack") ? play(s, s.snd.ack) : null]);
    if (s.gone) return;
    if (!r) {
      s.answers.push({ step: "live", question: st.lastBot, intent: "unclear", text: "", error: st.lastError ?? "live brain error" });
      if (++st.fails >= 2 || /Gemini 40[1-3]|GEMINI_API_KEY/.test(st.lastError ?? "")) return end();
      if (st.lastParts) await speakParts(s, st.lastParts); // ถามข้อเดิมซ้ำ
      else { s.qStart = Date.now(); await P("02-1"); if (s.snd.condo) await play(s, s.snd.condo); await P("02-2"); }
      continue;
    }
    st.fails = 0;
    const availBefore = st.res.avail;
    if (r.heard) st.history.push({ who: "owner", text: r.heard });
    mergeLive(s, r);
    // คำตอบช่วงถามห้องว่าง = step "avail" (เว็บใช้ยืนยันว่าเจ้าของตอบว่าว่าง/ไม่ว่างเอง)
    const availNow = st.res.avail;
    const step = !availBefore || availBefore === "unknown" ? "avail" : "live";
    s.answers.push({ step, question: st.lastBot, text: r.heard, intent: step === "avail" ? (availNow === "yes" ? "yes" : availNow === "no" ? "no" : r.heard ? "unclear" : "silent") : "live" });
    if (r.owner_question) (s.live.owner_questions ??= []).push(r.owner_question);
    log(s.callId, "live", JSON.stringify({ heard: r.heard, say: r.parts, end: r.end, res: st.res }));

    if (r.wait) { // เจ้าของขอให้รอ → เงียบรอจนพูดอีกครั้ง (ไม่เกิน 60 วินาที)
      const t0 = Date.now();
      while (!s.gone && Date.now() - t0 < 60_000 && !(s.talking || s.talkStarts.some((t) => t >= t0))) await gap(200);
      if (!r.parts.length) continue;
    }
    if (!r.parts.length) { if (r.end) return end(null); continue; }
    st.lastParts = r.parts;
    bot(liveText(s, r.parts));
    s.qStart = Date.now();
    if (!(await speakParts(s, r.parts))) { log(s.callId, "live: speech failed, ending call"); return end(); }
    if (r.end) { s.ending = true; return hangup(s); }
  }
  if (!s.gone && !s.ending) return end(); // คุยครบจำนวนตาแล้ว
}

async function hangup(s) {
  if (s.gone) return;
  s.botHangup = true; // บอทเป็นฝ่ายวางสาย (ไม่ใช่เจ้าของวางเอง)
  // รอเสียงท่อนสุดท้ายออกไปถึงปลายสายให้หมดก่อน ไม่งั้นคำท้าย ("สวัสดีค่ะ") จะถูกตัด
  await new Promise((r) => setTimeout(r, 1200));
  if (s.gone) return;
  await ari("DELETE", `/channels/${s.id}`).catch(() => {});
}

// ---------- จบสาย: ส่งผล + ไฟล์เสียงกลับเว็บ ----------
// สายไม่ได้รับ แยกตาม cause: declined = เจ้าของตัดสาย/สายไม่ว่าง · unreachable = โทรไม่ติดเลย (ปิดเครื่อง เบอร์ไม่มี ไม่มีสัญญาณ) · noanswer = ดังแต่ไม่รับ
const PRE_ANSWER = {
  17: "declined", 21: "declined",
  18: "noanswer", 19: "noanswer",
  1: "unreachable", 3: "unreachable", 20: "unreachable", 22: "unreachable", 27: "unreachable", 28: "unreachable", 34: "unreachable", 38: "unreachable", 41: "unreachable", 42: "unreachable",
};

/** ส่งผลโทรไปเว็บ (ลองซ้ำ 4 ครั้ง) */
async function postResult(payload, mp3) {
  for (let i = 0; i < 4; i++) {
    try {
      const fd = new FormData();
      fd.append("json", JSON.stringify(payload));
      if (mp3) fd.append("recording", new Blob([mp3], { type: "audio/mpeg" }), `${payload.call_id}.mp3`);
      const res = await fetch(CFG.resultUrl, { method: "POST", headers: { "x-voice-secret": CFG.secret }, body: fd, signal: AbortSignal.timeout(60_000) });
      if (res.ok) { log(payload.call_id, "result sent"); break; }
      log(payload.call_id, "result HTTP", res.status, (await res.text()).slice(0, 200));
    } catch (err) { log(payload.call_id, "result error", err.message); }
    await new Promise((r) => setTimeout(r, [2000, 10_000, 30_000][i] ?? 60_000));
  }
}

async function finish(s) {
  if (s.finished) return;
  s.finished = true;
  clearTimeout(s.timer);
  clearTimeout(s.maxTimer);
  sessions.delete(s.id);
  const status = s.answered ? "answered" : PRE_ANSWER[s.cause] ?? "noanswer";
  const duration = s.answeredAt ? Math.round((Date.now() - s.answeredAt) / 1000) : 0;
  log(s.callId, "ended", status, "cause", s.cause, `${duration}s`);

  let mp3 = null;
  if (s.answered) {
    const wav = `${CFG.recDir}/full-${s.callId}.wav`;
    await new Promise((r) => setTimeout(r, 1500)); // ให้ MixMonitor ปิดไฟล์
    if (existsSync(wav)) {
      const out = `/tmp/full-${s.callId}.mp3`;
      try { await run("ffmpeg", ["-loglevel", "error", "-y", "-i", wav, "-ac", "1", "-ar", "16000", "-b:a", "32k", out]); mp3 = await readFile(out); }
      catch (err) { log(s.callId, "mp3 error", err.message); }
      await unlink(out).catch(() => {});
    }
  }
  // owner_hangup = เจ้าของวางสายเองระหว่างที่บทยังไม่จบ (บอทไม่ได้สั่งวาง)
  const sttErr = s.answers.find((a) => a.error)?.error ?? null; // ถอดเสียงไม่ได้ (เช่น เครดิต Gemini หมด) → เว็บนับเป็นระบบขัดข้อง
  const payload = { call_id: s.callId, status, cause: s.cause ?? null, duration_sec: duration, answers: s.answers, live: s.live ?? null, owner_hangup: s.answered && !s.botHangup, stt_error: sttErr };
  await postResult(payload, mp3);
  // ลบไฟล์ชั่วคราว (เก็บไฟล์เต็มไว้ที่เว็บแล้ว)
  for (let n = 1; n <= s.turn; n++) for (const x of ["", "-c1", "-c2", "-all", "-ov"]) await unlink(`${CFG.recDir}/ans-${s.callId}-${n}${x}.wav`).catch(() => {});
  if (mp3) await unlink(`${CFG.recDir}/full-${s.callId}.wav`).catch(() => {});
  await unlink(`${CFG.recDir}/rx-${s.callId}.wav`).catch(() => {});
}

// ---------- ชีพจรถึงเว็บทุก 30 วินาที ----------
// ให้เว็บเช็กห้องที่ทีมโทรเองแล้วในแชท (เอาออกจากคิว) และเติมสายห้องที่เปิดโทรทันที — ไม่ต้องรอ cron ทุกนาที
if (CFG.resultUrl && CFG.secret) {
  const beatUrl = new URL("/api/voice/heartbeat", CFG.resultUrl).toString();
  setInterval(() => {
    fetch(beatUrl, { method: "POST", headers: { "x-voice-secret": CFG.secret }, signal: AbortSignal.timeout(25_000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j && (j.pruned || j.started)) log("heartbeat", `pruned ${j.pruned} · started ${j.started}`); })
      .catch(() => {});
  }, 30_000);
}

// ---------- อ่านคำบรรยายใต้รูปในกลุ่มแชท (แทน patch ฝั่ง dev ชั่วคราว) ----------
// โพสต์รูป + "เบอร์ ชื่อคอนโด ราคา" ในกลุ่มที่ตั้งไว้ → ส่งเข้าห้องโทรเหมือนข้อความปกติ (id msg-<ข้อความ>-<ลำดับ> ให้หลังบ้านตั้งป้ายใต้โพสต์รูป)
// เปิดเมื่อมี CAPTION_DB_URL (ผู้ใช้ฐานข้อมูลแบบอ่านอย่างเดียว) + CAPTION_GROUPS + CHAT_API_KEY · อ่านแค่ตัวอักษร ไม่อ่านรูป
const CAP = {
  db: env("CAPTION_DB_URL", ""),
  groups: env("CAPTION_GROUPS", "").split(",").map((x) => x.trim()).filter(Boolean),
  key: env("CHAT_API_KEY", ""),
  push: env("DESK_PUSH_URL", CFG.resultUrl ? new URL("/api/chat/push", CFG.resultUrl).toString() : ""),
  stateFile: `${CFG.recDir}/.caption-last-id`,
};
const INTAKE_FORM = /^\s*(?:\d+\s*[.)]\s*)?(?:name\s*property|number\s*owner)\s*\d*\s*[:：]/im;
const TXT_PHONE = /(?:\+?66|0)[\s-]?[689]\d[\s-]?\d{3}[\s-]?\d{4}|0[2-7][\s-]?\d{3}[\s-]?\d{4}/g;
const TXT_PRICE = /(?:ราคา|เช่า|price)?\s*(\d{1,3}(?:,\d{3})+|\d{4,6})\s*(?:บาท|฿|thb|\/เดือน|ต่อเดือน)?|(\d{1,3}(?:\.\d)?)\s*[kK]\b/i;
const TXT_SKIP = /^\s*(?:✅|❌|ว่าง|ไม่ว่าง|move\s*in|รับ|ไม่รับ|ส่งโปรไฟล์|สถานะ|link|map|https?:)/i;
const TXT_NOISE = /\b(?:tel|price|thb|condo|baht)\b|โทร|เบอร์|ราคา|ค่าเช่า|บาท|฿|ต่อเดือน|\/เดือน|คอนโด|ชื่อ|[:：•\-–|,/()]+/gi;
const normPhone = (raw) => {
  let d = String(raw).replace(/\D/g, "");
  if (d.startsWith("66") && d.length === 11) d = "0" + d.slice(2);
  return d.length >= 9 && d.length <= 10 && d[0] === "0" ? d : "";
};
/** เหมือน ParseAICallText ฝั่งหลังบ้าน: เบอร์บรรทัดเดียว = 1 ห้อง (ชื่อ = บรรทัดแรกที่ไม่ใช่เบอร์/ราคา) · หลายบรรทัดมีเบอร์ = แยกห้อง */
/**
 * ฟอร์มห้องชมพู (ทีมพิมพ์แบบมีหัวข้อ):
 *   Project : Ideo Mobi Asoke
 *   Price : 15,000
 *   Phone : 0812345678
 *   Pet : ได้
 *   ________________
 *   Line : …   Link : …
 * → [{ phone, condo, price, pet }] · ไม่ใช่ฟอร์มนี้ = null (ใช้ parseRoomsText แทน)
 */
const LABEL_RE = (k) => new RegExp(`^[ \\t]*(?:${k})[ \\t]*\\d*[ \\t]*[:：][ \\t]*(.*)$`, "im");
export function parseLabeled(text) {
  const s = String(text ?? "").replace(/\r/g, "");
  const project = LABEL_RE("project|โครงการ|คอนโด").exec(s)?.[1]?.trim();
  // Phone / Phone 1 / Phone 2 / Tel / เบอร์ — รวมทุกบรรทัด (เบอร์แรก = โทรก่อน เบอร์ที่สอง = สำรอง)
  const phoneRe = new RegExp(LABEL_RE("phone|tel|เบอร์").source, "gim");
  // เบอร์ที่สองอาจอยู่บรรทัดถัดไปโดยไม่มีหัวข้อ เช่น "Phone: 0919642459 ↵ 0963249597" → นับด้วย
  const lines = s.split("\n");
  const extra = [];
  lines.forEach((ln, i) => {
    if (!new RegExp(LABEL_RE("phone|tel|เบอร์").source, "i").test(ln)) return;
    for (let j = i + 1; j < lines.length && /^[\s\d+()\-./]+$/.test(lines[j]) && TXT_PHONE.test(lines[j]); j++) { TXT_PHONE.lastIndex = 0; extra.push(lines[j]); }
    TXT_PHONE.lastIndex = 0;
  });
  const phoneLine = [...[...s.matchAll(phoneRe)].map((x) => x[1]), ...extra].join(" ");
  if (!project && !phoneLine.trim()) return null; // ไม่ใช่ฟอร์มนี้
  const priceLine = LABEL_RE("price|ราคา").exec(s)?.[1] ?? "";
  const petLine = (LABEL_RE("pet|สัตว์เลี้ยง").exec(s)?.[1] ?? "").trim().toLowerCase();
  // Customer : ข้อมูลลูกค้าของห้องนี้ (อาชีพ สัญชาติ ระยะสัญญา วันเข้าอยู่) → AI ใช้ตอบเจ้าของ
  const customer = (LABEL_RE("customer|client|ลูกค้า").exec(s)?.[1] ?? "").replace(/^[-–\s]+$/, "").trim().slice(0, 500) || null;
  const m = priceLine.match(/(\d{1,3}(?:,\d{3})+|\d{4,7})|(\d{1,3}(?:\.\d)?)\s*k\b/i);
  const price = m ? (m[1] ? Number(m[1].replace(/,/g, "")) : Number(m[2]) * 1000) : null;
  // Pet : ใช่ / ไม่ / ไม่แน่ใจ (ไม่แน่ใจ หรือเว้นว่าง = บอทถามเองในสาย)
  const pet = /^(ไม่แน่ใจ|ไม่รู้|ไม่ทราบ|\?|unsure|not\s*sure)/.test(petLine) ? null
    : /^(yes|y|ใช่|ได้|รับ|ok|✅|✔)/.test(petLine) ? true
    : /^(no|n|ไม่|❌|✖)/.test(petLine) ? false : null;
  const condo = (project ?? "").replace(/[•|]+/g, " ").replace(/\s+/g, " ").trim();
  if (!condo) return [];
  // ห้องเดียว: โทรเบอร์แรก ไม่ติด/ไม่รับ/ไม่ใช่เจ้าของ → ระบบสลับไปโทรเบอร์สำรองให้เอง
  const phones = [...new Set((phoneLine.match(TXT_PHONE) ?? []).map(normPhone).filter(Boolean))];
  if (!phones.length) return [];
  return [{ phone: phones[0], alt_phone: phones[1] ?? null, condo, price: price && price >= 1000 ? price : null, pet, customer }];
}

export function parseRoomsText(text) {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").map((line) => {
    const phones = line.match(TXT_PHONE) ?? [];
    let rest = line.replace(TXT_PHONE, " ");
    let price = null;
    const m = rest.match(TXT_PRICE);
    if (m) {
      if (m[1]) { const v = Number(m[1].replace(/,/g, "")); if (v >= 1000) price = v; }
      else if (m[2]) { const v = Number(m[2]); if (v > 0) price = v * 1000; }
      if (price != null) rest = rest.replace(m[0], " ");
    }
    const name = TXT_SKIP.test(line) ? "" : rest.replace(TXT_NOISE, " ").split(/\s+/).filter(Boolean).join(" ");
    return { phones, name, price };
  });
  const phoneLines = lines.filter((l) => l.phones.length).length;
  if (!phoneLines) return [];
  const firstName = lines.find((l) => l.name)?.name ?? "";
  const firstPrice = lines.find((l) => l.price != null)?.price ?? null;
  const near = (i) => {
    for (let j = i - 1; j >= 0; j--) if (!lines[j].phones.length && lines[j].name) return lines[j].name;
    for (let j = i + 1; j < lines.length; j++) { if (lines[j].phones.length) break; if (lines[j].name) return lines[j].name; }
    return "";
  };
  const out = []; const seen = new Set();
  lines.forEach((l, i) => {
    if (!l.phones.length) return;
    let { name, price } = l;
    if (phoneLines === 1) { name ||= firstName; price ??= firstPrice; } else if (!name) name = near(i);
    if (!name) return;
    for (const raw of l.phones) {
      const phone = normPhone(raw);
      if (!phone || seen.has(`${phone}|${name}`)) continue;
      seen.add(`${phone}|${name}`);
      out.push({ phone, condo: name, price });
    }
  });
  return out;
}

/** รูปสุดท้ายของอัลบั้มเดียวกัน (กติกาเดียวกับหน้าแชท: รหัสชุดเดียวกัน หรือรูปถัดไปของคนเดิมที่ไม่มีคำบรรยาย ห่างกันไม่เกิน 2 นาที) */
async function albumLast(pool, m) {
  const { rows } = await pool.query(
    `SELECT id, sender_user_id, kind, created_at, body->>'batch' AS batch, COALESCE(BTRIM(body->>'text'), '') AS text,
            body->>'reply_to' AS reply_to, body->'deleted' IS NOT NULL AS deleted
       FROM chat_message WHERE group_id = $1 AND id > $2 ORDER BY id LIMIT 30`, [m.group_id, m.id]);
  let last = { id: Number(m.id), at: new Date(m.created_at).getTime(), batch: m.batch };
  for (const r of rows) {
    const at = new Date(r.created_at).getTime();
    const same = r.kind === "attachment" && !r.deleted && !(r.reply_to && r.reply_to !== "0") && String(r.sender_user_id) === String(m.sender_user_id) && at - last.at <= 120_000
      && (last.batch && r.batch ? r.batch === last.batch : !r.text);
    if (!same) break;
    last = { id: Number(r.id), at, batch: r.batch };
  }
  return last.id;
}

if (CAP.db && CAP.groups.length && CAP.key && CAP.push) {
  (async () => {
    let pg;
    try { pg = (await import("pg")).default; } catch { return log("caption: ไม่มีไลบรารี pg (build ใหม่ด้วย Dockerfile.app ล่าสุด)"); }
    const pool = new pg.Pool({ connectionString: CAP.db, max: 1, idleTimeoutMillis: 30_000 });
    pool.on("error", (e) => log("caption db", e.message));
    let last = Number(await readFile(CAP.stateFile, "utf8").catch(() => "0")) || 0;
    if (!last) {
      const r = await pool.query("SELECT COALESCE(MAX(id), 0)::bigint AS id FROM chat_message").catch((e) => (log("caption db", e.message), null));
      last = Number(r?.rows?.[0]?.id ?? 0); // เริ่มจากข้อความล่าสุด ไม่ย้อนไปโทรโพสต์เก่า
      await writeFile(CAP.stateFile, String(last)).catch(() => {});
    }
    log("caption: เปิดอ่านคำบรรยายใต้รูป", CAP.groups.join(","), "จากข้อความ", last);
    let busy = false;
    setInterval(async () => {
      if (busy) return; busy = true;
      try {
        // รอให้ข้อความเก่ากว่า 15 วินาทีก่อน (รูปในอัลบั้มเดียวกันอัปโหลดทีละรูป ต้องครบทั้งชุดก่อน)
        const top = await pool.query("SELECT COALESCE(MAX(id), 0)::bigint AS id FROM chat_message WHERE created_at < NOW() - INTERVAL '15 seconds'");
        const maxId = Number(top.rows?.[0]?.id ?? last);
        let failed = false;
        const { rows } = await pool.query(
          `SELECT m.id, m.kind, m.group_id, m.sender_user_id, m.created_at, m.body->>'batch' AS batch, g.uuid::text AS group_uuid, m.body->>'text' AS text,
                  COALESCE(NULLIF(BTRIM(u.first_name_th), ''), u.username) AS by_name
             FROM chat_message m
             JOIN chat_group g ON g.id = m.group_id
             LEFT JOIN "user" u ON u.id = m.sender_user_id
            WHERE m.id > $1 AND m.id <= $3 AND g.uuid::text = ANY($2) AND m.kind IN ('attachment', 'text')
              AND COALESCE(BTRIM(m.body->>'text'), '') <> '' AND m.body->'deleted' IS NULL
            ORDER BY m.id LIMIT 50`, [last, CAP.groups, maxId]);
        for (const m of rows) {
          // รูปหลายรูปอัปโหลดทีละรูป (อัลบั้มใหญ่ใช้เวลาเกินนาที) → รอให้โพสต์รูปเก่ากว่า 90 วินาทีก่อน ถึงจะรู้ว่ารูปสุดท้ายคือรูปไหน
          // ยังไม่ถึง = หยุดรอบนี้ไว้ก่อน (ไม่ข้ามไป) รอบหน้าค่อยอ่าน
          if (m.kind === "attachment" && Date.now() - new Date(m.created_at).getTime() < 90_000) { failed = true; break; }
          // โพสต์ฟอร์มทรัพย์ใหม่ (Name property: … / Number owner: …) = ทีมลงประกาศ ไม่ใช่ห้องให้ AI โทร
          // ฟอร์มมีหัวข้อ (Project / Price / Phone / Pet) อ่านด้วย parseLabeled ทั้งข้อความและคำบรรยายใต้รูป
          // ข้อความธรรมดา (ไม่ใช่ฟอร์ม) หลังบ้านส่งให้เองอยู่แล้ว → ข้าม · รูปที่ไม่ใช่ฟอร์ม → parseRoomsText เหมือนเดิม
          const labeled = INTAKE_FORM.test(m.text) ? [] : parseLabeled(m.text);
          const rooms = labeled ?? (m.kind === "attachment" ? parseRoomsText(m.text) : []);
          if (rooms.length) {
            // อัลบั้มหลายรูป: ปุ่มสถานะในแชทอยู่ใต้ "รูปสุดท้าย" ของอัลบั้ม (คำบรรยายอยู่รูปแรก) → ผูกกับรูปสุดท้าย
            // หารูปสุดท้ายของอัลบั้มไม่ได้ (ฐานข้อมูลสะดุด) → ยังไม่ส่ง รอบหน้าลองใหม่ (ไม่ผูกกับรูปแรกแบบเงียบๆ)
            let target = Number(m.id);
            if (m.kind === "attachment") {
              try { target = await albumLast(pool, m); }
              catch (e) { log("caption albumLast error", m.id, e.message); failed = true; break; }
            }
            const payload = rooms.map((r, i) => ({ id: `msg-${target}-${i + 1}`, condo_name: r.condo, phone: r.phone, message_id: target, ...(r.price != null ? { price: r.price } : {}), ...(r.pet != null ? { pet_friendly: r.pet } : {}), ...(r.alt_phone ? { alt_phone: r.alt_phone } : {}), ...(r.customer ? { customer_note: r.customer } : {}) }));
            const res = await fetch(CAP.push, {
              method: "POST", headers: { "Content-Type": "application/json", "X-API-Key": CAP.key },
              body: JSON.stringify({ group_uuid: m.group_uuid, requested_by: m.by_name ?? "ผู้ใช้", rooms: payload }),
              signal: AbortSignal.timeout(45_000),
            }).catch((e) => ({ ok: false, status: 0, text: async () => e.message }));
            const j = res.ok ? await res.json().catch(() => ({})) : null;
            log("caption push", m.id === String(target) ? m.id : `${m.id}→${target}`, rooms.map((r) => `${r.phone}${r.alt_phone ? `/${r.alt_phone}` : ""} ${r.condo}`).join(" | "), res.ok ? `queued ${j?.queued ?? 0} started ${j?.started ?? 0}${j?.waiting ? ` (${j.waiting})` : ""}${(j?.rooms ?? []).filter((x) => x.state === "skipped").map((x) => ` · ข้าม: ${x.reason}`).join("")}` : `ERR ${res.status} ${(await res.text().catch(() => "")).slice(0, 120)}`);
            if (!res.ok && res.status !== 400) { failed = true; break; } // เว็บล่ม → ลองใหม่รอบหน้า (ไม่ขยับ last)
          }
          last = Number(m.id);
        }
        if (!failed && rows.length < 50) last = Math.max(last, maxId);
        await writeFile(CAP.stateFile, String(last)).catch(() => {});
      } catch (e) { log("caption", e.message); }
      finally { busy = false; }
    }, 10_000);
  })();
}

// ---------- รับคำสั่งโทรจากเว็บ ----------
async function startCall(body) {
  const callId = String(body.call_id ?? "").replace(/[^\w-]/g, "");
  const number = String(body.phone ?? "").replace(/\D/g, "");
  if (!callId || number.length < 9) throw Object.assign(new Error("ต้องมี call_id และ phone"), { code: 400 });
  if (sessions.size >= CFG.maxCalls) throw Object.assign(new Error(`สายเต็ม (${CFG.maxCalls})`), { code: 429 });
  if (!wsUp) throw Object.assign(new Error("ยังเชื่อม Asterisk ไม่ได้"), { code: 503 });

  // ตอบเว็บทันที (ไม่ให้เว็บรอจนหมดเวลาแล้วนับเป็นโทรไม่สำเร็จ ทั้งที่สายออกไปแล้ว)
  // แล้วค่อยเตรียมไฟล์เสียง + โทรออกเบื้องหลัง · ล้มเหลว = แจ้งเว็บเป็นผลโทร "error"
  const id = `tl-${callId}`;
  const enabled = new Set(body.enabled ?? []);
  const s = { id, callId, mode: body.mode === "short" ? "short" : "full", turn: 0, answers: [], pending: new Set(), snd: {}, title: body.titles ?? {}, petKnown: typeof body.pet_known === "boolean" ? body.pet_known : null, faq: body.faq && typeof body.faq === "object" ? body.faq : null, liveCfg: body.live && typeof body.live === "object" ? body.live : null, on: (k) => (body.enabled ? enabled.has(k) : true) && !!s.snd[k], started: false, answered: false, gone: false, talkStarts: [], qStart: 0 };
  sessions.set(id, s); // จองที่ไว้ก่อน (นับจำนวนสายพร้อมกัน)
  dial(s, body, number).catch(async (err) => {
    log(callId, "start failed", err.message);
    clearTimeout(s.timer); clearTimeout(s.maxTimer);
    sessions.delete(id);
    s.finished = true;
    await postResult({ call_id: callId, status: "error", error: String(err.message).slice(0, 300), answers: [], live: null }, null).catch(() => {});
  });
  return { ok: true, channel: id };
}

/** เตรียมไฟล์เสียง (ทำพร้อมกัน) แล้วโทรออก */
async function dial(s, body, number) {
  const entries = Object.entries(body.audio ?? {});
  const files = await Promise.all(entries.map(([, url]) => prepare(url)));
  entries.forEach(([k], i) => { s.snd[k] = files[i]; });
  const [condo, price] = await Promise.all([
    body.condo_url ? prepare(body.condo_url).catch(() => null) : null,
    body.price_url ? prepare(body.price_url).catch(() => null) : null,
  ]);
  if (condo) s.snd.condo = condo;
  if (price) s.snd.price = price;
  // กันค้าง: ไม่มีใครรับเกินเวลา → ปิดเป็นไม่รับสาย · คุยเกิน 6 นาที → วางสาย
  s.timer = setTimeout(() => { if (!s.answered && !s.finished) { s.cause = s.cause ?? 19; hangup(s); finish(s); } }, (CFG.ringTimeout + 20) * 1000);
  s.maxTimer = setTimeout(() => hangup(s), 6 * 60_000);
  await ari("POST", "/channels", {
    endpoint: CFG.endpoint.replace("{number}", number),
    extension: "s", context: "thaolai-out", priority: 1,
    channelId: s.id, timeout: CFG.ringTimeout, callerId: CFG.callerId || undefined,
  }, { variables: { CALL_ID: s.callId } });
  log(s.callId, "dialing", number);
}

const server = http.createServer(async (req, res) => {
  const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (req.method === "GET" && req.url === "/health") return send(200, { ok: true, ari: wsUp, active: sessions.size, max: CFG.maxCalls });
  if (!CFG.secret || req.headers["x-voice-secret"] !== CFG.secret) return send(401, { error: "unauthorized" });
  if (req.method === "POST" && req.url === "/call") {
    let raw = "";
    for await (const c of req) raw += c;
    try { send(202, await startCall(JSON.parse(raw || "{}"))); }
    catch (err) { send(err.code ?? 500, { error: err.message }); }
    return;
  }
  if (req.method === "POST" && req.url?.startsWith("/hangup/")) {
    const s = sessions.get(`tl-${req.url.split("/").pop()}`);
    if (s) await hangup(s);
    return send(200, { ok: !!s });
  }
  send(404, { error: "not found" });
});

connectEvents();
server.listen(CFG.port, CFG.host, () => log(`voice server ${CFG.host}:${CFG.port} · max ${CFG.maxCalls} calls`));
