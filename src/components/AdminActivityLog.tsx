import { useState } from 'react';
import { CheckCircle2, Clock, Copy, RefreshCw, Undo2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ModeratorActionType, ModeratorEntityType } from '../types';
import { toBnDigits } from '../utils/bengali';

export const SUPABASE_MIGRATION_SQL = `alter table public.admins add column if not exists role text not null default 'admin';
alter table public.site_settings add column if not exists hero_images jsonb not null default '[]'::jsonb;
alter table public.notices add column if not exists image_url text;
alter table public.notices add column if not exists images jsonb not null default '[]'::jsonb;
alter table public.events add column if not exists pdf_name text;
alter table public.events add column if not exists pdf_data_url text;
alter table public.events add column if not exists images jsonb not null default '[]'::jsonb;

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

alter table public.news add column if not exists images jsonb not null default '[]'::jsonb;

create index if not exists idx_news_created_at on public.news (created_at desc);
alter table public.news enable row level security;
grant all privileges on table public.news to service_role;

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

create index if not exists idx_mod_activities_created_at on public.moderator_activities (created_at desc);
alter table public.moderator_activities enable row level security;
grant all privileges on table public.moderator_activities to service_role;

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

create index if not exists idx_member_edit_requests_status_created on public.member_edit_requests (status, created_at desc);
alter table public.member_edit_requests enable row level security;
grant all privileges on table public.member_edit_requests to service_role;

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

create index if not exists idx_polls_created_at on public.polls (created_at desc);
create index if not exists idx_poll_votes_poll_id on public.poll_votes (poll_id);
alter table public.polls enable row level security;
alter table public.poll_votes enable row level security;
grant all privileges on table public.polls to service_role;
grant all privileges on table public.poll_votes to service_role;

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

alter table public.push_subscriptions enable row level security;
alter table public.push_config enable row level security;
grant all privileges on table public.push_subscriptions to service_role;
grant all privileges on table public.push_config to service_role;

create table if not exists public.live_chat_threads (
  id text primary key,
  short_code text not null,
  visitor_token_hash text not null unique,
  visitor_name text not null default 'অতিথি',
  visitor_phone text,
  source text not null default 'website' check (source in ('website', 'messenger')),
  fb_psid text,
  status text not null default 'open' check (status in ('open', 'closed')),
  last_message text not null default '',
  last_sender text not null default 'visitor' check (last_sender in ('visitor', 'admin', 'facebook')),
  unread_by_admin integer not null default 0,
  unread_by_visitor integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.live_chat_messages (
  id text primary key,
  thread_id text not null,
  sender text not null check (sender in ('visitor', 'admin', 'facebook')),
  sender_name text not null default '',
  text text not null,
  fb_mid text,
  created_at timestamptz not null default now()
);

create table if not exists public.live_chat_fb_config (
  id integer primary key check (id = 1),
  admin_psid text,
  page_name text,
  link_code text,
  link_code_expires_at timestamptz,
  last_webhook_at timestamptz,
  last_forwarded_at timestamptz,
  last_error text
);

create index if not exists idx_live_chat_threads_updated on public.live_chat_threads (updated_at desc);
create index if not exists idx_live_chat_messages_thread on public.live_chat_messages (thread_id, created_at asc);
create index if not exists idx_live_chat_messages_fb_mid on public.live_chat_messages (fb_mid);
alter table public.live_chat_threads enable row level security;
alter table public.live_chat_messages enable row level security;
alter table public.live_chat_fb_config enable row level security;
grant all privileges on table public.live_chat_threads to service_role;
grant all privileges on table public.live_chat_messages to service_role;
grant all privileges on table public.live_chat_fb_config to service_role;
notify pgrst, 'reload schema';`;

const ACTION_LABEL: Record<ModeratorActionType, { text: string; color: string }> = {
  create: { text: 'নতুন যোগ', color: 'text-emerald-700' },
  update: { text: 'সম্পাদনা', color: 'text-blue-700' },
  delete: { text: 'মুছে ফেলা', color: 'text-red-700' },
  bulk_add: { text: 'বাল্ক যোগ', color: 'text-indigo-700' },
  bulk_remove: { text: 'বাল্ক অপসারণ', color: 'text-orange-700' },
};

const ENTITY_LABEL: Record<ModeratorEntityType, string> = {
  member: 'সদস্য',
  notice: 'নোটিশ',
  event: 'ইভেন্ট',
  news: 'নিউজ',
  committee: 'কমিটি',
  committee_member: 'কমিটি সদস্য',
  notification: 'বিজ্ঞপ্তি',
  contact_message: 'বার্তা',
  poll: 'ভোট ও পোল',
};

