# Webhook แจ้งเตือน (ส่งให้ dev ทำฝั่งบอท)

ระบบห้องโทร AI จะ `POST` JSON ไปที่ URL ที่ dev ทำไว้ เมื่อเกิดเหตุ แล้วบอทโพสต์ข้อความเข้าแชท

## สิ่งที่ dev ต้องทำ
1. ทำ endpoint รับ `POST` (HTTPS) เช่น `https://bot.example.com/hooks/ai-call-desk`
2. ตรวจลายเซ็น (ด้านล่าง) ถ้าไม่ผ่าน ตอบ 401
3. โพสต์ `message` เข้าแชท/กลุ่มที่ต้องการ แล้วตอบ `200` ภายใน 8 วินาที (ทำงานหนักให้ทำหลังตอบ)
4. ใช้ `id` กันโพสต์ซ้ำ (ระบบลองส่งซ้ำได้สูงสุด 3 ครั้งถ้าได้ 5xx/429/timeout)
5. ส่ง URL ให้ทีม แล้วตกลงรหัสลับ (≥ 24 ตัว) ใช้ร่วมกัน · ห้ามส่งรหัสทางแชท

## Headers
- `Content-Type: application/json; charset=utf-8`
- `X-Alert-Timestamp: 1764915000` (วินาที Unix)
- `X-Alert-Signature: sha256=<hex>` = HMAC-SHA256 ของ `<timestamp>.<raw body>` ด้วยรหัสลับ
  ปฏิเสธถ้า timestamp ห่างจากเวลาปัจจุบันเกิน 5 นาที

## Body
```json
{
  "id": "6f1c2a9e-...",            // ไม่ซ้ำ ใช้กันโพสต์ซ้ำ
  "source": "ai-call-desk",
  "at": "2026-12-05T06:30:00.000Z",
  "event": "ai_alert",              // ai_alert | ai_recovered | test
  "severity": "critical",           // critical | info
  "title": "⚠️ เครดิต Gemini หมด · ระบบห้องโทร AI ใช้งานไม่ได้",
  "message": "⚠️ เครดิต Gemini หมด · ...\nระบบพักห้องโทรให้แล้ว\nวิธีแก้: ...",   // โพสต์ได้เลย
  "detail": "Gemini 402: ...",      // error ดิบ (อาจไม่มี)
  "rooms_paused": true
}
```
- `ai_alert` ส่งครั้งแรกที่เกิด และซ้ำทุก 3 ชั่วโมงถ้ายังไม่หาย
- `ai_recovered` ส่งเมื่อ AI กลับมาใช้ได้

## ตัวอย่างตรวจลายเซ็น (Node.js)
```js
import crypto from "node:crypto";
function verify(req, rawBody, secret) {
  const ts = req.headers["x-alert-timestamp"], sig = req.headers["x-alert-signature"] ?? "";
  if (!ts || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const want = "sha256=" + crypto.createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
  return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}
```
ต้องใช้ body ดิบ (string ก่อน JSON.parse) ในการคำนวณ

## ทดสอบ
```bash
curl -X POST https://<โดเมนเว็บห้องโทร>/api/alerts/test -H "Authorization: Bearer $MCP_TOKEN"
```
ได้ `{"ok":true}` และบอทโพสต์ "🔔 ทดสอบแจ้งเตือน…" = ใช้ได้
