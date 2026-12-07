-- Chirokumar Sangha Bangladesh — Supabase PostgreSQL Schema
-- Run this once inside Supabase Dashboard -> SQL Editor -> New Query -> Run

create table if not exists public.members (
  id text primary key,
  member_no text not null unique,
  name text not null,
  age integer not null check (age >= 16 and age <= 100),
  profession text not null,
  area text not null,
  education text,
  phone text,
  email text,
  hobbies text,
  about text,
  photo_url text,
  photo_visible boolean not null default true,
  joined_at text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.committees (
  id text primary key,
  name text not null,
  description text not null default '',
  term text,
  assignments jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.events (
  id text primary key,
  title text not null,
  description text not null default '',
  date text not null,
  time text not null default '',
  location text not null default '',
  image_url text,
  rsvp_count integer not null default 0 check (rsvp_count >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.notices (
  id text primary key,
  title text not null,
  description text not null default '',
  date text not null,
  time text,
  location text,
  pdf_name text,
  pdf_data_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id text primary key,
  title text not null,
  message text not null,
  created_at text not null,
  link text,
  inserted_at timestamptz not null default now()
);

create table if not exists public.payments (
  id text primary key,
  label text not null,
  number text not null,
  type text not null check (type in ('ব্যক্তিগত', 'এজেন্ট')),
  accent_hex text not null default '#1D4ED8'
);

create table if not exists public.contact_messages (
  id text primary key,
  name text not null,
  email text not null,
  message text not null,
  created_at text not null,
  inserted_at timestamptz not null default now()
);

create table if not exists public.admins (
  id text primary key,
  username text not null unique,
  password_hash text not null,
  created_at text not null
);

create table if not exists public.site_settings (
  id integer primary key check (id = 1),
  logo_url text,
  app_download_url text not null default '',
  facebook_url text not null default 'https://www.facebook.com/profile.php?id=61576054679841',
  designer_credit text not null default 'ডিজাইনারঃ মোঃ নাজমুল সেখ'
);

-- Indexes for fast 500+ member search & sorting
create index if not exists idx_members_area on public.members (area);
create index if not exists idx_members_created_at on public.members (created_at desc);
create index if not exists idx_notices_date on public.notices (date desc);
create index if not exists idx_events_date on public.events (date asc);

-- Enable Row Level Security (RLS) on every table.
-- With no public anon policies, direct browser access is blocked and only
-- our authenticated Express backend (using SUPABASE_SERVICE_ROLE_KEY) can access rows.
alter table public.members enable row level security;
alter table public.committees enable row level security;
alter table public.events enable row level security;
alter table public.notices enable row level security;
alter table public.notifications enable row level security;
alter table public.payments enable row level security;
alter table public.contact_messages enable row level security;
alter table public.admins enable row level security;
alter table public.site_settings enable row level security;

-- Seed default payment rows & site settings safely
insert into public.payments (id, label, number, type, accent_hex) values
  ('bkash', 'বিকাশ', '01700-000000', 'ব্যক্তিগত', '#D12053'),
  ('nagad', 'নগদ', '01800-000000', 'ব্যক্তিগত', '#EC1C24'),
  ('rocket', 'রকেট', '01900-000000', 'ব্যক্তিগত', '#8C3494')
on conflict (id) do nothing;

insert into public.site_settings (id, app_download_url, facebook_url, designer_credit) values
  (1, '', 'https://www.facebook.com/profile.php?id=61576054679841', 'ডিজাইনারঃ মোঃ নাজমুল সেখ')
on conflict (id) do nothing;

-- Grant access ONLY to server-side service_role (keeps public/anon blocked)
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
notify pgrst, 'reload schema';
