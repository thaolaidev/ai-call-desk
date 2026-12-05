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
