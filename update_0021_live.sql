-- 0021: โหมดคุยสด (AI คิดคำพูดเอง · เสียง Botnoi) + คลังประโยคที่แปลงเสียงแล้ว (ใช้ซ้ำ ไม่เสียพอยต์ซ้ำ)
alter table public.settings add column if not exists ai_live_on boolean not null default false;
alter table public.settings add column if not exists ai_live_phones text not null default '';

create table if not exists public.tts_phrases (
  text         text primary key,
  path         text not null,
  uses         integer not null default 1,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);
alter table public.tts_phrases enable row level security;
drop policy if exists team_all_tts_phrases on public.tts_phrases;
create policy team_all_tts_phrases on public.tts_phrases for all to authenticated using (public.is_team()) with check (public.is_team());
create index if not exists tts_phrases_uses on public.tts_phrases (uses desc);

-- ข้อมูลลูกค้าเฉพาะห้อง (จากบรรทัด "Customer :" ในฟอร์มโพสต์ หรือกรอกในหน้าห้องโทร) → AI ใช้ตอบเจ้าของคู่กับข้อมูลกลาง
alter table public.leads add column if not exists customer_note text;

-- ข้อมูลบริษัทเริ่มต้นสำหรับ AI (ใส่ให้เฉพาะตอนกล่องยังว่าง · แก้ต่อได้ในหน้าบทโทร)
update public.settings set ai_faq = '[เกี่ยวกับเรา]
- เท่าไหร่ดอทคอม (Thaolai.com) เอเจนซี่ผู้เชี่ยวชาญด้านการปล่อยเช่าอสังหาริมทรัพย์ เปิดให้บริการมากว่า 11 ปี ปิดดีลปล่อยเช่าสำเร็จแล้วมากกว่า 2,000 ห้อง
- เป็นบริษัทเดียวในประเทศไทยที่มีทีม Customer Service ดูแลหลังปล่อยเช่าครบวงจรตลอดอายุสัญญา
- ดูแลหลังปิดดีล: ช่วยติดตามค่าเช่า ค่าน้ำ ค่าไฟ · ห้องมีปัญหา (น้ำไม่ไหล ไฟดับ แอร์ไม่เย็น) ทีมงานเป็นตัวกลางประสานนิติบุคคลและเรียกช่างเข้าซ่อมให้ทันที
- ได้รับความไว้วางใจและบอกต่อปากต่อปากจากเจ้าของห้องสู่เจ้าของห้อง ให้ช่วยคัดกรองผู้เช่าและดูแลทรัพย์สินอย่างไร้กังวล
- แหล่งรวมห้องเช่าจากเจ้าของโดยตรงที่ใหญ่ที่สุดในไทย มากกว่า 30,000 ห้อง ทรัพย์เข้าใหม่มากกว่า 100 ห้องต่อวัน
- แสดงสถานะ "ว่าง / ไม่ว่าง" ชัดเจนแบบเรียลไทม์ ทีมแอดมินอัปเดตสถานะห้องทุกวัน ไม่เอาห้องเก่าที่ไม่ว่างมาโพสต์วน
- ใช้ AI Matching คัดกรองและจับคู่ห้องที่ตรงใจผู้เช่าอย่างแม่นยำ ทำงานร่วมกับทีมแอดมินมืออาชีพที่เช็กห้องและนัดเข้าชมได้ทันที

[ถ้าเจ้าของถามว่าทำไมต้องฝากกับเรา / บริษัทเป็นใคร / น่าเชื่อถือไหม]
ตอบประมาณนี้ (สั้นลงได้): "เจ้าของห้องสบายใจได้เลยค่ะ เท่าไหร่ดอทคอมเปิดมากว่า 11 ปี ปิดดีลไปแล้วกว่า 2,000 ห้อง และเป็นบริษัทเดียวในไทยที่มีทีม Customer Service ดูแลต่อหลังปิดดีลตลอดอายุสัญญา ทั้งช่วยตามค่าเช่า ค่าน้ำ ค่าไฟ และถ้าห้องมีปัญหาก็ประสานนิติฯ เรียกช่างให้ทันทีค่ะ"

[เรื่องที่ห้ามตอบเอง → บอกว่าแอดมินจะติดต่อกลับไปแจ้ง]
- ค่าคอมมิชชัน / ค่าบริการ / เงื่อนไขสัญญา ที่ยังไม่ได้ระบุในข้อมูลนี้
- ห้ามต่อราคาแทนเจ้าของ ห้ามรับปากวันทำสัญญาหรือวันเข้าชม
' where id = 1 and coalesce(ai_faq, '') = '';
