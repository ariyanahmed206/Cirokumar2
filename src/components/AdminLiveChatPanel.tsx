import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  Link2,
  Link2Off,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  Settings,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { FbBridgeStatus, LiveChatMessage, LiveChatThread, Member } from '../types';
import { getInitials, toBnDigits } from '../utils/bengali';
import { ResilientImage } from './ResilientImage';
import {
  LiveChatImageLightbox,
  LiveChatMediaButtons,
  LiveChatMessageContent,
  LiveChatPendingMediaBar,
  useLiveChatMediaComposer,
} from './LiveChatMedia';

function formatShortTimeBn(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('bn-BD', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminLiveChatPanel({ onUnreadChange }: { onUnreadChange?: (count: number) => void }) {
  const { state, currentRole, isCloudSynced, getAuthHeaders, adminUpdateMemberCredentials, showToast } =
    useStore();
  const isSuperAdmin = currentRole !== 'moderator';

  const [threads, setThreads] = useState<LiveChatThread[]>([]);
  const [fbStatus, setFbStatus] = useState<FbBridgeStatus | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [query, setQuery] = useState('');
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [fbBusy, setFbBusy] = useState(false);

  const handleMediaError = useCallback((msg: string) => showToast(msg, 'error'), [showToast]);
  const media = useLiveChatMediaComposer(handleMediaError);

  // Super Admin member credential help inside Live Chat
  const [credOpen, setCredOpen] = useState(false);
  const [credMemberQuery, setCredMemberQuery] = useState('');
  const [credMember, setCredMember] = useState<Member | null>(null);
  const [credEmail, setCredEmail] = useState('');
  const [credNewPassword, setCredNewPassword] = useState('');
  const [credResetToDefault, setCredResetToDefault] = useState(false);
  const [credSendEmail, setCredSendEmail] = useState(true);
  const [credSaving, setCredSaving] = useState(false);
  const [credSavedReply, setCredSavedReply] = useState('');

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const autoCheckedSetupRef = useRef(false);

  const fetchThreads = useCallback(
    async (silent = false) => {
      if (!isCloudSynced) {
        setLoadingThreads(false);
        return;
      }
      if (!silent) setLoadingThreads(true);
      try {
        const res = await fetch('/api/admin/chat/threads', {
          headers: getAuthHeaders(),
          credentials: 'include',
        });
        if (!res.ok) return;
        const body = (await res.json().catch(() => null)) as {
          threads?: LiveChatThread[];
          fbStatus?: FbBridgeStatus;
        } | null;
        if (!body) return;
        const list = Array.isArray(body.threads) ? body.threads : [];
        setThreads(list);
        if (body.fbStatus) {
          setFbStatus(body.fbStatus);
          if (
            !autoCheckedSetupRef.current &&
            isSuperAdmin &&
            (!body.fbStatus.hasPageToken ||
              !body.fbStatus.adminPsidLinked ||
              Boolean(body.fbStatus.lastError))
          ) {
            autoCheckedSetupRef.current = true;
            setSetupOpen(true);
          }
        }
        const totalUnread = list.reduce((acc, t) => acc + (t.unreadByAdmin || 0), 0);
        onUnreadChange?.(totalUnread);
        setSelectedId((prev) => (prev && list.some((t) => t.id === prev) ? prev : null));
      } catch {
        // ignore transient errors
      } finally {
        if (!silent) setLoadingThreads(false);
      }
    },
    [isCloudSynced, getAuthHeaders, onUnreadChange],
  );

  const fetchThreadMessages = useCallback(
    async (threadId: string, silent = false) => {
      if (!isCloudSynced || !threadId) return;
      if (!silent) setLoadingMessages(true);
      try {
        const res = await fetch(`/api/admin/chat/threads/${encodeURIComponent(threadId)}/messages`, {
          headers: getAuthHeaders(),
          credentials: 'include',
        });
        if (!res.ok) return;
        const body = (await res.json().catch(() => null)) as {
          thread?: LiveChatThread;
          messages?: LiveChatMessage[];
        } | null;
        if (!body) return;
        if (Array.isArray(body.messages)) {
          setMessages(body.messages);
        }
        if (body.thread) {
          setThreads((prev) =>
            prev.map((t) => (t.id === body.thread!.id ? { ...t, ...body.thread! } : t)),
          );
        }
      } catch {
        // ignore
      } finally {
        if (!silent) setLoadingMessages(false);
      }
    },
    [isCloudSynced, getAuthHeaders],
  );

  useEffect(() => {
    void fetchThreads();
  }, [fetchThreads]);

  useEffect(() => {
    setCredOpen(false);
    setCredMember(null);
    setCredEmail('');
    setCredNewPassword('');
    setCredResetToDefault(false);
    setCredSavedReply('');
    media.cancelRecording();
    media.clearPendingMedia();
    if (selectedId) {
      void fetchThreadMessages(selectedId);
    } else {
      setMessages([]);
    }
  }, [selectedId, fetchThreadMessages, media.cancelRecording, media.clearPendingMedia]);

  const credMatchedMembers = useMemo(() => {
    const raw = credMemberQuery.trim().toLowerCase();
    const norm = raw.replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d).toString());
    if (!norm) return state.members.slice(0, 6);
    return state.members
      .filter(
        (m) =>
          m.name.toLowerCase().includes(norm) ||
          m.memberNo.toLowerCase().includes(norm) ||
          (m.phone || '').toLowerCase().includes(norm) ||
          (m.email || '').toLowerCase().includes(norm),
      )
      .slice(0, 6);
  }, [credMemberQuery, state.members]);

  const handleSaveMemberCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!credMember) return;
    if (!credResetToDefault && credNewPassword.trim() && credNewPassword.trim().length < 4) {
      showToast('নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে', 'error');
      return;
    }
    setCredSaving(true);
    try {
      const res = await adminUpdateMemberCredentials(credMember.id, {
        email: credEmail.trim(),
        ...(credResetToDefault
          ? { resetToDefault: true }
          : credNewPassword.trim()
            ? { newPassword: credNewPassword.trim() }
            : {}),
        sendEmail: credSendEmail,
      });
      if (!res.ok) return;
      const updatedMember = res.member || credMember;
      setCredMember(updatedMember);
      const pwUsed = credResetToDefault ? '১২৩৪' : credNewPassword.trim();
      const parts: string[] = [
        `আসসালামু আলাইকুম ${updatedMember.name} (${updatedMember.memberNo}), আপনার অ্যাকাউন্ট তথ্য আপডেট করা হয়েছে।`,
      ];
      if (credEmail.trim()) parts.push(`ইমেইল: ${credEmail.trim()}`);
      if (pwUsed) parts.push(`নতুন পাসওয়ার্ড: ${pwUsed}`);
      parts.push('লগইন করে সদস্য ড্যাশবোর্ড থেকে পাসওয়ার্ড পরিবর্তন করতে পারবেন।');
      const suggested = parts.join(' ');
      setCredSavedReply(suggested);
      setCredNewPassword('');
      setCredResetToDefault(false);
      if (res.emailed) {
        showToast('ইমেইল ও পাসওয়ার্ড আপডেট হয়েছে এবং সদস্যের ইমেইলেও পাঠানো হয়েছে');
      } else {
        showToast('ইমেইল ও পাসওয়ার্ড আপডেট হয়েছে');
      }
    } finally {
      setCredSaving(false);
    }
  };

  useEffect(() => {
    if (!isCloudSynced) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchThreads(true);
        if (selectedId) void fetchThreadMessages(selectedId, true);
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [isCloudSynced, selectedId, fetchThreads, fetchThreadMessages]);

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, selectedId]);

  const filteredThreads = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.visitorName.toLowerCase().includes(q) ||
        t.shortCode.toLowerCase().includes(q) ||
        (t.memberNo && t.memberNo.toLowerCase().includes(q)) ||
        (t.memberName && t.memberName.toLowerCase().includes(q)) ||
        (t.visitorMemberNo && t.visitorMemberNo.toLowerCase().includes(q)) ||
        (t.visitorPhone && t.visitorPhone.toLowerCase().includes(q)) ||
        t.lastMessage.toLowerCase().includes(q),
    );
  }, [threads, query]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === selectedId) || null,
    [threads, selectedId],
  );

  const totalUnread = useMemo(
    () => threads.reduce((acc, t) => acc + (t.unreadByAdmin || 0), 0),
    [threads],
  );

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !activeThread ||
      (!replyDraft.trim() && !media.hasPendingMedia) ||
      sendingReply ||
      media.recording ||
      media.processingImage
    ) {
      return;
    }
    setSendingReply(true);
    try {
      const res = await fetch(
        `/api/admin/chat/threads/${encodeURIComponent(activeThread.id)}/reply`,
        {
          method: 'POST',
          headers: getAuthHeaders(),
          credentials: 'include',
          body: JSON.stringify({
            text: replyDraft.trim(),
            imageUrl: media.pendingImage || undefined,
            audioUrl: media.pendingAudio?.url || undefined,
            audioDurationSec: media.pendingAudio?.durationSec,
          }),
        },
      );
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        thread?: LiveChatThread;
        message?: LiveChatMessage;
        fbDeliveryError?: string;
        error?: string;
      };
      if (!res.ok || !body.ok || !body.message) {
        showToast(body.error || 'উত্তর পাঠানো যায়নি', 'error');
        return;
      }
      setMessages((prev) => [...prev, body.message!]);
      if (body.thread) {
        setThreads((prev) => prev.map((t) => (t.id === body.thread!.id ? body.thread! : t)));
      }
      setReplyDraft('');
      media.clearPendingMedia();
      if (body.fbDeliveryError) {
        showToast(`ওয়েবসাইটে সংরক্ষিত, তবে ফেসবুকে পাঠানো যায়নি: ${body.fbDeliveryError}`, 'info');
      }
    } catch {
      showToast('নেটওয়ার্ক ত্রুটি', 'error');
    } finally {
      setSendingReply(false);
    }
  };

  const handleToggleStatus = async (thread: LiveChatThread) => {
    const nextStatus = thread.status === 'closed' ? 'open' : 'closed';
    try {
      const res = await fetch(
        `/api/admin/chat/threads/${encodeURIComponent(thread.id)}/status`,
        {
          method: 'PUT',
          headers: getAuthHeaders(),
          credentials: 'include',
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      const body = (await res.json().catch(() => ({}))) as { thread?: LiveChatThread };
      if (res.ok && body.thread) {
        setThreads((prev) => prev.map((t) => (t.id === body.thread!.id ? body.thread! : t)));
        showToast(nextStatus === 'closed' ? 'চ্যাট বন্ধ করা হয়েছে' : 'চ্যাট পুনরায় খোলা হয়েছে');
      }
    } catch {
      showToast('স্ট্যাটাস পরিবর্তন করা যায়নি', 'error');
    }
  };

  const handleDeleteThread = async (thread: LiveChatThread) => {
    try {
      const res = await fetch(`/api/admin/chat/threads/${encodeURIComponent(thread.id)}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        credentials: 'include',
      });
      if (!res.ok) {
        showToast('মুছে ফেলা যায়নি', 'error');
        return;
      }
      setThreads((prev) => {
        const remaining = prev.filter((t) => t.id !== thread.id);
        if (selectedId === thread.id) {
          setSelectedId(null);
        }
        return remaining;
      });
      showToast('কথোপকথন মুছে ফেলা হয়েছে', 'info');
    } catch {
      showToast('মুছে ফেলা যায়নি', 'error');
    }
  };

  const handleGenerateLinkCode = async () => {
    setFbBusy(true);
    try {
      const res = await fetch('/api/admin/chat/fb-link-code', {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
      });
      const body = (await res.json().catch(() => ({}))) as {
        fbStatus?: FbBridgeStatus;
        error?: string;
      };
      if (!res.ok || !body.fbStatus) {
        showToast(body.error || 'লিংক কোড তৈরি করা যায়নি', 'error');
        return;
      }
      setFbStatus(body.fbStatus);
      showToast('নতুন লিংক কোড তৈরি হয়েছে (১৫ মিনিট মেয়াদ)');
    } finally {
      setFbBusy(false);
    }
  };

  const handleUnlinkFb = async () => {
    setFbBusy(true);
    try {
      const res = await fetch('/api/admin/chat/fb-unlink', {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
      });
      const body = (await res.json().catch(() => ({}))) as { fbStatus?: FbBridgeStatus };
      if (res.ok && body.fbStatus) {
        setFbStatus(body.fbStatus);
        showToast('ফেসবুক পেজ ইনবক্স সংযোগ বিচ্ছিন্ন করা হয়েছে', 'info');
      }
    } finally {
      setFbBusy(false);
    }
  };

  const handleTestFb = async () => {
    setFbBusy(true);
    try {
      const res = await fetch('/api/admin/chat/fb-test', {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        fbStatus?: FbBridgeStatus;
        error?: string;
      };
      if (body.fbStatus) setFbStatus(body.fbStatus);
      if (!res.ok || !body.ok) {
        showToast(body.error || 'টেস্ট মেসেজ পাঠানো যায়নি', 'error');
        return;
      }
      showToast('ফেসবুক পেজে টেস্ট মেসেজ পাঠানো হয়েছে!');
    } finally {
      setFbBusy(false);
    }
  };

  const handleLinkMessengerThreadAsAdmin = async (thread: LiveChatThread) => {
    setFbBusy(true);
    try {
      const res = await fetch(
        `/api/admin/chat/threads/${encodeURIComponent(thread.id)}/link-as-admin`,
        {
          method: 'POST',
          headers: getAuthHeaders(),
          credentials: 'include',
        },
      );
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        fbStatus?: FbBridgeStatus;
        sendError?: string;
        error?: string;
      };
      if (body.fbStatus) setFbStatus(body.fbStatus);
      if (!res.ok) {
        showToast(body.error || 'লিংক করা যায়নি', 'error');
        return;
      }
      if (body.sendError) {
        showToast(`ইনবক্স যুক্ত হয়েছে, তবে টেস্ট পাঠানো যায়নি: ${body.sendError}`, 'info');
      } else {
        showToast(`'${thread.visitorName}'-এর মেসেঞ্জার এডমিন ইনবক্স হিসেবে যুক্ত হয়েছে!`);
      }
    } finally {
      setFbBusy(false);
    }
  };

  const copyText = (value: string, label: string) => {
    navigator.clipboard
      ?.writeText(value)
      .then(() => showToast(`${label} কপি হয়েছে`))
      .catch(() => showToast('কপি করা যায়নি', 'error'));
  };

  if (!isCloudSynced) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        লাইভ চ্যাট ও ফেসবুক পেজ ব্রিজ ব্যবহারের জন্য ক্লাউড ডাটাবেস সংযোগ প্রয়োজন।
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Status & Controls */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-blue-700" />
              <h2 className="text-lg font-bold text-slate-900">
                লাইভ চ্যাট ও ফেসবুক ইনবক্স ({toBnDigits(threads.length)})
              </h2>
              {totalUnread > 0 ? (
                <span className="px-2 py-0.5 text-xs font-bold bg-amber-100 text-amber-800 rounded-full tabular-nums">
                  {toBnDigits(totalUnread)} নতুন
                </span>
              ) : null}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              ওয়েবসাইটের সকল চ্যাট ও ফেসবুক পেজের মেসেজ এখান থেকেই দেখুন এবং উত্তর দিন।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void fetchThreads();
                if (selectedId) void fetchThreadMessages(selectedId);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>রিফ্রেশ</span>
            </button>
            {isSuperAdmin ? (
              <button
                type="button"
                onClick={() => setSetupOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                  fbStatus?.adminPsidLinked && fbStatus.hasPageToken
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-blue-300 bg-blue-50 text-blue-800'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>
                  {fbStatus?.adminPsidLinked && fbStatus.hasPageToken
                    ? 'ফেসবুক পেজ সংযুক্ত'
                    : 'ফেসবুক পেজ সেটআপ'}
                </span>
                {setupOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            ) : null}
          </div>
        </div>

        {/* Always-visible warning when Website -> Facebook forwarding is incomplete or errored */}
        {isSuperAdmin &&
        fbStatus &&
        (!fbStatus.hasPageToken || !fbStatus.adminPsidLinked || fbStatus.lastError) ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <span className="leading-relaxed">
              {!fbStatus.hasPageToken
                ? 'ওয়েবসাইটের মেসেজ ফেসবুক পেজে পাঠাতে Vercel Environment Variables-এ FB_PAGE_ACCESS_TOKEN যোগ করে Redeploy করুন।'
                : !fbStatus.adminPsidLinked
                  ? 'ওয়েবসাইটের মেসেজ ফেসবুকে ফরওয়ার্ড করতে নিচের লিংক কোড পেজে পাঠান অথবা নিচের যেকোনো Messenger কথোপকথনে "এডমিন ইনবক্স লিংক" চাপুন।'
                  : `সর্বশেষ ফেসবুক ফরওয়ার্ড ত্রুটি: ${fbStatus.lastError}`}
            </span>
          </div>
        ) : null}

        {/* Collapsible Facebook Page Connection Setup */}
        {isSuperAdmin && setupOpen && fbStatus ? (
          <div className="border-t border-slate-200 pt-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div
                className={`p-3 rounded-lg border ${
                  fbStatus.hasPageToken
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                <p className="font-bold">Page Access Token</p>
                <p className="mt-0.5">
                  {fbStatus.hasPageToken ? 'সেট করা আছে' : 'FB_PAGE_ACCESS_TOKEN দিন'}
                </p>
              </div>
              <div
                className={`p-3 rounded-lg border ${
                  fbStatus.hasVerifyToken
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                <p className="font-bold">Webhook Verify Token</p>
                <p className="mt-0.5">
                  {fbStatus.hasVerifyToken ? 'সেট করা আছে' : 'FB_VERIFY_TOKEN দিন'}
                </p>
              </div>
              <div
                className={`p-3 rounded-lg border ${
                  fbStatus.hasAppSecret
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                <p className="font-bold">App Secret নিরাপত্তা</p>
                <p className="mt-0.5">
                  {fbStatus.hasAppSecret ? 'HMAC স্বাক্ষর সক্রিয়' : 'FB_APP_SECRET (সুপারিশকৃত)'}
                </p>
              </div>
              <div
                className={`p-3 rounded-lg border ${
                  fbStatus.adminPsidLinked
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                <p className="font-bold">পেজ ইনবক্স লিংক</p>
                <p className="mt-0.5 truncate">
                  {fbStatus.adminPsidLinked
                    ? fbStatus.pageName || 'সংযুক্ত'
                    : 'লিংক কোড দিয়ে যুক্ত করুন'}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2.5 text-xs text-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-900">Webhook Callback URL:</span>
                <div className="flex items-center gap-1.5 max-w-full">
                  <code className="px-2 py-1 bg-white border border-slate-200 rounded text-[11px] truncate max-w-[260px] sm:max-w-md">
                    {fbStatus.webhookUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(fbStatus.webhookUrl, 'Webhook URL')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-300 rounded font-semibold hover:bg-slate-100 cursor-pointer shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                    <span>কপি</span>
                  </button>
                </div>
              </div>
              <ol className="list-decimal pl-5 space-y-1 leading-relaxed text-slate-600">
                <li>
                  সার্ভার/Vercel Environment Variables-এ <code>FB_PAGE_ACCESS_TOKEN</code>,{' '}
                  <code>FB_VERIFY_TOKEN</code> এবং <code>FB_APP_SECRET</code> সেট করুন।
                </li>
                <li>
                  Meta App Dashboard → Messenger → Webhooks-এ উপরের Webhook URL ও Verify Token দিয়ে{' '}
                  <code>messages</code>, <code>messaging_postbacks</code> এবং{' '}
                  <code>message_echoes</code> ফিল্ড সাবস্ক্রাইব করুন।
                </li>
                <li>
                  নিচের <strong>লিংক কোড তৈরি করুন</strong> বাটনে ক্লিক করে কোডটি আপনার ফেসবুক পেজের
                  Messenger-এ একবার মেসেজ পাঠান — স্বয়ংক্রিয়ভাবে পেজ ইনবক্স যুক্ত হয়ে যাবে।
                </li>
                <li>
                  ওয়েবসাইটের মেসেজ ফেসবুকে <code>#১০১</code> কোডসহ যাবে; পেজ থেকে রিপ্লাই দিলে (অথবা{' '}
                  <code>#১০১ উত্তর</code> লিখলে) তা সরাসরি ওয়েবসাইট চ্যাটে চলে যাবে।
                </li>
              </ol>

              {fbStatus.linkCode ? (
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-blue-50 border border-blue-200">
                  <div>
                    <p className="font-bold text-blue-900">
                      লিংক কোড: <span className="text-sm tracking-wider">{fbStatus.linkCode}</span>
                    </p>
                    <p className="text-[11px] text-blue-700">
                      আপনার ফেসবুক পেজের Messenger ইনবক্সে এই কোডটি পাঠান (মেয়াদ:{' '}
                      {formatShortTimeBn(fbStatus.linkCodeExpiresAt)})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(fbStatus.linkCode!, 'লিংক কোড')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>কোড কপি</span>
                  </button>
                </div>
              ) : null}

              {fbStatus.lastError ? (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                  সর্বশেষ ফেসবুক ত্রুটি: {fbStatus.lastError}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={fbBusy}
                  onClick={handleGenerateLinkCode}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>লিংক কোড তৈরি করুন</span>
                </button>
                <button
                  type="button"
                  disabled={fbBusy || !fbStatus.hasPageToken || !fbStatus.adminPsidLinked}
                  onClick={handleTestFb}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>টেস্ট মেসেজ পাঠান</span>
                </button>
                {fbStatus.adminPsidLinked ? (
                  <button
                    type="button"
                    disabled={fbBusy}
                    onClick={handleUnlinkFb}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                  >
                    <Link2Off className="w-3.5 h-3.5" />
                    <span>লিংক বিচ্ছিন্ন করুন</span>
                  </button>
                ) : null}
              </div>
              {(fbStatus.lastWebhookAt || fbStatus.lastForwardedAt) && (
                <p className="text-[11px] text-slate-500">
                  {fbStatus.lastForwardedAt
                    ? `সর্বশেষ ফরওয়ার্ড: ${formatShortTimeBn(fbStatus.lastForwardedAt)}`
                    : ''}
                  {fbStatus.lastForwardedAt && fbStatus.lastWebhookAt ? ' · ' : ''}
                  {fbStatus.lastWebhookAt
                    ? `সর্বশেষ Webhook: ${formatShortTimeBn(fbStatus.lastWebhookAt)}`
                    : ''}
                </p>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Sender Names List with In-Place Expandable Inbox */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="p-3 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="নাম বা কোড (#১০১) খুঁজুন..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>
          <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap shrink-0">
            মোট {toBnDigits(filteredThreads.length)} জন
          </span>
        </div>

        <div className="divide-y divide-slate-200">
          {loadingThreads && threads.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 text-center">তালিকা লোড হচ্ছে...</p>
          ) : filteredThreads.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 text-center">কেউ এখনো মেসেজ পাঠায়নি</p>
          ) : (
            filteredThreads.map((t) => {
              const isOpen = t.id === selectedId;
              const matchedStoreMember = t.memberId
                ? state.members.find((m) => m.id === t.memberId)
                : undefined;
              const displayName = t.memberName || matchedStoreMember?.name || t.visitorName;
              const displayMemberNo = t.memberNo || matchedStoreMember?.memberNo;
              const displayPhoto = t.memberPhotoUrl || matchedStoreMember?.photoUrl;
              const isVerifiedMember = Boolean(t.memberId && displayMemberNo);

              return (
                <div key={t.id} className={isOpen ? 'bg-blue-50/25' : ''}>
                  {/* Sender Name Row */}
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors">
                    <button
                      type="button"
                      onClick={() => {
                        if (isOpen) {
                          setSelectedId(null);
                        } else {
                          setMessages([]);
                          setSelectedId(t.id);
                        }
                      }}
                      className="flex-1 min-w-0 text-left cursor-pointer flex items-center gap-3"
                    >
                      {displayPhoto ? (
                        <ResilientImage
                          src={displayPhoto}
                          alt={displayName}
                          className="w-10 h-10 rounded-full object-cover border border-blue-200 shrink-0"
                        />
                      ) : (
                        <div
                          className={`w-10 h-10 rounded-full text-xs font-bold flex items-center justify-center shrink-0 border ${
                            isVerifiedMember
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {getInitials(displayName)}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="text-xs font-bold text-blue-700 tabular-nums shrink-0">
                              #{toBnDigits(t.shortCode)}
                            </span>
                            <span className="text-sm font-bold text-slate-900 truncate">
                              {displayName}
                            </span>
                            {isVerifiedMember ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md tabular-nums shrink-0">
                                <UserCheck className="w-3 h-3" />
                                <span>{displayMemberNo}</span>
                              </span>
                            ) : t.visitorMemberNo ? (
                              <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 rounded-md tabular-nums shrink-0">
                                সদস্য নং (প্রদত্ত): {t.visitorMemberNo}
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {t.unreadByAdmin > 0 ? (
                              <span className="px-2 py-0.5 text-[10px] font-bold bg-blue-700 text-white rounded-full tabular-nums">
                                {toBnDigits(t.unreadByAdmin)} নতুন
                              </span>
                            ) : null}
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {formatShortTimeBn(t.updatedAt)}
                            </span>
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {t.source === 'messenger' ? 'ফেসবুক Messenger' : 'ওয়েবসাইট'}
                          {isVerifiedMember ? ' · লগইনকৃত সদস্য' : ''}
                          {t.status === 'closed' ? ' · সমাপ্ত' : ''}
                        </p>
                      </div>
                    </button>

                    {isOpen ? (
                      <button
                        type="button"
                        onClick={() => setSelectedId(null)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-800 rounded-lg hover:bg-slate-900 cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>বন্ধ করুন</span>
                      </button>
                    ) : null}
                  </div>

                  {/* In-Place Opened Inbox (only opens right here when clicked) */}
                  {isOpen ? (
                    <div className="mx-3 mb-3 rounded-xl border border-blue-200 bg-white overflow-hidden shadow-xs">
                      {/* Inbox Controls Bar */}
                      <div className="px-3.5 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {displayPhoto ? (
                            <ResilientImage
                              src={displayPhoto}
                              alt={displayName}
                              className="w-9 h-9 rounded-full object-cover border border-blue-200 shrink-0"
                            />
                          ) : null}
                          <div className="min-w-0">
                            {isVerifiedMember ? (
                              <p className="text-xs font-bold text-slate-900 truncate flex items-center gap-1.5">
                                <span>{displayName}</span>
                                <span className="text-emerald-700 tabular-nums">
                                  (সদস্য নং: {displayMemberNo})
                                </span>
                              </p>
                            ) : null}
                            <p className="text-xs font-semibold text-slate-700 truncate">
                              মাধ্যম:{' '}
                              {t.source === 'messenger' ? 'ফেসবুক Messenger' : 'ওয়েবসাইট চ্যাট'} ·{' '}
                              {t.status === 'closed' ? 'সমাপ্ত' : 'চলমান'}
                              {!isVerifiedMember && t.visitorMemberNo
                                ? ` · প্রদত্ত সদস্য নং: ${t.visitorMemberNo}`
                                : ''}
                              {t.visitorPhone ? ` · ${t.visitorPhone}` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {isSuperAdmin ? (
                            <button
                              type="button"
                              onClick={() => {
                                const nextOpen = !credOpen;
                                setCredOpen(nextOpen);
                                if (nextOpen) {
                                  if (matchedStoreMember) {
                                    setCredMember(matchedStoreMember);
                                    setCredEmail(matchedStoreMember.email || '');
                                    setCredMemberQuery(matchedStoreMember.memberNo);
                                  } else if (!credMemberQuery) {
                                    const hint =
                                      displayMemberNo ||
                                      t.visitorMemberNo ||
                                      t.visitorPhone ||
                                      (displayName !== 'অতিথি' && displayName !== 'ভিজিটর'
                                        ? displayName
                                        : '');
                                    setCredMemberQuery(hint);
                                  }
                                }
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg border cursor-pointer ${
                                credOpen
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                              }`}
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>ইমেইল ও পাসওয়ার্ড সেট</span>
                            </button>
                          ) : null}
                          {isSuperAdmin && t.source === 'messenger' ? (
                            <button
                              type="button"
                              disabled={fbBusy}
                              onClick={() => handleLinkMessengerThreadAsAdmin(t)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
                            >
                              <Link2 className="w-3 h-3" />
                              <span>এডমিন ইনবক্স লিংক</span>
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(t)}
                            className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                          >
                            {t.status === 'closed' ? 'পুনরায় খুলুন' : 'চ্যাট সমাপ্ত'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteThread(t)}
                            aria-label="কথোপকথন মুছুন"
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedId(null)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-200/80 rounded-lg hover:bg-slate-300 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                            <span>বন্ধ করুন</span>
                          </button>
                        </div>
                      </div>

                      {isSuperAdmin && credOpen ? (
                        <div className="p-3.5 border-b border-emerald-200 bg-emerald-50/60 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-emerald-950">
                              সদস্যের ইমেইল পরিবর্তন ও নতুন পাসওয়ার্ড সেট করুন
                            </p>
                            <button
                              type="button"
                              onClick={() => setCredOpen(false)}
                              className="text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              বন্ধ করুন
                            </button>
                          </div>

                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              value={credMemberQuery}
                              onChange={(e) => setCredMemberQuery(e.target.value)}
                              placeholder="নাম, সদস্য নম্বর (যেমন CKS-101), ফোন বা ইমেইল দিয়ে খুঁজুন..."
                              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:border-emerald-600 focus:outline-none"
                            />
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {credMatchedMembers.map((m) => {
                              const picked = credMember?.id === m.id;
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => {
                                    setCredMember(m);
                                    setCredEmail(m.email || '');
                                    setCredSavedReply('');
                                  }}
                                  className={`px-2.5 py-1.5 rounded-lg border text-left text-[11px] cursor-pointer transition-colors ${
                                    picked
                                      ? 'bg-emerald-700 text-white border-emerald-700'
                                      : 'bg-white text-slate-800 border-slate-300 hover:border-emerald-500'
                                  }`}
                                >
                                  <span className="font-bold">{m.name}</span>{' '}
                                  <span className="opacity-80 tabular-nums">({m.memberNo})</span>
                                </button>
                              );
                            })}
                          </div>

                          {credMember ? (
                            <form
                              onSubmit={handleSaveMemberCredentials}
                              className="rounded-lg border border-emerald-200 bg-white p-3 space-y-2.5"
                            >
                              <div className="text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                                <span>
                                  নির্বাচিত সদস্য:{' '}
                                  <strong className="text-slate-900">
                                    {credMember.name} ({credMember.memberNo})
                                  </strong>
                                </span>
                                <span className="text-[11px] text-slate-500">
                                  বর্তমান ইমেইল: {credMember.email || 'নেই'}
                                </span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <input
                                  type="email"
                                  value={credEmail}
                                  onChange={(e) => setCredEmail(e.target.value)}
                                  placeholder="নতুন ইমেইল ঠিকানা"
                                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:border-emerald-600 focus:outline-none"
                                />
                                <input
                                  type="text"
                                  value={credNewPassword}
                                  disabled={credResetToDefault}
                                  onChange={(e) => setCredNewPassword(e.target.value)}
                                  placeholder={
                                    credResetToDefault
                                      ? 'ডিফল্ট ১২৩৪ সেট হবে'
                                      : 'নতুন পাসওয়ার্ড (ঐচ্ছিক, কমপক্ষে ৪ অক্ষর)'
                                  }
                                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:border-emerald-600 focus:outline-none disabled:bg-slate-100"
                                />
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <div className="flex flex-wrap items-center gap-3">
                                  <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={credResetToDefault}
                                      onChange={(e) => setCredResetToDefault(e.target.checked)}
                                      className="accent-emerald-700"
                                    />
                                    <span>পাসওয়ার্ড ডিফল্ট (১২৩৪) করুন</span>
                                  </label>
                                  <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={credSendEmail}
                                      onChange={(e) => setCredSendEmail(e.target.checked)}
                                      className="accent-emerald-700"
                                    />
                                    <span>ইমেইলেও জানিয়ে দিন</span>
                                  </label>
                                </div>
                                <button
                                  type="submit"
                                  disabled={credSaving}
                                  className="px-3.5 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                                >
                                  {credSaving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                                </button>
                              </div>

                              {credSavedReply ? (
                                <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <span className="text-emerald-800 font-medium">
                                    তথ্য সেভ হয়েছে! নিচের বাটনে ক্লিক করে চ্যাটে উত্তর বসাতে পারেন।
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setReplyDraft(credSavedReply)}
                                    className="px-3 py-1 rounded-md bg-blue-700 text-white text-[11px] font-semibold hover:bg-blue-800 cursor-pointer"
                                  >
                                    চ্যাটে উত্তর বসাও
                                  </button>
                                </div>
                              ) : null}
                            </form>
                          ) : null}
                        </div>
                      ) : null}

                      {/* Message Feed (scrolls strictly inside this box, never moves page) */}
                      <div
                        ref={messagesContainerRef}
                        className="max-h-[340px] min-h-[200px] overflow-y-auto p-3.5 space-y-2.5 bg-slate-50/70"
                      >
                        {loadingMessages && messages.length === 0 ? (
                          <p className="text-xs text-slate-500 text-center py-6">বার্তা লোড হচ্ছে...</p>
                        ) : messages.length === 0 ? (
                          <p className="text-xs text-slate-500 text-center py-6">কোনো বার্তা নেই</p>
                        ) : (
                          messages.map((msg) => {
                            const isStaffSide = msg.sender === 'admin' || msg.sender === 'facebook';
                            return (
                              <div
                                key={msg.id}
                                className={`flex flex-col ${isStaffSide ? 'items-end' : 'items-start'}`}
                              >
                                <div
                                  className={`max-w-[84%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words shadow-xs ${
                                    msg.sender === 'admin'
                                      ? 'bg-blue-700 text-white rounded-br-sm'
                                      : msg.sender === 'facebook'
                                        ? 'bg-indigo-700 text-white rounded-br-sm'
                                        : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                                  }`}
                                >
                                  <p
                                    className={`text-[10px] font-bold mb-0.5 ${
                                      isStaffSide ? 'text-blue-100' : 'text-blue-700'
                                    }`}
                                  >
                                    {msg.senderName ||
                                      (msg.sender === 'facebook'
                                        ? 'ফেসবুক পেজ'
                                        : msg.sender === 'admin'
                                          ? 'এডমিন'
                                          : t.visitorName)}
                                    {msg.sender === 'facebook' ? ' (ফেসবুক থেকে উত্তর)' : ''}
                                  </p>
                                  <LiveChatMessageContent
                                    msg={msg}
                                    isSelfSide={isStaffSide}
                                    onPreviewImage={setLightboxImage}
                                  />
                                </div>
                                <span className="text-[10px] text-slate-400 mt-0.5 px-1 tabular-nums">
                                  {formatShortTimeBn(msg.createdAt)}
                                </span>
                              </div>
                            );
                          })
                        )}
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

                      {/* Reply Form */}
                      <form
                        onSubmit={handleSendReply}
                        className="p-2.5 border-t border-slate-200 bg-white flex items-center gap-1.5"
                      >
                        <LiveChatMediaButtons
                          fileInputRef={media.fileInputRef}
                          recording={media.recording}
                          disabled={sendingReply || media.processingImage}
                          onOpenImagePicker={media.openImagePicker}
                          onFileChange={media.handleImageFileChange}
                          onStartRecording={() => void media.startRecording()}
                          onStopRecording={media.stopRecording}
                        />
                        <input
                          type="text"
                          value={replyDraft}
                          onChange={(e) => setReplyDraft(e.target.value)}
                          placeholder={
                            media.hasPendingMedia
                              ? 'ক্যাপশন লিখুন (ঐচ্ছিক)...'
                              : 'এখানে উত্তর লিখুন (ভিজিটর সাথে সাথেই পাবেন)...'
                          }
                          maxLength={1500}
                          className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                        />
                        <button
                          type="submit"
                          disabled={
                            (!replyDraft.trim() && !media.hasPendingMedia) ||
                            sendingReply ||
                            media.recording ||
                            media.processingImage
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-blue-700 rounded-xl hover:bg-blue-800 disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">পাঠান</span>
                        </button>
                      </form>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </div>
      <LiveChatImageLightbox imageUrl={lightboxImage} onClose={() => setLightboxImage(null)} />
    </div>
  );
}
