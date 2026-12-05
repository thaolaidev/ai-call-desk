-- บทความการตลาด (ต้นฉบับอยู่ที่นี่ แล้วยิงขึ้น thaolai.com ผ่าน API บทความ)
-- id = external_id ที่ส่งให้ thaolai.com
create table if not exists public.mkt_posts (
  id             uuid primary key default gen_random_uuid(),
  title          text not null default '',
  slug           text not null default '',
  keyword        text,
  meta           text,                      -- meta description
  answer         text,                      -- คำตอบสั้นย่อหน้าแรก (AEO)
  content        text not null default '',  -- เนื้อหา Markdown
  category       text not null default 'owner-guide',
  tags           text[] not null default '{}',
  cover_url      text,
  cover_alt      text,
  related_condos text[] not null default '{}',
  faqs           jsonb not null default '[]',
  noindex        boolean not null default false,
  status         text not null default 'draft' check (status in ('draft','review','scheduled','published','deleted')),
  publish_at     timestamptz,               -- วันเผยแพร่ / วันที่วางแผน
  score          int,
  remote_url     text,                      -- URL จริงบน thaolai.com
  synced_at      timestamptz,
  sync_error     text,
  updated_by     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists mkt_posts_slug_uidx on public.mkt_posts (slug) where slug <> '' and status <> 'deleted';
create index if not exists mkt_posts_status_idx on public.mkt_posts (status, publish_at);
alter table public.mkt_posts enable row level security;
drop policy if exists team_all_mkt_posts on public.mkt_posts;
create policy team_all_mkt_posts on public.mkt_posts for all to authenticated using (public.is_team()) with check (public.is_team());
