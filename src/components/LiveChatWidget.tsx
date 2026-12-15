import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, MessageCircle, Send, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { LiveChatMessage, LiveChatThread } from '../types';
import { toBnDigits } from '../utils/bengali';

const VISITOR_TOKEN_KEY = 'cksb_live_chat_token_v1';
const CHAT_CACHE_KEY = 'cksb_live_chat_cache_v1';
const CHAT_PROFILE_KEY = 'cksb_live_chat_profile_v1';

interface CachedChatState {
  thread: LiveChatThread | null;
  messages: LiveChatMessage[];
  fbConnected?: boolean;
}

function loadToken(): string {
  try {
    return localStorage.getItem(VISITOR_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function saveToken(token: string) {
  try {
    localStorage.setItem(VISITOR_TOKEN_KEY, token);
  } catch {
    // ignore storage quota errors
  }
}

function loadCachedChat(): CachedChatState {
  try {
    const raw = localStorage.getItem(CHAT_CACHE_KEY);
    if (!raw) return { thread: null, messages: [] };
    const parsed = JSON.parse(raw) as Partial<CachedChatState>;
    return {
      thread: parsed.thread || null,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      fbConnected: Boolean(parsed.fbConnected),
    };
  } catch {
    return { thread: null, messages: [] };
  }
}

function saveCachedChat(next: CachedChatState) {
  try {
    localStorage.setItem(CHAT_CACHE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

function loadSavedProfile(): { name: string; phone: string } {
  try {
    const raw = localStorage.getItem(CHAT_PROFILE_KEY);
    if (!raw) return { name: '', phone: '' };
    const parsed = JSON.parse(raw) as { name?: string; phone?: string };
    return {
      name: typeof parsed.name === 'string' ? parsed.name : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
    };
  } catch {
    return { name: '', phone: '' };
  }
}

function saveProfile(name: string, phone: string) {
  try {
    localStorage.setItem(CHAT_PROFILE_KEY, JSON.stringify({ name, phone }));
  } catch {
    // ignore
  }
}

function getSafeExternalUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
    return null;
  } catch {
    return null;
  }
}

function formatMsgTimeBn(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });
}

export function LiveChatWidget() {
  const { state, isCloudSynced, showToast } = useStore();
  const initialCacheRef = useRef(loadCachedChat());
  const initialProfileRef = useRef(loadSavedProfile());

  const [open, setOpen] = useState(false);
  const [token, setToken] = useState<string>(() => loadToken());
  const [thread, setThread] = useState<LiveChatThread | null>(() => initialCacheRef.current.thread);
  const [messages, setMessages] = useState<LiveChatMessage[]>(() => initialCacheRef.current.messages);
  const [fbConnected, setFbConnected] = useState<boolean>(
    () => Boolean(initialCacheRef.current.fbConnected),
  );
  const [visitorName, setVisitorName] = useState<string>(() => initialProfileRef.current.name);
  const [visitorPhone, setVisitorPhone] = useState<string>(() => initialProfileRef.current.phone);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const safeFacebookUrl = getSafeExternalUrl(state.settings.facebookUrl);

  const markRead = useCallback(
    async (tok: string) => {
      if (!tok || !isCloudSynced) return;
      try {
        await fetch('/api/chat/read', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: tok }),
        });
        setThread((prev) => (prev ? { ...prev, unreadByVisitor: 0 } : prev));
      } catch {
        // ignore network hiccup
      }
    },
    [isCloudSynced],
  );

  const syncSession = useCallback(
    async (activeToken?: string) => {
      if (!isCloudSynced) return;
      const tok = activeToken ?? token;
      try {
        const qs = tok ? `?token=${encodeURIComponent(tok)}` : '';
        const res = await fetch(`/api/chat/session${qs}`);
        if (!res.ok) return;
        const body = (await res.json().catch(() => null)) as {
          hasThread?: boolean;
          thread?: LiveChatThread | null;
          messages?: LiveChatMessage[];
          fbConnected?: boolean;
        } | null;
        if (!body) return;
        const nextFbConnected = Boolean(body.fbConnected);
        setFbConnected(nextFbConnected);
        if (body.hasThread && body.thread) {
          const nextMsgs = Array.isArray(body.messages) ? body.messages : [];
          setThread(body.thread);
          setMessages(nextMsgs);
          saveCachedChat({
            thread: body.thread,
            messages: nextMsgs,
            fbConnected: nextFbConnected,
          });
          if (open && body.thread.unreadByVisitor > 0 && tok) {
            void markRead(tok);
          }
        }
      } catch {
        // ignore offline polling failure
      }
    },
    [isCloudSynced, token, open, markRead],
  );

  useEffect(() => {
    void syncSession();
  }, [syncSession]);

  useEffect(() => {
    if (!isCloudSynced) return;
    if (!open && !token) return;
    const intervalMs = open ? 4000 : 25000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncSession();
      }
    }, intervalMs);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void syncSession();
      }
    };
    const onExternalChatUpdate = () => {
      const latestToken = loadToken();
      if (latestToken && latestToken !== token) {
        setToken(latestToken);
      }
      const cached = loadCachedChat();
      if (cached.thread) setThread(cached.thread);
      if (cached.messages.length > 0) setMessages(cached.messages);
      if (latestToken) void syncSession(latestToken);
    };
    window.addEventListener('focus', onFocusOrVisible);
    window.addEventListener('cksb-chat-updated', onExternalChatUpdate);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocusOrVisible);
      window.removeEventListener('cksb-chat-updated', onExternalChatUpdate);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [isCloudSynced, open, token, syncSession]);

  useEffect(() => {
    const onOpenLiveChat = (evt: Event) => {
      const detail = (evt as CustomEvent<{ draft?: string; name?: string; phone?: string }>).detail || {};
      setOpen(true);
      if (detail.draft) setDraft(detail.draft);
      if (detail.name && !visitorName) setVisitorName(detail.name);
      if (detail.phone && !visitorPhone) setVisitorPhone(detail.phone);
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
    };
    window.addEventListener('cksb:open-live-chat', onOpenLiveChat);
    return () => {
      window.removeEventListener('cksb:open-live-chat', onOpenLiveChat);
    };
  }, [visitorName, visitorPhone]);

  useEffect(() => {
    if (open) {
      if (token && thread && thread.unreadByVisitor > 0) {
        void markRead(token);
      }
      window.setTimeout(() => {
        listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        inputRef.current?.focus();
      }, 60);
    }
  }, [open, messages.length, token, thread, markRead]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;

    if (!isCloudSynced) {
      showToast('অফলাইন মোডে লাইভ চ্যাট পাঠানো যাচ্ছে না', 'error');
      return;
    }

    setSending(true);
    saveProfile(visitorName.trim(), visitorPhone.trim());

    try {
      const res = await fetch('/api/chat/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: token || undefined,
          name: visitorName.trim() || undefined,
          phone: visitorPhone.trim() || undefined,
          text,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        visitorToken?: string;
        thread?: LiveChatThread;
        message?: LiveChatMessage;
        fbForwarded?: boolean;
        error?: string;
      };
      if (!res.ok || !body.ok || !body.message || !body.thread) {
        showToast(body.error || 'বার্তা পাঠানো যায়নি', 'error');
        return;
      }
      if (body.visitorToken) {
        setToken(body.visitorToken);
        saveToken(body.visitorToken);
      }
      const nextFbConnected =
        typeof body.fbForwarded === 'boolean' ? body.fbForwarded || fbConnected : fbConnected;
      setFbConnected(nextFbConnected);
      const nextMsgs = [...messages.filter((m) => m.id !== body.message!.id), body.message];
      setThread(body.thread);
      setMessages(nextMsgs);
      saveCachedChat({
        thread: body.thread,
        messages: nextMsgs,
        fbConnected: nextFbConnected,
      });
      setDraft('');
    } catch {
      showToast('নেটওয়ার্ক ত্রুটি — আবার চেষ্টা করুন', 'error');
    } finally {
      setSending(false);
    }
  };

  const unreadCount = open ? 0 : thread?.unreadByVisitor || 0;

  return (
    <div className="fixed bottom-5 right-5 z-40 no-print">
      {open ? (
        <div
          role="dialog"
          aria-label="লাইভ চ্যাট"
          className="w-[calc(100vw-2.25rem)] sm:w-[375px] max-h-[78vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="bg-blue-700 text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 shrink-0" />
                <h2 className="text-sm font-bold truncate">লাইভ চ্যাট সহায়তা</h2>
                {thread?.shortCode ? (
                  <span className="text-[11px] font-semibold bg-blue-600 px-1.5 py-0.5 rounded tabular-nums">
                    #{toBnDigits(thread.shortCode)}
                  </span>
                ) : null}
              </div>
              <p className="text-[11px] text-blue-100 mt-0.5 truncate">
                {fbConnected
                  ? 'ফেসবুক পেজের সাথে যুক্ত · রিপ্লাই এখানেই পাবেন'
                  : 'আপনার বার্তা এখানে সংরক্ষিত থাকে'}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {safeFacebookUrl ? (
                <a
                  href={safeFacebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="ফেসবুক পেজ খুলুন"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-blue-600 hover:bg-blue-500 rounded-md transition-colors"
                >
                  <span>FB</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="চ্যাট বন্ধ করুন"
                className="p-1.5 rounded-lg hover:bg-blue-600 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages area */}
          <div className="flex-1 min-h-[240px] max-h-[380px] overflow-y-auto bg-slate-50 px-3.5 py-3 space-y-2.5">
            {messages.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600 space-y-2">
                <p className="font-semibold text-slate-900">
                  আসসালামু আলাইকুম! চিরকুমার সংঘ বাংলাদেশ-এ স্বাগতম।
                </p>
                <p className="leading-relaxed">
                  যেকোনো প্রশ্ন বা পরামর্শ লিখুন। ট্যাব বা ব্রাউজার বন্ধ করে পরে ফিরে এলেও আপনার আগের কথোপকথন ও উত্তর দেখতে পাবেন।
                </p>
                <div className="pt-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={visitorName}
                    onChange={(e) => setVisitorName(e.target.value)}
                    placeholder="আপনার নাম (ঐচ্ছিক)"
                    maxLength={80}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
                  />
                  <input
                    type="tel"
                    value={visitorPhone}
                    onChange={(e) => setVisitorPhone(e.target.value)}
                    placeholder="মোবাইল নম্বর (ঐচ্ছিক)"
                    maxLength={30}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>
            ) : null}

            {messages.map((msg) => {
              const isVisitor = msg.sender === 'visitor';
              const isFacebook = msg.sender === 'facebook';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isVisitor ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-xs whitespace-pre-wrap break-words ${
                      isVisitor
                        ? 'bg-blue-700 text-white rounded-br-sm'
                        : isFacebook
                          ? 'bg-white border border-blue-200 text-slate-800 rounded-bl-sm'
                          : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                    }`}
                  >
                    {!isVisitor ? (
                      <p className="text-[10px] font-bold text-blue-700 mb-0.5">
                        {msg.senderName || (isFacebook ? 'ফেসবুক পেজ' : 'এডমিন')}
                        {isFacebook ? ' · Messenger' : ''}
                      </p>
                    ) : null}
                    <p>{msg.text}</p>
                  </div>
                  <span className="text-[10px] text-slate-400 mt-0.5 px-1 tabular-nums">
                    {formatMsgTimeBn(msg.createdAt)}
                  </span>
                </div>
              );
            })}
            <div ref={listEndRef} />
          </div>

          {/* Input composer */}
          <form
            onSubmit={handleSend}
            className="border-t border-slate-200 bg-white px-3 py-2.5 flex items-center gap-2 shrink-0"
          >
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="আপনার মেসেজ লিখুন..."
              maxLength={1500}
              className="flex-1 min-w-0 px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={!draft.trim() || sending}
              aria-label="পাঠান"
              className="inline-flex items-center justify-center px-3.5 py-2 min-h-[38px] rounded-xl bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="লাইভ চ্যাট খুলুন"
          className="relative inline-flex items-center gap-2 px-4 py-3 rounded-full bg-blue-700 text-white text-xs sm:text-sm font-semibold shadow-lg hover:bg-blue-800 transition-colors cursor-pointer"
        >
          <MessageCircle className="w-5 h-5 shrink-0" />
          <span>লাইভ চ্যাট</span>
          {unreadCount > 0 ? (
            <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-red-600 text-white text-[11px] font-bold tabular-nums">
              {toBnDigits(unreadCount)}
            </span>
          ) : null}
        </button>
      )}
    </div>
  );
}
