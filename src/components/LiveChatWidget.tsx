import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, MessageCircle, Send, UserCheck, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { LiveChatMessage, LiveChatThread } from '../types';
import { toBnDigits } from '../utils/bengali';
import { MemberAvatar } from './MemberAvatar';
import { ResilientImage } from './ResilientImage';
import {
  LiveChatImageLightbox,
  LiveChatMediaButtons,
  LiveChatMessageContent,
  LiveChatPendingMediaBar,
  useLiveChatMediaComposer,
} from './LiveChatMedia';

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

function clearStoredChat(clearTokenToo = false) {
  try {
    localStorage.removeItem(CHAT_CACHE_KEY);
    if (clearTokenToo) {
      localStorage.removeItem(VISITOR_TOKEN_KEY);
    }
  } catch {
    // ignore
  }
}

function isThreadExpired(t: LiveChatThread | null | undefined): boolean {
  if (!t?.expiresAt) return false;
  const ts = new Date(t.expiresAt).getTime();
  return Number.isFinite(ts) && ts <= Date.now();
}

function loadCachedChat(): CachedChatState {
  try {
    const raw = localStorage.getItem(CHAT_CACHE_KEY);
    if (!raw) return { thread: null, messages: [] };
    const parsed = JSON.parse(raw) as Partial<CachedChatState>;
    if (parsed.thread && isThreadExpired(parsed.thread)) {
      clearStoredChat(true);
      return { thread: null, messages: [], fbConnected: Boolean(parsed.fbConnected) };
    }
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

function loadSavedProfile(): { name: string; memberNo: string } {
  try {
    const raw = localStorage.getItem(CHAT_PROFILE_KEY);
    if (!raw) return { name: '', memberNo: '' };
    const parsed = JSON.parse(raw) as { name?: string; memberNo?: string };
    return {
      name: typeof parsed.name === 'string' ? parsed.name : '',
      memberNo: typeof parsed.memberNo === 'string' ? parsed.memberNo : '',
    };
  } catch {
    return { name: '', memberNo: '' };
  }
}

function saveProfile(name: string, memberNo: string) {
  try {
    localStorage.setItem(CHAT_PROFILE_KEY, JSON.stringify({ name, memberNo }));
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
  const { state, isCloudSynced, currentMemberAuth, getMemberAuthHeaders, showToast } = useStore();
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
  const [visitorMemberNo, setVisitorMemberNo] = useState<string>(
    () => initialProfileRef.current.memberNo,
  );
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  const handleMediaError = useCallback((msg: string) => showToast(msg, 'error'), [showToast]);
  const media = useLiveChatMediaComposer(handleMediaError);

  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const threadUpdatedAtRef = useRef<string>('');
  const hasMessagesRef = useRef<boolean>(false);

  useEffect(() => {
    threadUpdatedAtRef.current = thread?.updatedAt || '';
    hasMessagesRef.current = messages.length > 0;
  }, [thread?.updatedAt, messages.length]);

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
      // Do not hit the backend for casual visitors who neither have a chat nor opened the widget
      if (!tok && !open) return;
      try {
        const params = new URLSearchParams();
        if (tok) params.set('token', tok);
        if (tok && hasMessagesRef.current && threadUpdatedAtRef.current && !activeToken) {
          params.set('knownUpdatedAt', threadUpdatedAtRef.current);
        }
        const qs = params.toString() ? `?${params.toString()}` : '';
        const res = await fetch(`/api/chat/session${qs}`, {
          headers: currentMemberAuth ? getMemberAuthHeaders() : undefined,
          credentials: 'include',
        });
        if (!res.ok) return;
        const body = (await res.json().catch(() => null)) as {
          hasThread?: boolean;
          unchanged?: boolean;
          expired?: boolean;
          thread?: LiveChatThread | null;
          messages?: LiveChatMessage[];
          fbConnected?: boolean;
        } | null;
        if (!body) return;
        const nextFbConnected = Boolean(body.fbConnected);
        setFbConnected(nextFbConnected);
        if (body.hasThread && body.thread && !isThreadExpired(body.thread)) {
          if (body.unchanged) {
            setThread(body.thread);
            return;
          }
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
        } else if (tok && body.hasThread === false) {
          setThread(null);
          setMessages([]);
          if (body.expired) {
            setToken('');
            clearStoredChat(true);
          } else {
            saveCachedChat({ thread: null, messages: [], fbConnected: nextFbConnected });
          }
        }
      } catch {
        // ignore offline polling failure
      }
    },
    [isCloudSynced, token, open, markRead, currentMemberAuth, getMemberAuthHeaders],
  );

  // Enforce 12-hour client-side auto-expiry even if device is offline
  useEffect(() => {
    if (!thread?.expiresAt) return;
    const msLeft = new Date(thread.expiresAt).getTime() - Date.now();
    if (msLeft <= 0) {
      setThread(null);
      setMessages([]);
      setToken('');
      clearStoredChat(true);
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setThread(null);
      setMessages([]);
      setToken('');
      clearStoredChat(true);
    }, Math.min(msLeft, 2_147_000_000));
    return () => window.clearTimeout(timeoutId);
  }, [thread?.expiresAt]);

  useEffect(() => {
    if (!open && !token) return;
    void syncSession();
  }, [open, token, syncSession]);

  useEffect(() => {
    if (!isCloudSynced) return;
    if (!open && !token) return;
    const timer = open
      ? window.setInterval(() => {
          if (document.visibilityState === 'visible') {
            void syncSession();
          }
        }, 60_000)
      : null;
    const onFocusOrVisible = () => {
      if (open && document.visibilityState === 'visible') {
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
      if (timer !== null) window.clearInterval(timer);
      window.removeEventListener('focus', onFocusOrVisible);
      window.removeEventListener('cksb-chat-updated', onExternalChatUpdate);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [isCloudSynced, open, token, syncSession]);

  useEffect(() => {
    const onOpenLiveChat = (evt: Event) => {
      const detail =
        (evt as CustomEvent<{ draft?: string; name?: string; phone?: string; memberNo?: string }>)
          .detail || {};
      setOpen(true);
      if (detail.draft) setDraft(detail.draft);
      if (detail.name && !visitorName) setVisitorName(detail.name);
      if (detail.memberNo && !visitorMemberNo) setVisitorMemberNo(detail.memberNo);
      window.setTimeout(() => {
        inputRef.current?.focus({ preventScroll: true });
      }, 100);
    };
    window.addEventListener('cksb:open-live-chat', onOpenLiveChat);
    return () => {
      window.removeEventListener('cksb:open-live-chat', onOpenLiveChat);
    };
  }, [visitorName, visitorMemberNo]);

  useEffect(() => {
    if (open) {
      if (token && thread && thread.unreadByVisitor > 0) {
        void markRead(token);
      }
      window.setTimeout(() => {
        const box = messagesScrollRef.current;
        if (box) {
          box.scrollTop = box.scrollHeight;
        }
        inputRef.current?.focus({ preventScroll: true });
      }, 60);
    }
  }, [open, messages.length, token, thread, markRead]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if ((!text && !media.hasPendingMedia) || sending || media.recording || media.processingImage) return;

    if (!isCloudSynced) {
      showToast('অফলাইন মোডে লাইভ চ্যাট পাঠানো যাচ্ছে না', 'error');
      return;
    }

    setSending(true);
    if (!currentMemberAuth) {
      saveProfile(visitorName.trim(), visitorMemberNo.trim());
    }

    try {
      const headers = currentMemberAuth
        ? getMemberAuthHeaders()
        : { 'Content-Type': 'application/json' };
      const res = await fetch('/api/chat/messages', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          token: token || undefined,
          name: currentMemberAuth ? undefined : visitorName.trim() || undefined,
          memberNo: currentMemberAuth ? undefined : visitorMemberNo.trim() || undefined,
          text,
          imageUrl: media.pendingImage || undefined,
          audioUrl: media.pendingAudio?.url || undefined,
          audioDurationSec: media.pendingAudio?.durationSec,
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
      media.clearPendingMedia();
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

          {/* Logged-in Member Identity Strip */}
          {currentMemberAuth ? (
            <div className="px-3.5 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center gap-2.5 shrink-0">
              <MemberAvatar
                src={currentMemberAuth.photoUrl}
                photoVisible={currentMemberAuth.photoVisible}
                alt={currentMemberAuth.name}
                className="w-8 h-8 rounded-full border border-emerald-300 bg-white shrink-0"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-slate-900 truncate flex items-center gap-1">
                  <span>{currentMemberAuth.name}</span>
                  <UserCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                </p>
                <p className="text-[11px] text-emerald-800 tabular-nums truncate">
                  সদস্য নং: {currentMemberAuth.memberNo} · নাম, সদস্য নং ও ছবি এডমিন দেখবেন
                </p>
              </div>
            </div>
          ) : null}

          {/* Messages area */}
          <div
            ref={messagesScrollRef}
            className="flex-1 min-h-[240px] max-h-[380px] overflow-y-auto bg-slate-50 px-3.5 py-3 space-y-2.5"
          >
            {messages.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs text-slate-600 space-y-2">
                <p className="font-semibold text-slate-900">
                  আসসালামু আলাইকুম! চিরকুমার সংঘ বাংলাদেশ-এ স্বাগতম।
                </p>
                <p className="leading-relaxed">
                  {currentMemberAuth
                    ? 'আপনি সদস্য হিসেবে লগইন করা আছেন। নিচে আপনার প্রশ্ন বা বার্তা লিখুন — এডমিন আপনার নাম, সদস্য নং ও ছবি সহ মেসেজ দেখতে পাবেন।'
                    : 'যেকোনো প্রশ্ন বা পরামর্শ লিখুন। সদস্য না হলেও বা নাম ও সদস্য নং না লিখেও সরাসরি মেসেজ পাঠাতে পারবেন।'}
                </p>
                {!currentMemberAuth ? (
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
                      type="text"
                      value={visitorMemberNo}
                      onChange={(e) => setVisitorMemberNo(e.target.value)}
                      placeholder="সদস্য নং (ঐচ্ছিক)"
                      maxLength={40}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-600"
                    />
                  </div>
                ) : null}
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
                    <LiveChatMessageContent
                      msg={msg}
                      isSelfSide={isVisitor}
                      onPreviewImage={setLightboxImage}
                    />
                  </div>
                  <span className="text-[10px] text-slate-400 mt-0.5 px-1 tabular-nums">
                    {formatMsgTimeBn(msg.createdAt)}
                  </span>
                </div>
              );
            })}
          </div>

          <LiveChatPendingMediaBar
            pendingImage={media.pendingImage}
            pendingAudio={media.pendingAudio}
            processingImage={media.processingImage}
            recording={media.recording}
            recordSeconds={media.recordSeconds}
            onClear={media.clearPendingMedia}
            onStopRecording={media.stopRecording}
            onCancelRecording={media.cancelRecording}
          />

          {/* Input composer */}
          <form
            onSubmit={handleSend}
            className="border-t border-slate-200 bg-white px-2.5 py-2 flex items-center gap-1.5 shrink-0"
          >
            <LiveChatMediaButtons
              fileInputRef={media.fileInputRef}
              recording={media.recording}
              disabled={sending || media.processingImage}
              onOpenImagePicker={media.openImagePicker}
              onFileChange={media.handleImageFileChange}
              onStartRecording={() => void media.startRecording()}
              onStopRecording={media.stopRecording}
            />
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={media.hasPendingMedia ? 'ক্যাপশন লিখুন (ঐচ্ছিক)...' : 'আপনার মেসেজ লিখুন...'}
              maxLength={1500}
              className="flex-1 min-w-0 px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={
                (!draft.trim() && !media.hasPendingMedia) ||
                sending ||
                media.recording ||
                media.processingImage
              }
              aria-label="পাঠান"
              className="inline-flex items-center justify-center px-3 py-2 min-h-[38px] rounded-xl bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 transition-colors"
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
      <LiveChatImageLightbox imageUrl={lightboxImage} onClose={() => setLightboxImage(null)} />
    </div>
  );
}
