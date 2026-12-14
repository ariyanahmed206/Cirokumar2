-- Chirokumar Sangha Bangladesh — Supabase PostgreSQL Schema
-- Run this once inside Supabase Dashboard -> SQL Editor -> New Query -> Run

create table if not exists public.members (
  id text primary key,
  member_no text not null unique,
  name text not null,
  age integer not null check (age >= 16 and age <= 100),
  profession text not null,
  area text not null,
  blood_group text,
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
  images jsonb not null default '[]'::jsonb,
  pdf_name text,
  pdf_data_url text,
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
  image_url text,
  images jsonb not null default '[]'::jsonb,
  pdf_name text,
  pdf_data_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.news (
  id text primary key,
  title text not null,
  summary text not null default '',
  content text not null default '',
  category text not null default 'সংবাদ',
  author text not null default '',
  image_url text,
  images jsonb not null default '[]'::jsonb,
  published_at text not null,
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
  role text not null default 'admin' check (role in ('admin', 'moderator')),
  created_at text not null
);

create table if not exists public.site_settings (
  id integer primary key check (id = 1),
  logo_url text,
  hero_images jsonb not null default '[]'::jsonb,
  app_download_url text not null default '',
  facebook_url text not null default 'https://www.facebook.com/profile.php?id=61576054679841',
  designer_credit text not null default 'ডিজাইনারঃ মোঃ নাজমুল সেখ'
);

create table if not exists public.moderator_activities (
  id text primary key,
  actor_username text not null,
  action text not null check (action in ('create', 'update', 'delete', 'bulk_add', 'bulk_remove')),
  entity_type text not null,
  entity_id text not null,
  summary text not null,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  restored_at timestamptz,
  restored_by text
);

create table if not exists public.member_edit_requests (
  id text primary key,
  member_id text not null,
  member_no text not null,
  member_name text not null,
  reason text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  before_data jsonb not null default '{}'::jsonb,
  proposed_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by text,
  review_note text
);

create table if not exists public.polls (
  id text primary key,
  question text not null,
  description text,
  options jsonb not null default '[]'::jsonb,
  status text not null default 'active' check (status in ('active', 'closed')),
  closes_at text,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.poll_votes (
  id text primary key,
  poll_id text not null,
  member_id text not null,
  member_no text not null,
  member_name text not null,
  member_area text,
  option_id text not null,
  comment text,
  created_at timestamptz not null default now(),
  unique (poll_id, member_id)
);

create table if not exists public.push_subscriptions (
  id text primary key,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  client_mode text not null default 'browser' check (client_mode in ('browser', 'pwa')),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create table if not exists public.push_config (
  id integer primary key check (id = 1),
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);

-- Safe idempotent upgrades for existing databases
alter table public.admins add column if not exists role text not null default 'admin';
alter table public.members add column if not exists blood_group text;
alter table public.site_settings add column if not exists hero_images jsonb not null default '[]'::jsonb;
alter table public.notices add column if not exists image_url text;
alter table public.notices add column if not exists images jsonb not null default '[]'::jsonb;
alter table public.events add column if not exists pdf_name text;
alter table public.events add column if not exists pdf_data_url text;
alter table public.events add column if not exists images jsonb not null default '[]'::jsonb;
alter table public.news add column if not exists images jsonb not null default '[]'::jsonb;

-- Indexes for fast 500+ member search & sorting
create index if not exists idx_members_area on public.members (area);
create index if not exists idx_members_created_at on public.members (created_at desc);
create index if not exists idx_notices_created_at on public.notices (created_at desc);
create index if not exists idx_events_created_at on public.events (created_at desc);
create index if not exists idx_news_created_at on public.news (created_at desc);
create index if not exists idx_mod_activities_created_at on public.moderator_activities (created_at desc);
create index if not exists idx_member_edit_requests_status_created on public.member_edit_requests (status, created_at desc);
create index if not exists idx_polls_created_at on public.polls (created_at desc);
create index if not exists idx_poll_votes_poll_id on public.poll_votes (poll_id);

-- Enable Row Level Security (RLS) on every table.
-- With no public anon policies, direct browser access is blocked and only
-- our authenticated Express backend (using SUPABASE_SERVICE_ROLE_KEY) can access rows.
alter table public.members enable row level security;
alter table public.committees enable row level security;
alter table public.events enable row level security;
alter table public.notices enable row level security;
alter table public.news enable row level security;
alter table public.notifications enable row level security;
alter table public.payments enable row level security;
alter table public.contact_messages enable row level security;
alter table public.admins enable row level security;
alter table public.site_settings enable row level security;
alter table public.moderator_activities enable row level security;
alter table public.member_edit_requests enable row level security;
alter table public.polls enable row level security;
alter table public.poll_votes enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.push_config enable row level security;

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
