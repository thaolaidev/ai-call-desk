-- 0020: ให้ AI ตอบคำถามนอกบทจากข้อมูลที่ทีมเขียนไว้ (หน้าบทโทร)
alter table public.settings add column if not exists ai_faq text not null default '';
alter table public.settings add column if not exists ai_faq_on boolean not null default false;
