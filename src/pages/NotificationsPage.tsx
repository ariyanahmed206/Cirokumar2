import { useEffect, useMemo, useState } from 'react';
import { CheckCheck, Eye } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatBnDate, toBnDigits } from '../utils/bengali';
import { PushNotificationCard } from '../components/PushNotificationCard';

interface NotificationsPageProps {
  navigate: (path: string) => void;
}

type FilterType = 'all' | 'unread' | 'read';

export function NotificationsPage({ navigate }: NotificationsPageProps) {
  const { state, markNotificationRead, markAllNotificationsRead, recordContentViews, showToast } =
    useStore();
  const [filter, setFilter] = useState<FilterType>('all');

  const unreadCount = state.notifications.filter((n) => !n.read).length;

  const filtered = useMemo(() => {
    if (filter === 'unread') return state.notifications.filter((n) => !n.read);
    if (filter === 'read') return state.notifications.filter((n) => n.read);
    return state.notifications;
  }, [state.notifications, filter]);

  useEffect(() => {
    if (filtered.length > 0) {
      recordContentViews(filtered.map((item) => ({ kind: 'notification', id: item.id })));
    }
  }, [filtered, recordContentViews]);

  const filterLabel = filter === 'unread' ? 'নতুন' : filter === 'read' ? 'পড়া হয়েছে' : '';

  return (
    <section className="py-12 lg:py-16">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
          <div className="space-y-1.5">
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight">আমার বিজ্ঞপ্তি</h1>
            <p className="text-sm text-slate-600 tabular-nums">
              {unreadCount > 0
                ? `আপনার ${toBnDigits(unreadCount)} টি নতুন বিজ্ঞপ্তি রয়েছে`
                : 'কোনো নতুন বিজ্ঞপ্তি নেই'}
            </p>
          </div>

          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={() => {
                markAllNotificationsRead();
                showToast('সব বিজ্ঞপ্তি পড়া হয়েছে হিসেবে চিহ্নিত করা হয়েছে');
              }}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer self-start sm:self-auto"
            >
              <CheckCheck className="w-4 h-4" />
              <span>সব পড়া হয়েছে</span>
            </button>
          ) : null}
        </div>

        {/* Website Browser & Installed PWA Push Notification Toggle */}
        <PushNotificationCard />

        {/* Interactive segmented filter tabs */}
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'all', label: 'সব' },
              { id: 'unread', label: 'নতুন' },
              { id: 'read', label: 'পড়া হয়েছে' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-4 py-1.5 min-h-[36px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-12 text-center text-sm text-slate-600">
            {filter === 'all' ? 'কোনো বিজ্ঞপ্তি নেই' : `কোনো ${filterLabel} বিজ্ঞপ্তি নেই`}
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
            {filtered.map((item) => (
              <div
                key={item.id}
                className={`p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                  item.read ? 'bg-white' : 'bg-blue-50/40'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                    <span>{formatBnDate(item.createdAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span className={item.read ? 'text-slate-500' : 'text-blue-700 font-semibold'}>
                      {item.read ? 'পড়া হয়েছে' : 'নতুন'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <Eye className="w-3.5 h-3.5 text-slate-400" />
                      <span>({toBnDigits(item.viewCount ?? 0)} জন দেখেছেন)</span>
                    </span>
                  </div>
                  <h2 className="text-base font-bold text-slate-900">{item.title}</h2>
                  <p className="text-sm text-slate-600 leading-relaxed">{item.message}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!item.read ? (
                    <button
                      type="button"
                      onClick={() => markNotificationRead(item.id)}
                      className="px-3.5 py-2 min-h-[38px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-white cursor-pointer whitespace-nowrap"
                    >
                      পড়া হয়েছে
                    </button>
                  ) : null}
                  {item.link ? (
                    <button
                      type="button"
                      onClick={() => {
                        markNotificationRead(item.id);
                        navigate(item.link!);
                      }}
                      className="px-3.5 py-2 min-h-[38px] text-xs font-semibold text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                    >
                      দেখুন →
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
