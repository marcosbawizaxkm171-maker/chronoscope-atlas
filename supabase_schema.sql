-- Хроноскоп (Chronoscope) — Supabase PostgreSQL Schema & RLS Policies

create extension if not exists "pgcrypto";

-- 1. Исторические срезы
create table if not exists public.slices (
  id uuid primary key default gen_random_uuid(),
  exact_date text not null default '',
  year integer not null check (year >= -3000 and year <= 2100),
  month integer not null default 1 check (month >= 1 and month <= 12),
  day integer not null default 1 check (day >= 1 and day <= 31),
  is_turning_point boolean not null default false,
  era_label text not null,
  query_context text not null,
  regions_data jsonb not null default '[]'::jsonb,
  cross_links jsonb not null default '[]'::jsonb,
  birthdays_and_figures jsonb not null default '[]'::jsonb,
  future_echo jsonb not null default '{}'::jsonb,
  quiz_question jsonb not null default '{}'::jsonb,
  record_origin text not null check (record_origin in ('editorial_seed', 'user_generated')),
  owner_session_id text not null,
  is_public boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_slices_year on public.slices (year);
create index if not exists idx_slices_origin on public.slices (record_origin);

-- 2. Личные заметки и закладки пользователя
create table if not exists public.user_notes (
  id uuid primary key default gen_random_uuid(),
  slice_id uuid not null references public.slices(id) on delete cascade,
  owner_session_id text not null,
  note_text text not null default '',
  updated_at timestamptz not null default now(),
  unique (slice_id, owner_session_id)
);

-- 3. События продуктовой аналитики
create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  event_name text not null,
  session_id text not null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_analytics_event_name on public.analytics_events (event_name);
create index if not exists idx_analytics_session on public.analytics_events (session_id);

-- Включение Row Level Security (RLS)
alter table public.slices enable row level security;
alter table public.user_notes enable row level security;
alter table public.analytics_events enable row level security;

-- Политики для slices:
-- Чтение: публичные срезы или собственные срезы
create policy "slices_select_public_or_own" on public.slices
  for select using (
    is_public = true
    or owner_session_id = coalesce(current_setting('request.headers', true)::json->>'x-session-id', '')
  );

-- Создание: только user_generated и только со своим session_id
create policy "slices_insert_own" on public.slices
  for insert with check (
    record_origin = 'user_generated'
    and owner_session_id = coalesce(current_setting('request.headers', true)::json->>'x-session-id', '')
  );

-- Обновление: запрещено менять editorial_seed и чужие записи
create policy "slices_update_own_only" on public.slices
  for update using (
    record_origin = 'user_generated'
    and owner_session_id = coalesce(current_setting('request.headers', true)::json->>'x-session-id', '')
  );

-- Удаление: запрещено удалять editorial_seed и чужие записи
create policy "slices_delete_own_only" on public.slices
  for delete using (
    record_origin = 'user_generated'
    and owner_session_id = coalesce(current_setting('request.headers', true)::json->>'x-session-id', '')
  );

-- Политики для user_notes: только свои заметки
create policy "notes_all_own" on public.user_notes
  for all using (
    owner_session_id = coalesce(current_setting('request.headers', true)::json->>'x-session-id', '')
  )
  with check (
    owner_session_id = coalesce(current_setting('request.headers', true)::json->>'x-session-id', '')
  );

-- Политики для analytics_events: запись и чтение для аналитики платформы
create policy "analytics_insert_any" on public.analytics_events
  for insert with check (true);

create policy "analytics_select_any" on public.analytics_events
  for select using (true);
