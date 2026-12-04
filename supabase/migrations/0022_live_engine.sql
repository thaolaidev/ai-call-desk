-- โหมดคุยสด: เลือกเครื่องยนต์ classic = แบบเดิม (ถอดเสียง+คิด+Botnoi) · gemini = Gemini Live (เสียง Gemini เรียลไทม์)
alter table settings add column if not exists ai_live_engine text not null default 'classic';
