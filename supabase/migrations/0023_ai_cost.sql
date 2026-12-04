-- ค่า AI ต่อสาย + แจ้งเตือนเมื่อ AI ใช้งานไม่ได้ (เครดิตหมด)
alter table calls add column if not exists ai_usage jsonb;           -- token ที่ใช้ แยกตามรุ่น {รุ่น: {text_in, audio_in, out, audio_out, calls}}
alter table settings add column if not exists ai_rates jsonb;        -- ราคาต่อ 1 ล้าน token (USD) + อัตราแลกเปลี่ยน
alter table settings add column if not exists ai_alert text;         -- ข้อความ error ล่าสุด (มีค่า = ขึ้น popup)
alter table settings add column if not exists ai_alert_at timestamptz;
