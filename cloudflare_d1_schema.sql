-- Chirokumar Sangha Bangladesh — Cloudflare D1 (SQLite) Schema
-- Run this once inside Cloudflare Dashboard -> Workers & Pages -> D1 -> Your DB -> Console
-- (or via Wrangler CLI: npx wrangler d1 execute <DB_NAME> --remote --file=cloudflare_d1_schema.sql)

CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  member_no TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  age INTEGER NOT NULL CHECK (age >= 16 AND age <= 100),
  profession TEXT NOT NULL,
  area TEXT NOT NULL,
  blood_group TEXT,
  education TEXT,
  phone TEXT,
  email TEXT,
  hobbies TEXT,
  about TEXT,
  photo_url TEXT,
  photo_visible INTEGER NOT NULL DEFAULT 1,
  joined_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS committees (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  term TEXT,
  assignments TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  time TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  images TEXT NOT NULL DEFAULT '[]',
  pdf_name TEXT,
  pdf_data_url TEXT,
  rsvp_count INTEGER NOT NULL DEFAULT 0 CHECK (rsvp_count >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS notices (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  time TEXT,
  location TEXT,
  image_url TEXT,
  images TEXT NOT NULL DEFAULT '[]',
  pdf_name TEXT,
  pdf_data_url TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS news (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'সংবাদ',
  author TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  images TEXT NOT NULL DEFAULT '[]',
  published_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  link TEXT,
  inserted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  number TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('ব্যক্তিগত', 'এজেন্ট')),
  accent_hex TEXT NOT NULL DEFAULT '#1D4ED8'
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  inserted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'moderator')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS site_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  logo_url TEXT,
  hero_images TEXT NOT NULL DEFAULT '[]',
  app_download_url TEXT NOT NULL DEFAULT '',
  facebook_url TEXT NOT NULL DEFAULT 'https://www.facebook.com/profile.php?id=61576054679841',
  designer_credit TEXT NOT NULL DEFAULT 'ডিজাইনারঃ মোঃ নাজমুল সেখ'
);

CREATE TABLE IF NOT EXISTS moderator_activities (
  id TEXT PRIMARY KEY,
  actor_username TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('create', 'update', 'delete', 'bulk_add', 'bulk_remove')),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  before_data TEXT,
  after_data TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days')),
  restored_at TEXT,
  restored_by TEXT
);

CREATE TABLE IF NOT EXISTS member_edit_requests (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL,
  member_no TEXT NOT NULL,
  member_name TEXT NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  before_data TEXT NOT NULL DEFAULT '{}',
  proposed_data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  reviewed_at TEXT,
  reviewed_by TEXT,
  review_note TEXT
);

CREATE TABLE IF NOT EXISTS polls (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  description TEXT,
  options TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  closes_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS poll_votes (
  id TEXT PRIMARY KEY,
  poll_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  member_no TEXT NOT NULL,
  member_name TEXT NOT NULL,
  member_area TEXT,
  option_id TEXT NOT NULL,
  comment TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (poll_id, member_id)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  client_mode TEXT NOT NULL DEFAULT 'browser' CHECK (client_mode IN ('browser', 'pwa')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at TEXT
);

CREATE TABLE IF NOT EXISTS push_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Indexes for fast 1000+ member search & sorting
CREATE INDEX IF NOT EXISTS idx_members_area ON members (area);
CREATE INDEX IF NOT EXISTS idx_members_created_at ON members (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_members_member_no_nocase ON members (member_no COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_members_email_nocase ON members (email COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_members_phone ON members (phone);
CREATE INDEX IF NOT EXISTS idx_admins_username_nocase ON admins (username COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_notices_created_at ON notices (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_created_at ON events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_news_created_at ON news (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_inserted_at ON notifications (inserted_at DESC);
CREATE INDEX IF NOT EXISTS idx_contact_messages_inserted_at ON contact_messages (inserted_at DESC);
CREATE INDEX IF NOT EXISTS idx_mod_activities_created_at ON moderator_activities (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mod_activities_entity_type ON moderator_activities (entity_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mod_activities_entity_lookup ON moderator_activities (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_member_edit_requests_status_created ON member_edit_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_member_edit_requests_member_id ON member_edit_requests (member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_polls_created_at ON polls (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_poll_votes_poll_id ON poll_votes (poll_id);

-- Safe default seeds
INSERT OR IGNORE INTO payments (id, label, number, type, accent_hex) VALUES
  ('bkash', 'বিকাশ', '01700-000000', 'ব্যক্তিগত', '#D12053'),
  ('nagad', 'নগদ', '01800-000000', 'ব্যক্তিগত', '#EC1C24'),
  ('rocket', 'রকেট', '01900-000000', 'ব্যক্তিগত', '#8C3494');

INSERT OR IGNORE INTO site_settings (id, app_download_url, facebook_url, designer_credit) VALUES
  (1, '', 'https://www.facebook.com/profile.php?id=61576054679841', 'ডিজাইনারঃ মোঃ নাজমুল সেখ');