function formatDateTimeBn(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return toBnDigits(iso);
  return d.toLocaleString('bn-BD', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getRemainingLabel(expiresAt: string): { expired: boolean; text: string } {
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (diffMs <= 0) return { expired: true, text: '৭ দিনের মেয়াদ শেষ' };
  const hours = Math.ceil(diffMs / (1000 * 60 * 60));
  if (hours < 24) return { expired: false, text: `বাকি ${toBnDigits(hours)} ঘণ্টা` };
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return { expired: false, text: `বাকি ${toBnDigits(days)} দিন` };
}

export function SchemaMigrationNotice() {
  const { showToast } = useStore();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_MIGRATION_SQL);
      setCopied(true);
      showToast('SQL কপি হয়েছে — Supabase SQL Editor-এ পেস্ট করে Run করুন');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      showToast('কপি করা যায়নি, ম্যানুয়ালি সিলেক্ট করুন', 'error');
    }
  };

  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-amber-950">ডাটাবেস আপডেট প্রয়োজন (একবারই করতে হবে)</h3>
          <p className="text-xs text-amber-900 mt-0.5">
            হোমপেজ স্লাইডশো, মডারেটর রোল ও ৭ দিনের অ্যাক্টিভিটি লগ চালু করতে Supabase → SQL Editor-এ নিচের SQL টি পেস্ট করে Run করুন।
          </p>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5" />
          <span>{copied ? 'কপি হয়েছে' : 'SQL কপি করুন'}</span>
        </button>
      </div>
      <pre className="text-[11px] leading-relaxed bg-slate-900 text-slate-100 p-3 rounded-lg overflow-x-auto select-all">
        {SUPABASE_MIGRATION_SQL}
      </pre>
    </div>
  );
}

export function AdminActivityLog() {
  const {
    moderatorActivities,
    schemaPending,
    refreshModeratorActivities,
    restoreModeratorActivity,
    showToast,
  } = useStore();
  const [filter, setFilter] = useState<'all' | 'active' | 'restored' | 'expired'>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const filtered = moderatorActivities.filter((act) => {
    const expired = new Date(act.expiresAt).getTime() <= Date.now();
    if (filter === 'active') return !act.restoredAt && !expired;
    if (filter === 'restored') return Boolean(act.restoredAt);
    if (filter === 'expired') return !act.restoredAt && expired;
    return true;
  });

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshModeratorActivities();
    setRefreshing(false);
  };

  const handleRestore = async (id: string) => {
    setRestoringId(id);
    const res = await restoreModeratorActivity(id);
    setRestoringId(null);
    if (!res.ok) {
      showToast(res.error || 'রিস্টোর করা যায়নি', 'error');
      return;
    }
    showToast('পরিবর্তনটি সফলভাবে আগের অবস্থায় ফিরিয়ে আনা হয়েছে');
  };

  return (
    <div className="space-y-5">
      {schemaPending ? <SchemaMigrationNotice /> : null}

      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">মডারেটর অ্যাক্টিভিটি</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              মডারেটরদের সকল যোগ, সম্পাদনা ও মুছে ফেলার ইতিহাস এখানে সংরক্ষিত থাকে। ৭ দিনের মধ্যে এক ক্লিকে আনডু (রিস্টোর) করা যাবে।
            </p>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>রিফ্রেশ</span>
          </button>
        </div>

        {/* Filter bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
          {(
            [
              { id: 'all', label: 'সব' },
              { id: 'active', label: 'রিস্টোরযোগ্য' },
              { id: 'restored', label: 'রিস্টোরকৃত' },
              { id: 'expired', label: 'মেয়াদ শেষ' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                filter === f.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            এই তালিকায় এখনও কোনো মডারেটর অ্যাক্টিভিটি নেই।
          </div>
        ) : (
          <ul className="divide-y divide-slate-200">
            {filtered.map((act) => {
              const actionMeta = ACTION_LABEL[act.action] || {
                text: act.action,
                color: 'text-slate-700',
              };
              const entityText = ENTITY_LABEL[act.entityType] || act.entityType;
              const remaining = getRemainingLabel(act.expiresAt);
              const canRestore = !act.restoredAt && !remaining.expired;

              return (
                <li
                  key={act.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className={`font-bold ${actionMeta.color}`}>{actionMeta.text}</span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-medium text-slate-600">{entityText}</span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-500">
                        মডারেটর: <strong className="text-slate-800">{act.actorUsername}</strong>
                      </span>
                    </div>

                    <p className="text-sm font-semibold text-slate-900 break-words">
                      {act.summary}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                      <span>{formatDateTimeBn(act.createdAt)}</span>
                      {!act.restoredAt ? (
                        <span
                          className={`inline-flex items-center gap-1 ${
                            remaining.expired ? 'text-slate-400' : 'text-amber-700 font-medium'
                          }`}
                        >
                          <Clock className="w-3 h-3" />
                          {remaining.text}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="shrink-0">
                    {act.restoredAt ? (
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>রিস্টোরকৃত ({act.restoredBy || 'এডমিন'})</span>
                      </div>
                    ) : canRestore ? (
                      <button
                        type="button"
                        disabled={restoringId === act.id}
                        onClick={() => handleRestore(act.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        <span>{restoringId === act.id ? 'রিস্টোর হচ্ছে...' : 'আনডু করুন'}</span>
                      </button>
                    ) : (
                      <span className="text-xs font-medium text-slate-400">মেয়াদ শেষ</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
