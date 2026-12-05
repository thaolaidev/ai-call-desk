-- ฟอร์มห้องชมพูใส่ "Pet : ไม่แน่ใจ" → ให้บอทถามเรื่องสัตว์เลี้ยง (ต่างจากไม่ได้ใส่ = ไม่ถาม)
alter table public.leads add column if not exists pet_ask boolean;
