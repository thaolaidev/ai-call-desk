# MCP ของระบบห้องโทร AI

URL: `https://<โดเมนเว็บห้องโทร>/api/mcp` (Streamable HTTP · อ่านอย่างเดียว)
ยืนยันตัว: header `Authorization: Bearer <MCP_TOKEN>` (สำรอง: `?key=<MCP_TOKEN>` ท้าย URL)

ตั้งค่า: Vercel → Environment Variables → `MCP_TOKEN` = ข้อความสุ่มยาว ≥ 24 ตัว (เช่นจาก `openssl rand -hex 32`) แล้ว Redeploy
ยังไม่ตั้ง MCP_TOKEN = MCP ปิดอยู่ (ตอบ 401 ทุกครั้ง)

เครื่องมือ: get_overview · ai_status · call_stats · search_leads · get_lead · list_calls · get_call · owner_questions · ai_costs · marketing_overview · list_posts
(เบอร์โทรเจ้าของถูกปิดบางส่วน เช่น 085-xxx-8882)

## Grok (xAI API · Python)
```python
from xai_sdk import Client
from xai_sdk.chat import user
from xai_sdk.tools import mcp
client = Client(api_key=os.environ["XAI_API_KEY"])
chat = client.chat.create(model="grok-4.3", tools=[mcp(
    server_url="https://<โดเมน>/api/mcp", server_label="thaolai_calls",
    authorization=os.environ["THAOLAI_MCP_TOKEN"])])
chat.append(user("วันนี้มีห้องว่างกี่ห้อง"))
print(chat.sample().content)
```

## Grok (Responses API · curl)
```bash
curl https://api.x.ai/v1/responses -H "Authorization: Bearer $XAI_API_KEY" -H "Content-Type: application/json" -d '{
  "model": "grok-4.3",
  "input": "สรุปผลการโทรวันนี้",
  "tools": [{"type": "mcp", "server_url": "https://<โดเมน>/api/mcp", "server_label": "thaolai_calls", "authorization": "'"$THAOLAI_MCP_TOKEN"'"}]
}'
```

## ทดสอบเอง
```bash
curl -s https://<โดเมน>/api/mcp -H "Authorization: Bearer $THAOLAI_MCP_TOKEN" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_overview","arguments":{}}}'
```

## เขียนและเผยแพร่บทความ (v174)
เครื่องมือ: content_guidelines · get_post · save_post · publish_post · unpublish_post
ลำดับ: content_guidelines → save_post (ได้คะแนน SEO + to_fix) → แก้จนผ่าน → publish_post
ตั้งค่า (ไม่บังคับ):
- `MCP_MIN_SEO_SCORE` คะแนนขั้นต่ำก่อนเผยแพร่ (ค่าเริ่มต้น 70)
- `MCP_CAN_PUBLISH=false` ให้ AI ทำได้แค่ส่ง "รอตรวจ" แล้วคนกดเผยแพร่เอง (ค่าเริ่มต้น true = AI เผยแพร่ได้)
AI แก้/ถอดบทความที่คนในทีมเผยแพร่ไม่ได้ · บทความที่ AI ทำมีผู้แก้ล่าสุด = mcp

ตัวอย่างสั่งบอท: "เขียนบทความเรื่อง ปล่อยเช่าคอนโดต้องเสียภาษีอะไรบ้าง ตามหลัก SEO แล้วเผยแพร่ขึ้นเว็บ"

## ลงชื่อเข้าใช้แบบ OAuth (v176)
สำหรับโปรแกรมที่บังคับ "ลงชื่อเข้าใช้" (Cursor, Claude ฯลฯ): ใส่ URL `https://<โดเมน>/api/mcp` อย่างเดียว (ไม่ต้องมี ?key) แล้วกด เชื่อมต่อ
→ เปิดหน้า /oauth/authorize → ล็อกอินบัญชีทีม → กด "อนุญาต" → เชื่อมเสร็จ
token อายุ 30 วัน ต่ออายุอัตโนมัติ (refresh 180 วัน) · ถอนสิทธิ์ทุกโปรแกรม = เปลี่ยน MCP_TOKEN ใน Vercel
