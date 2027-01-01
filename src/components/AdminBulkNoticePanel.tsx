import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  CheckSquare,
  Copy,
  Download,
  ExternalLink,
  Mail,
  MessageSquare,
  Phone,
  Search,
  Send,
  SkipForward,
  Square,
  Users,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { Member } from '../types';
import { toBnDigits } from '../utils/bengali';
import { parseMemberLocation } from '../data/bdLocations';
import { ConfirmActionModal } from './ConfirmActionModal';

const NO_WA_STORAGE_KEY = 'cksb_no_whatsapp_members_v1';

interface ChannelStatus {
  emailConfigured: boolean;
  emailProvider: 'resend' | 'smtp' | 'none';
  whatsappConfigured: boolean;
  defaultTemplateName: string;
}

type WaSendStatus = 'sent' | 'no_whatsapp' | 'template_required' | 'invalid_number' | 'failed' | 'opened';

function normalizeBdPhone(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const bnMap: Record<string, string> = {
    '০': '0',
    '১': '1',
    '২': '2',
    '৩': '3',
    '৪': '4',
    '৫': '5',
    '৬': '6',
    '৭': '7',
    '৮': '8',
    '৯': '9',
  };
  const ascii = raw.replace(/[০-৯]/g, (d) => bnMap[d] || d);
  const digits = ascii.replace(/\D/g, '');
  if (!digits) return null;
  if (/^01\d{9}$/.test(digits)) return `88${digits}`;
  if (/^1\d{9}$/.test(digits)) return `880${digits}`;
  if (/^8801\d{9}$/.test(digits)) return digits;
  if (/^[1-9]\d{9,14}$/.test(digits)) return digits;
  return null;
}

function isValidEmail(raw: string | undefined | null): boolean {
  if (!raw) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw.trim());
}

const OFFICIAL_WEBSITE_URL = 'https://cirokumar.vercel.app';
const OFFICIAL_FACEBOOK_URL = 'https://www.facebook.com/cirokumarsanghabd';
const OFFICIAL_MESSAGE_FOOTER = `চিরকুমার সংঘ বাংলাদেশ\nওয়েবসাইট: ${OFFICIAL_WEBSITE_URL}\nফেসবুক পেজ: ${OFFICIAL_FACEBOOK_URL}`;

type ContentSourceType = 'notice' | 'event' | 'news';

function buildContentViewUrl(type: ContentSourceType, id: string): string {
  const segment = type === 'notice' ? 'notices' : type === 'event' ? 'events' : 'news';
  return `${OFFICIAL_WEBSITE_URL}/${segment}/${encodeURIComponent(id)}`;
}

function appendOfficialFooter(raw: string, viewUrl?: string): string {
  const cleanView = viewUrl && !raw.includes(viewUrl) ? viewUrl.trim() : '';
  let body = raw.trim();
  if (cleanView) {
    body = body ? `${body}\n\nView: ${cleanView}` : `View: ${cleanView}`;
  }
  if (body.includes(OFFICIAL_WEBSITE_URL) && body.includes(OFFICIAL_FACEBOOK_URL)) {
    return body;
  }
  return body ? `${body}\n\n${OFFICIAL_MESSAGE_FOOTER}` : OFFICIAL_MESSAGE_FOOTER;
}

function personalizeText(template: string, member: Member): string {
  return template
    .replace(/\{name\}/gi, member.name || 'ভাই')
    .replace(/\{সদস্য\}/g, member.name || 'ভাই');
}

export function AdminBulkNoticePanel() {
  const { state, currentRole, currentDivision, getAuthHeaders, showToast } = useStore();
  const isDivisionalModerator = currentRole === 'moderator' && Boolean(currentDivision);

  const scopedMembers = useMemo(() => {
    if (!isDivisionalModerator || !currentDivision) return state.members;
    return state.members.filter(
      (m) => parseMemberLocation(m.area || '').division === currentDivision,
    );
  }, [isDivisionalModerator, currentDivision, state.members]);

  const [channelStatus, setChannelStatus] = useState<ChannelStatus | null>(null);
  const [search, setSearch] = useState('');
  const [areaFilter, setAreaFilter] = useState('all');
  const [showAllSelectedChips, setShowAllSelectedChips] = useState(false);
  const [confirmSendChannel, setConfirmSendChannel] = useState<'email' | 'wa' | null>(null);
  const [filterMode, setFilterMode] = useState<
    'all' | 'selected' | 'has_email' | 'has_phone' | 'has_wa' | 'no_wa'
  >(() => (isDivisionalModerator ? 'has_email' : 'all'));

  const [noWhatsappIds, setNoWhatsappIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(NO_WA_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set(parsed.filter((x): x is string => typeof x === 'string'));
        }
      }
    } catch {
      // ignore storage errors
    }
    return new Set();
  });

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [initializedSelection, setInitializedSelection] = useState(false);

  // Email Composer State
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [emailSourceType, setEmailSourceType] = useState<ContentSourceType>('notice');
  const [emailSelectedItemId, setEmailSelectedItemId] = useState('');
  const [emailViewUrl, setEmailViewUrl] = useState('');
  const [emailViewLabel, setEmailViewLabel] = useState('');
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailBatchIdx, setEmailBatchIdx] = useState(0);

  // WhatsApp Composer State
  const [waMessage, setWaMessage] = useState(
    'আসসালামু আলাইকুম {name} ভাই,\nচিরকুমার সংঘ বাংলাদেশ-এর পক্ষ থেকে শুভেচ্ছা। ',
  );
  const [waSourceType, setWaSourceType] = useState<ContentSourceType>('notice');
  const [waSelectedItemId, setWaSelectedItemId] = useState('');
  const [waViewUrl, setWaViewUrl] = useState('');
  const [waViewLabel, setWaViewLabel] = useState('');
  const [waMode, setWaMode] = useState<'text' | 'template'>('text');
  const [waTemplateName, setWaTemplateName] = useState('hello_world');
  const [waTemplateLang, setWaTemplateLang] = useState('en_US');
  const [sendingWa, setSendingWa] = useState(false);
  const [waProgress, setWaProgress] = useState<{ done: number; total: number } | null>(null);
  const [waStatuses, setWaStatuses] = useState<Record<string, WaSendStatus>>({});
  const [queueActive, setQueueActive] = useState(false);
  const [queueIndex, setQueueIndex] = useState(0);

  useEffect(() => {
    try {
      localStorage.setItem(NO_WA_STORAGE_KEY, JSON.stringify(Array.from(noWhatsappIds)));
    } catch {
      // ignore storage quota errors
    }
  }, [noWhatsappIds]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/bulk-channels', {
      headers: getAuthHeaders(),
      credentials: 'include',
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ChannelStatus | null) => {
        if (!cancelled && data) {
          setChannelStatus(data);
          if (data.defaultTemplateName) {
            setWaTemplateName(data.defaultTemplateName);
          }
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [getAuthHeaders]);

  // Select all reachable members once members load
  useEffect(() => {
    if (!initializedSelection && scopedMembers.length > 0) {
      const initial = new Set<string>();
      scopedMembers.forEach((m) => {
        if (isDivisionalModerator) {
          if (isValidEmail(m.email)) initial.add(m.id);
        } else if (isValidEmail(m.email) || normalizeBdPhone(m.phone)) {
          initial.add(m.id);
        }
      });
      setSelectedIds(initial);
      setInitializedSelection(true);
    }
  }, [scopedMembers, initializedSelection, isDivisionalModerator]);

  const memberContactRows = useMemo(() => {
    return scopedMembers.map((m) => {
      const cleanEmail = isValidEmail(m.email) ? m.email!.trim() : '';
      const waDigits = normalizeBdPhone(m.phone);
      const isFlaggedNoWa = noWhatsappIds.has(m.id) || waStatuses[m.id] === 'no_whatsapp';
      return {
        member: m,
        email: cleanEmail,
        waDigits,
        hasEmail: Boolean(cleanEmail),
        hasPhone: Boolean(waDigits),
        hasWhatsappLikely: Boolean(waDigits && !isFlaggedNoWa),
        isFlaggedNoWa,
      };
    });
  }, [scopedMembers, noWhatsappIds, waStatuses]);

  const stats = useMemo(() => {
    let withEmail = 0;
    let withPhone = 0;
    let withWa = 0;
    let noWa = 0;
    memberContactRows.forEach((r) => {
      if (r.hasEmail) withEmail += 1;
      if (r.hasPhone) withPhone += 1;
      if (r.hasWhatsappLikely) withWa += 1;
      if (r.hasPhone && r.isFlaggedNoWa) noWa += 1;
    });
    return {
      total: memberContactRows.length,
      withEmail,
      withPhone,
      withWa,
      noWa,
    };
  }, [memberContactRows]);

  const uniqueAreas = useMemo(() => {
    const set = new Set<string>();
    scopedMembers.forEach((m) => {
      const a = (m.area || '').trim();
      if (a) set.add(a);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'bn'));
  }, [scopedMembers]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memberContactRows.filter((row) => {
      if (filterMode === 'selected' && !selectedIds.has(row.member.id)) return false;
      if (filterMode === 'has_email' && !row.hasEmail) return false;
      if (filterMode === 'has_phone' && !row.hasPhone) return false;
      if (filterMode === 'has_wa' && !row.hasWhatsappLikely) return false;
      if (filterMode === 'no_wa' && !(row.hasPhone && row.isFlaggedNoWa)) return false;
      if (areaFilter !== 'all' && (row.member.area || '').trim() !== areaFilter) return false;
      if (!q) return true;
      return (
        row.member.name.toLowerCase().includes(q) ||
        row.member.memberNo.toLowerCase().includes(q) ||
        row.member.area.toLowerCase().includes(q) ||
        (row.member.profession || '').toLowerCase().includes(q) ||
        (row.member.phone || '').toLowerCase().includes(q) ||
        (row.waDigits || '').includes(q) ||
        row.email.toLowerCase().includes(q)
      );
    });
  }, [memberContactRows, filterMode, areaFilter, search, selectedIds]);

  const selectedMemberRows = useMemo(
    () => memberContactRows.filter((r) => selectedIds.has(r.member.id)),
    [memberContactRows, selectedIds],
  );

  const selectedEmailRecipients = useMemo(() => {
    const seen = new Set<string>();
    const list: { member: Member; email: string }[] = [];
    memberContactRows.forEach((r) => {
      if (!selectedIds.has(r.member.id) || !r.email) return;
      const lower = r.email.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        list.push({ member: r.member, email: r.email });
      }
    });
    return list;
  }, [memberContactRows, selectedIds]);

  const selectedWaRecipients = useMemo(() => {
    const seen = new Set<string>();
    const list: { member: Member; waDigits: string }[] = [];
    memberContactRows.forEach((r) => {
      if (!selectedIds.has(r.member.id) || !r.waDigits || r.isFlaggedNoWa) return;
      if (!seen.has(r.waDigits)) {
        seen.add(r.waDigits);
        list.push({ member: r.member, waDigits: r.waDigits });
      }
    });
    return list;
  }, [memberContactRows, selectedIds]);

  const emailMailtoBatches = useMemo(() => {
    const emails = selectedEmailRecipients.map((r) => r.email);
    const batches: string[][] = [];
    for (let i = 0; i < emails.length; i += 40) {
      batches.push(emails.slice(i, i + 40));
    }
    return batches;
  }, [selectedEmailRecipients]);

  const currentBatchEmails =
    emailMailtoBatches[Math.min(emailBatchIdx, Math.max(0, emailMailtoBatches.length - 1))] || [];

  const mailtoHref = useMemo(() => {
    if (currentBatchEmails.length === 0) return '#';
    const params = new URLSearchParams();
    params.set('bcc', currentBatchEmails.join(','));
    if (emailSubject.trim()) params.set('subject', emailSubject.trim());
    params.set('body', appendOfficialFooter(emailBody, emailViewUrl || undefined));
    return `mailto:?${params.toString().replace(/\+/g, '%20')}`;
  }, [currentBatchEmails, emailSubject, emailBody, emailViewUrl]);

  const toggleMemberSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleNoWhatsappFlag = (id: string) => {
    setNoWhatsappIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const copyText = async (text: string, label: string) => {
    if (!text) {
      showToast('কপি করার মতো কোনো তথ্য নেই', 'error');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} কপি হয়েছে`);
    } catch {
      showToast('কপি করা যায়নি', 'error');
    }
  };

  const getSelectableContentItems = (type: ContentSourceType) => {
    if (type === 'notice') {
      return state.notices.map((n) => ({
        id: n.id,
        title: n.title,
        dateLabel: n.date,
        body: n.description,
      }));
    }
    if (type === 'event') {
      return state.events.map((ev) => ({
        id: ev.id,
        title: ev.title,
        dateLabel: ev.date,
        body: [
          ev.date ? `তারিখ: ${ev.date}` : '',
          ev.time ? `সময়: ${ev.time}` : '',
          ev.location ? `স্থান: ${ev.location}` : '',
          ev.description,
        ]
          .filter(Boolean)
          .join('\n'),
      }));
    }
    return state.news.map((nw) => ({
      id: nw.id,
      title: nw.title,
      dateLabel: nw.publishedAt,
      body: nw.summary || nw.content,
    }));
  };

  const applySelectedContent = (
    target: 'email' | 'wa',
    type: ContentSourceType,
    itemId: string,
  ) => {
    const items = getSelectableContentItems(type);
    const chosen = items.find((item) => item.id === itemId);
    const typeName = type === 'notice' ? 'নোটিশ' : type === 'event' ? 'ইভেন্ট' : 'নিউজ';

    if (!chosen) {
      if (target === 'email') {
        setEmailSelectedItemId('');
        setEmailViewUrl('');
        setEmailViewLabel('');
      } else {
        setWaSelectedItemId('');
        setWaViewUrl('');
        setWaViewLabel('');
      }
      return;
    }

    const url = buildContentViewUrl(type, chosen.id);
    if (target === 'email') {
      setEmailSelectedItemId(chosen.id);
      setEmailSubject(chosen.title);
      setEmailBody(chosen.body);
      setEmailViewUrl(url);
      setEmailViewLabel(`${typeName}: ${chosen.title}`);
      showToast(`${typeName} এবং View লিংক ইমেইলে যুক্ত হয়েছে`, 'info');
    } else {
      setWaSelectedItemId(chosen.id);
      setWaMessage(`আসসালামু আলাইকুম {name} ভাই,\n*${chosen.title}*\n\n${chosen.body}`);
      setWaViewUrl(url);
      setWaViewLabel(`${typeName}: ${chosen.title}`);
      showToast(`${typeName} এবং View লিংক হোয়াটসঅ্যাপে যুক্ত হয়েছে`, 'info');
    }
  };

  const handleSendBulkEmailServer = async () => {
    if (selectedEmailRecipients.length === 0) {
      showToast('বৈধ ইমেইল আছে এমন অন্তত একজন সদস্য নির্বাচন করুন', 'error');
      return;
    }
    if (!emailSubject.trim() || !emailBody.trim()) {
      showToast('ইমেইলের বিষয় ও বার্তা লিখুন', 'error');
      return;
    }
    setSendingEmail(true);
    try {
      const resp = await fetch('/api/admin/bulk-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        credentials: 'include',
        cache: 'no-store',
        body: JSON.stringify({
          subject: emailSubject.trim(),
          message: emailBody.trim(),
          viewUrl: emailViewUrl || undefined,
          memberIds: selectedEmailRecipients.map((r) => r.member.id),
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        showToast(data?.error || 'ইমেইল পাঠানো যায়নি', 'error');
        return;
      }
      showToast(
        `${toBnDigits(data.sentCount || selectedEmailRecipients.length)} জন সদস্যের ইমেইলে পাঠানো হয়েছে!`,
      );
    } catch {
      showToast('সার্ভারে সংযোগ করা যায়নি', 'error');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleSendBulkWhatsAppServer = async () => {
    if (selectedWaRecipients.length === 0) {
      showToast('হোয়াটসঅ্যাপ উপযোগী কোনো সদস্য নির্বাচিত নেই', 'error');
      return;
    }
    if (waMode === 'text' && !waMessage.trim()) {
      showToast('হোয়াটসঅ্যাপ বার্তা লিখুন', 'error');
      return;
    }
    setSendingWa(true);
    const total = selectedWaRecipients.length;
    setWaProgress({ done: 0, total });

    let totalSent = 0;
    let totalNoWa = 0;
    let totalFailed = 0;
    const newNoWaIds: string[] = [];
    const statusMap: Record<string, WaSendStatus> = {};

    try {
      for (let i = 0; i < total; i += 20) {
        const batch = selectedWaRecipients.slice(i, i + 20);
        const resp = await fetch('/api/admin/bulk-whatsapp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
          },
          credentials: 'include',
          cache: 'no-store',
          body: JSON.stringify({
            mode: waMode,
            message: waMessage.trim(),
            viewUrl: waViewUrl || undefined,
            templateName: waTemplateName.trim(),
            templateLang: waTemplateLang.trim(),
            memberIds: batch.map((b) => b.member.id),
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          showToast(data?.error || 'হোয়াটসঅ্যাপ পাঠানো যায়নি', 'error');
          break;
        }
        const results = Array.isArray(data?.results) ? data.results : [];
        results.forEach((r: { memberId: string; status: WaSendStatus }) => {
          statusMap[r.memberId] = r.status;
          if (r.status === 'sent') totalSent += 1;
          else if (r.status === 'no_whatsapp') {
            totalNoWa += 1;
            newNoWaIds.push(r.memberId);
          } else {
            totalFailed += 1;
          }
        });
        setWaStatuses((prev) => ({ ...prev, ...statusMap }));
        setWaProgress({ done: Math.min(i + batch.length, total), total });
      }

      if (newNoWaIds.length > 0) {
        setNoWhatsappIds((prev) => {
          const next = new Set(prev);
          newNoWaIds.forEach((id) => next.add(id));
          return next;
        });
      }

      if (totalSent > 0 || totalNoWa > 0) {
        showToast(
          `হোয়াটসঅ্যাপ সম্পন্ন: ${toBnDigits(totalSent)} পাঠানো হয়েছে, ${toBnDigits(totalNoWa)} নম্বরে WA নেই, ${toBnDigits(totalFailed)} ব্যর্থ`,
          totalSent > 0 ? 'success' : 'info',
        );
      }
    } catch {
      showToast('সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে', 'error');
    } finally {
      setSendingWa(false);
    }
  };

  const handleDownloadVcf = () => {
    if (selectedWaRecipients.length === 0) {
      showToast('নম্বর আছে এমন অন্তত একজন সদস্য নির্বাচন করুন', 'error');
      return;
    }
    const vcfBlocks = selectedWaRecipients.map(({ member, waDigits }) => {
      const safeName = `${member.memberNo} ${member.name}`.replace(/[\r\n;]/g, ' ').trim();
      return [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${safeName}`,
        `N:${safeName};;;;`,
        `TEL;TYPE=CELL:+${waDigits}`,
        member.email && isValidEmail(member.email) ? `EMAIL:${member.email.trim()}` : '',
        `ORG:চিরকুমার সংঘ বাংলাদেশ`,
        'END:VCARD',
      ]
        .filter(Boolean)
        .join('\r\n');
    });
    const blob = new Blob([vcfBlocks.join('\r\n')], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'chirakumar-members-contacts.vcf';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`${toBnDigits(selectedWaRecipients.length)} জন সদস্যের কন্টাক্ট (.vcf) ডাউনলোড হয়েছে`);
  };

  const currentQueueTarget =
    queueActive && selectedWaRecipients.length > 0
      ? selectedWaRecipients[Math.min(queueIndex, selectedWaRecipients.length - 1)]
      : null;

  const buildWaUrl = (waDigits: string, member: Member) => {
    const text = appendOfficialFooter(
      personalizeText(waMessage.trim() || 'আসসালামু আলাইকুম {name} ভাই', member),
      waViewUrl || undefined,
    );
    return `https://wa.me/${waDigits}?text=${encodeURIComponent(text)}`;
  };

  const emailPickerItems = getSelectableContentItems(emailSourceType);
  const waPickerItems = getSelectableContentItems(waSourceType);

  return (
    <div className="space-y-6">
      {/* Header & Channel Status */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                {isDivisionalModerator
                  ? `বাল্ক নোটিশ — ইমেইল (${currentDivision} বিভাগ)`
                  : 'বাল্ক নোটিশ (ইমেইল ও হোয়াটসঅ্যাপ)'}
              </h2>
              {isDivisionalModerator ? (
                <span className="px-2 py-0.5 text-[11px] font-bold rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                  শুধু {currentDivision} বিভাগ
                </span>
              ) : null}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {isDivisionalModerator
                ? `আপনি শুধুমাত্র ${currentDivision} বিভাগের সদস্যদের কাছে ইমেইলে বাল্ক নোটিশ পাঠাতে পারবেন।`
                : 'সদস্যদের ফোন নম্বর ও ইমেইল তালিকা দেখুন এবং একসাথে সবার ইমেইলে মেইল বা হোয়াটসঅ্যাপে বার্তা পাঠান।'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium border ${
                channelStatus?.emailConfigured
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              <span>
                {channelStatus?.emailConfigured
                  ? `ইমেইল সার্ভার যুক্ত (${channelStatus.emailProvider.toUpperCase()})`
                  : 'ইমেইল: Gmail/BCC মোড'}
              </span>
            </span>
            {!isDivisionalModerator ? (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium border ${
                  channelStatus?.whatsappConfigured
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>
                  {channelStatus?.whatsappConfigured
                    ? 'WhatsApp Cloud API যুক্ত'
                    : 'WhatsApp: ডিরেক্ট কিউ ও ব্রডকাস্ট'}
                </span>
              </span>
            ) : null}
          </div>
        </div>

        {/* Summary Stats */}
        <div
          className={`grid gap-3 ${
            isDivisionalModerator ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-4'
          }`}
        >
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] font-medium text-slate-500">
              {isDivisionalModerator ? `${currentDivision} বিভাগের মোট সদস্য` : 'মোট সদস্য'}
            </p>
            <p className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
              {toBnDigits(stats.total)} জন
            </p>
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3">
            <p className="text-[11px] font-medium text-blue-700">ইমেইল আছে</p>
            <p className="text-xl font-bold text-blue-900 tabular-nums mt-0.5">
              {toBnDigits(stats.withEmail)} জন
            </p>
          </div>
          {!isDivisionalModerator ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
              <p className="text-[11px] font-medium text-emerald-700">হোয়াটসঅ্যাপ উপযোগী নম্বর</p>
              <p className="text-xl font-bold text-emerald-900 tabular-nums mt-0.5">
                {toBnDigits(stats.withWa)} জন
              </p>
            </div>
          ) : null}
          <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3">
            <p className="text-[11px] font-medium text-indigo-700">বর্তমানে নির্বাচিত</p>
            <p className="text-xl font-bold text-indigo-900 tabular-nums mt-0.5">
              {toBnDigits(selectedIds.size)} জন
            </p>
          </div>
        </div>
      </div>

      {/* Step 1: Prominent Multi-Select Recipient Picker & Search */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="p-5 border-b border-slate-200 space-y-3.5 bg-slate-50/50">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-700" />
                <span>১. প্রাপক সদস্য নির্বাচন ও সার্চ (মাল্টিপল সিলেক্ট)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                সবাইকে পাঠাতে পারেন অথবা বেছে বেছে সার্চ করে নির্দিষ্ট কয়েকজন সদস্যের চেকবক্সে টিক দিয়ে সিলেক্ট করুন।
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const next = new Set(selectedIds);
                  filteredRows.forEach((r) => next.add(r.member.id));
                  setSelectedIds(next);
                }}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
              >
                + ফিল্টার করা সব সিলেক্ট ({toBnDigits(filteredRows.length)})
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = new Set<string>();
                  memberContactRows.forEach((r) => {
                    if (r.hasEmail) next.add(r.member.id);
                  });
                  setSelectedIds(next);
                }}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                সব ইমেইল ({toBnDigits(stats.withEmail)})
              </button>
              {!isDivisionalModerator ? (
                <button
                  type="button"
                  onClick={() => {
                    const next = new Set<string>();
                    memberContactRows.forEach((r) => {
                      if (r.hasWhatsappLikely) next.add(r.member.id);
                    });
                    setSelectedIds(next);
                  }}
                  className="px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer"
                >
                  সব হোয়াটসঅ্যাপ ({toBnDigits(stats.withWa)})
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setSelectedIds(new Set());
                  setFilterMode('all');
                }}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
              >
                সব সিলেক্ট বাতিল (বেছে নেওয়ার জন্য)
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="নাম, সদস্য নং, এলাকা, মোবাইল বা ইমেইল দিয়ে সদস্য খুঁজুন..."
                className="w-full pl-9 pr-9 py-2 min-h-[42px] text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="সার্চ মুছুন"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : null}
            </div>
            <select
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              aria-label="এলাকা অনুযায়ী ফিল্টার"
              className="px-3 py-2 min-h-[42px] text-xs sm:text-sm bg-white border border-slate-300 rounded-lg sm:max-w-[200px]"
            >
              <option value="all">সকল এলাকা</option>
              {uniqueAreas.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(isDivisionalModerator
              ? ([
                  ['has_email', `ইমেইল (${toBnDigits(stats.withEmail)})`],
                  ['selected', `নির্বাচিত (${toBnDigits(selectedIds.size)})`],
                  ['all', `সবাই (${toBnDigits(stats.total)})`],
                ] as const)
              : ([
                  ['all', `সবাই (${toBnDigits(stats.total)})`],
                  ['selected', `নির্বাচিত (${toBnDigits(selectedIds.size)})`],
                  ['has_email', `ইমেইল (${toBnDigits(stats.withEmail)})`],
                  ['has_wa', `হোয়াটসঅ্যাপ (${toBnDigits(stats.withWa)})`],
                  ['has_phone', `নম্বর (${toBnDigits(stats.withPhone)})`],
                  ['no_wa', `WA নেই (${toBnDigits(stats.noWa)})`],
                ] as const)
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setFilterMode(mode)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                  filterMode === mode
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Selected Members Chips Preview */}
          {selectedMemberRows.length > 0 ? (
            <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-blue-950 tabular-nums">
                  নির্বাচিত প্রাপক: {toBnDigits(selectedMemberRows.length)} জন (ইমেইল:{' '}
                  {toBnDigits(selectedEmailRecipients.length)}
                  {!isDivisionalModerator
                    ? ` · হোয়াটসঅ্যাপ: ${toBnDigits(selectedWaRecipients.length)}`
                    : ''}
                  )
                </span>
                {selectedMemberRows.length > 12 ? (
                  <button
                    type="button"
                    onClick={() => setShowAllSelectedChips((v) => !v)}
                    className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    {showAllSelectedChips ? 'সংক্ষিপ্ত করুন' : 'সব নির্বাচিত নাম দেখুন'}
                  </button>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {(showAllSelectedChips
                  ? selectedMemberRows
                  : selectedMemberRows.slice(0, 12)
                ).map(({ member }) => (
                  <span
                    key={member.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-white text-slate-800 border border-blue-200 rounded-md"
                  >
                    <span className="truncate max-w-[140px]">
                      {member.name} ({member.memberNo})
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleMemberSelected(member.id)}
                      aria-label={`${member.name} বাদ দিন`}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                {!showAllSelectedChips && selectedMemberRows.length > 12 ? (
                  <span className="px-2 py-0.5 text-[11px] font-semibold text-blue-800">
                    + আরও {toBnDigits(selectedMemberRows.length - 12)} জন
                  </span>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              এখনো কোনো সদস্য সিলেক্ট করা নেই — নিচের তালিকা থেকে যাদের নোটিশ পাঠাতে চান তাদের নামের পাশে টিক দিন।
            </div>
          )}
        </div>

        {filteredRows.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            কোনো সদস্য পাওয়া যায়নি।
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                <tr className="text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 pl-4 pr-2 w-10">বাছাই</th>
                  <th className="py-2.5 px-3">সদস্য</th>
                  {!isDivisionalModerator ? <th className="py-2.5 px-3">নাম্বার</th> : null}
                  <th className="py-2.5 px-3">ইমেইল</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">দ্রুত অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {filteredRows.map(({ member, email, waDigits, isFlaggedNoWa }) => {
                  const checked = selectedIds.has(member.id);
                  const st = waStatuses[member.id];
                  return (
                    <tr
                      key={member.id}
                      onClick={() => toggleMemberSelected(member.id)}
                      className={`hover:bg-slate-50/80 cursor-pointer ${checked ? 'bg-blue-50/35' : ''}`}
                    >
                      <td className="py-2.5 pl-4 pr-2 align-middle">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleMemberSelected(member.id);
                          }}
                          aria-label={`${member.name} নির্বাচন করুন`}
                          className="text-blue-700 cursor-pointer"
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400" />
                          )}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 align-middle">
                        <p className="font-semibold text-slate-900">{member.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {member.memberNo} · {member.area}
                        </p>
                      </td>
                      {!isDivisionalModerator ? (
                        <td className="py-2.5 px-3 align-middle">
                          {member.phone ? (
                            <div className="space-y-1" onClick={(e) => e.stopPropagation()}>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-800 border border-slate-200 rounded">
                                <Phone className="w-3 h-3 text-slate-500 shrink-0" />
                                <span>নাম্বার</span>
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {isFlaggedNoWa ? (
                                  <button
                                    type="button"
                                    onClick={() => toggleNoWhatsappFlag(member.id)}
                                    title="পুনরায় হোয়াটসঅ্যাপ সক্রিয় করুন"
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold bg-red-50 text-red-700 border border-red-200 rounded cursor-pointer"
                                  >
                                    <Ban className="w-2.5 h-2.5" />
                                    <span>WA নেই (ফিরান)</span>
                                  </button>
                                ) : waDigits ? (
                                  <button
                                    type="button"
                                    onClick={() => toggleNoWhatsappFlag(member.id)}
                                    title="হোয়াটসঅ্যাপ না থাকলে চিহ্নিত করুন"
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded hover:bg-emerald-100 cursor-pointer"
                                  >
                                    <Check className="w-2.5 h-2.5" />
                                    <span>হোয়াটসঅ্যাপ</span>
                                  </button>
                                ) : (
                                  <span className="text-[10px] text-amber-700">অবৈধ নাম্বার</span>
                                )}

                                {st === 'sent' ? (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700">
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>পাঠানো হয়েছে</span>
                                  </span>
                                ) : st === 'opened' ? (
                                  <span className="text-[10px] font-medium text-blue-700">
                                    WA খোলা হয়েছে
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">নেই</span>
                          )}
                        </td>
                      ) : null}
                      <td className="py-2.5 px-3 align-middle">
                        {email ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded whitespace-nowrap">
                            <Mail className="w-3 h-3 shrink-0" />
                            <span>ইমেইল</span>
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">নেই</span>
                        )}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 align-middle text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          {!isDivisionalModerator && waDigits && !isFlaggedNoWa ? (
                            <a
                              href={buildWaUrl(waDigits, member)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() =>
                                setWaStatuses((prev) => ({ ...prev, [member.id]: 'opened' }))
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100"
                            >
                              <MessageSquare className="w-3 h-3" />
                              <span>WA</span>
                            </a>
                          ) : null}
                          {email ? (
                            <a
                              href={`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(emailSubject.trim() || 'চিরকুমার সংঘ বাংলাদেশ')}&body=${encodeURIComponent(appendOfficialFooter(emailBody, emailViewUrl || undefined))}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                            >
                              <Mail className="w-3 h-3" />
                              <span>Mail</span>
                            </a>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Step 2: Composer Grid: Email & WhatsApp */}
      <div className={`grid grid-cols-1 gap-6 ${isDivisionalModerator ? '' : 'xl:grid-cols-2'}`}>
        {/* 1. Bulk Email Composer */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Mail className="w-4 h-4 text-blue-700" />
              <span>একসাথে সবার ইমেইলে মেইল</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              নির্বাচিত প্রাপক: <strong className="text-slate-900">{toBnDigits(selectedEmailRecipients.length)} জন</strong>
            </p>
          </div>

          {/* Content Picker: Notice / Event / News */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                নোটিশ / ইভেন্ট / নিউজ থেকে নির্বাচন করুন
              </span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                {(
                  [
                    ['notice', 'নোটিশ'],
                    ['event', 'ইভেন্ট'],
                    ['news', 'নিউজ'],
                  ] as const
                ).map(([type, label]) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      setEmailSourceType(type);
                      setEmailSelectedItemId('');
                    }}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                      emailSourceType === type
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <select
              value={emailSelectedItemId}
              onChange={(e) => applySelectedContent('email', emailSourceType, e.target.value)}
              className="w-full px-3 py-2 min-h-[40px] text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              <option value="">
                -- পছন্দমতো{' '}
                {emailSourceType === 'notice'
                  ? 'নোটিশ'
                  : emailSourceType === 'event'
                    ? 'ইভেন্ট'
                    : 'নিউজ'}{' '}
                সিলেক্ট করুন ({toBnDigits(emailPickerItems.length)}টি) --
              </option>
              {emailPickerItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title} {item.dateLabel ? `(${item.dateLabel})` : ''}
                </option>
              ))}
            </select>

            {emailViewUrl ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white border border-blue-200 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium text-slate-700 truncate">
                    যুক্ত লিংক: {emailViewLabel}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={emailViewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center px-3 py-1 text-xs font-bold bg-blue-700 text-white rounded-md hover:bg-blue-800"
                  >
                    View
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailSelectedItemId('');
                      setEmailViewUrl('');
                      setEmailViewLabel('');
                    }}
                    title="লিংক বাদ দিন"
                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-500 hover:text-red-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>বাদ দিন</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                ইমেইলের বিষয় (Subject)
              </label>
              <input
                type="text"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                maxLength={200}
                placeholder="যেমন: জরুরি সাধারণ সভা ও নোটিশ"
                className="w-full px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                ইমেইলের মূল বার্তা
              </label>
              <textarea
                rows={5}
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                maxLength={10000}
                placeholder="সদস্যদের উদ্দেশ্যে আপনার নোটিশ বা বার্তা লিখুন..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              <p className="mt-1.5 text-[11px] text-slate-500">
                প্রতিটি ইমেইলের নিচে স্বয়ংক্রিয়ভাবে{' '}
                {emailViewUrl ? (
                  <>
                    রঙিন <strong className="text-blue-700">View</strong> বাটন,{' '}
                  </>
                ) : null}
                সাইট ও ফেসবুক পেজের লিংক যুক্ত থাকবে।
              </p>
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              {channelStatus?.emailConfigured ? (
                <button
                  type="button"
                  disabled={sendingEmail || selectedEmailRecipients.length === 0}
                  onClick={() => {
                    if (!emailSubject.trim() || !emailBody.trim()) {
                      showToast('ইমেইলের বিষয় ও বার্তা লিখুন', 'error');
                      return;
                    }
                    setConfirmSendChannel('email');
                  }}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {sendingEmail
                      ? 'ইমেইল পাঠানো হচ্ছে...'
                      : `নির্বাচিত সদস্যদের ইমেইল পাঠান (${toBnDigits(selectedEmailRecipients.length)})`}
                  </span>
                </button>
              ) : null}

              {selectedEmailRecipients.length > 0 ? (
                <a
                  href={mailtoHref}
                  className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] text-xs font-semibold rounded-lg transition-colors ${
                    channelStatus?.emailConfigured
                      ? 'text-slate-700 bg-white border border-slate-300 hover:bg-slate-50'
                      : 'text-white bg-blue-700 hover:bg-blue-800'
                  }`}
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>
                    {emailMailtoBatches.length > 1
                      ? `Gmail / ইমেইল অ্যাপে পাঠান (ব্যাচ ${toBnDigits(emailBatchIdx + 1)}/${toBnDigits(emailMailtoBatches.length)})`
                      : `একসাথে Gmail / ইমেইল অ্যাপে পাঠান (${toBnDigits(currentBatchEmails.length)})`}
                  </span>
                </a>
              ) : null}

              <button
                type="button"
                disabled={selectedEmailRecipients.length === 0}
                onClick={() =>
                  copyText(
                    selectedEmailRecipients.map((r) => r.email).join(', '),
                    `${toBnDigits(selectedEmailRecipients.length)}টি ইমেইল`,
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>সব ইমেইল কপি</span>
              </button>
            </div>

            {emailMailtoBatches.length > 1 ? (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                <span>ব্যাচ নির্বাচন:</span>
                {emailMailtoBatches.map((b, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setEmailBatchIdx(idx)}
                    className={`px-2 py-0.5 rounded border cursor-pointer ${
                      emailBatchIdx === idx
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    ব্যাচ {toBnDigits(idx + 1)} ({toBnDigits(b.length)})
                  </button>
                ))}
              </div>
            ) : null}

            {!channelStatus?.emailConfigured ? (
              <p className="text-[11px] text-slate-500">
                সরাসরি সাইট থেকেই অটো ইমেইল পাঠাতে সার্ভারে <code className="text-slate-700">SMTP_HOST</code> /{' '}
                <code className="text-slate-700">SMTP_USER</code> / <code className="text-slate-700">SMTP_PASS</code>{' '}
                (অথবা <code className="text-slate-700">RESEND_API_KEY</code>) যোগ করুন। না দিলেও উপরের <strong>Gmail / ইমেইল অ্যাপ</strong> বাটনে সব সদস্যকে একসাথে BCC-তে নিয়ে পাঠানো যাবে।
              </p>
            ) : null}
          </div>
        </div>

        {/* 2. Bulk WhatsApp Composer (Admin & General Moderator only) */}
        {!isDivisionalModerator ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-emerald-600" />
              <span>একসাথে হোয়াটসঅ্যাপ মেসেজ</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              হোয়াটসঅ্যাপ উপযোগী নির্বাচিত নম্বর:{' '}
              <strong className="text-slate-900">{toBnDigits(selectedWaRecipients.length)} জন</strong>
            </p>
          </div>

          {/* Content Picker: Notice / Event / News */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                নোটিশ / ইভেন্ট / নিউজ থেকে নির্বাচন করুন
              </span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                {(
                  [
                    ['notice', 'নোটিশ'],
                    ['event', 'ইভেন্ট'],
                    ['news', 'নিউজ'],
                  ] as const
                ).map(([type, label]) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      setWaSourceType(type);
                      setWaSelectedItemId('');
                    }}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                      waSourceType === type
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <select
              value={waSelectedItemId}
              onChange={(e) => applySelectedContent('wa', waSourceType, e.target.value)}
              className="w-full px-3 py-2 min-h-[40px] text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            >
              <option value="">
                -- পছন্দমতো{' '}
                {waSourceType === 'notice'
                  ? 'নোটিশ'
                  : waSourceType === 'event'
                    ? 'ইভেন্ট'
                    : 'নিউজ'}{' '}
                সিলেক্ট করুন ({toBnDigits(waPickerItems.length)}টি) --
              </option>
              {waPickerItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title} {item.dateLabel ? `(${item.dateLabel})` : ''}
                </option>
              ))}
            </select>

            {waViewUrl ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white border border-emerald-200 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium text-slate-700 truncate">
                    যুক্ত লিংক: {waViewLabel}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={waViewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center px-3 py-1 text-xs font-bold bg-emerald-600 text-white rounded-md hover:bg-emerald-700"
                  >
                    View
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setWaSelectedItemId('');
                      setWaViewUrl('');
                      setWaViewLabel('');
                    }}
                    title="লিংক বাদ দিন"
                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-500 hover:text-red-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>বাদ দিন</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-slate-700">
                  হোয়াটসঅ্যাপ বার্তা (নাম বসাতে <code className="text-emerald-700">{'{name}'}</code> লিখুন)
                </label>
              </div>
              <textarea
                rows={5}
                value={waMessage}
                onChange={(e) => setWaMessage(e.target.value)}
                maxLength={4096}
                placeholder="আসসালামু আলাইকুম {name} ভাই..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
              <p className="mt-1.5 text-[11px] text-slate-500">
                প্রতিটি হোয়াটসঅ্যাপ মেসেজের নিচে স্বয়ংক্রিয়ভাবে{' '}
                {waViewUrl ? (
                  <>
                    <strong className="text-emerald-700">View</strong> লিংক,{' '}
                  </>
                ) : null}
                সাইট ও ফেসবুক পেজের লিংক যুক্ত থাকবে।
              </p>
            </div>

            {channelStatus?.whatsappConfigured ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <label className="inline-flex items-center gap-1.5 font-medium text-slate-800 cursor-pointer">
                    <input
                      type="radio"
                      checked={waMode === 'text'}
                      onChange={() => setWaMode('text')}
                    />
                    <span>কাস্টম টেক্সট মেসেজ</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 font-medium text-slate-800 cursor-pointer">
                    <input
                      type="radio"
                      checked={waMode === 'template'}
                      onChange={() => setWaMode('template')}
                    />
                    <span>অ্যাপ্রুভড টেমপ্লেট (২৪ ঘণ্টার বাইরের নম্বরে)</span>
                  </label>
                </div>

                {waMode === 'template' ? (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={waTemplateName}
                      onChange={(e) => setWaTemplateName(e.target.value)}
                      placeholder="Template name (e.g. hello_world)"
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                    />
                    <input
                      type="text"
                      value={waTemplateLang}
                      onChange={(e) => setWaTemplateLang(e.target.value)}
                      placeholder="Language (e.g. en_US)"
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                    />
                  </div>
                ) : null}

                <button
                  type="button"
                  disabled={sendingWa || selectedWaRecipients.length === 0}
                  onClick={() => {
                    if (waMode === 'text' && !waMessage.trim()) {
                      showToast('হোয়াটসঅ্যাপ বার্তা লিখুন', 'error');
                      return;
                    }
                    setConfirmSendChannel('wa');
                  }}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {sendingWa && waProgress
                      ? `পাঠানো হচ্ছে (${toBnDigits(waProgress.done)}/${toBnDigits(waProgress.total)})...`
                      : `সার্ভার থেকে নির্বাচিতদের হোয়াটসঅ্যাপ পাঠান (${toBnDigits(selectedWaRecipients.length)})`}
                  </span>
                </button>
              </div>
            ) : null}

            {/* Direct WhatsApp Queue & Broadcast Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={selectedWaRecipients.length === 0}
                onClick={() => {
                  setQueueIndex(0);
                  setQueueActive((prev) => !prev);
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                <span>
                  {queueActive
                    ? 'হোয়াটসঅ্যাপ কিউ বন্ধ করুন'
                    : `অটো হোয়াটসঅ্যাপ কিউ শুরু করুন (${toBnDigits(selectedWaRecipients.length)})`}
                </span>
              </button>

              <button
                type="button"
                disabled={selectedWaRecipients.length === 0}
                onClick={handleDownloadVcf}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ব্রডকাস্ট কন্টাক্ট (.vcf)</span>
              </button>

              <button
                type="button"
                disabled={selectedWaRecipients.length === 0}
                onClick={() =>
                  copyText(
                    selectedWaRecipients.map((r) => `+${r.waDigits}`).join('\n'),
                    `${toBnDigits(selectedWaRecipients.length)}টি নম্বর`,
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>নম্বর কপি</span>
              </button>
            </div>

            {/* Interactive Step-by-Step WhatsApp Queue Box */}
            {currentQueueTarget ? (
              <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold text-emerald-700 uppercase">
                      হোয়াটসঅ্যাপ কিউ · {toBnDigits(queueIndex + 1)} /{' '}
                      {toBnDigits(selectedWaRecipients.length)}
                    </p>
                    <p className="text-sm font-bold text-slate-900 mt-0.5">
                      {currentQueueTarget.member.name}{' '}
                      <span className="text-xs font-normal text-slate-600">
                        ({currentQueueTarget.member.memberNo})
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQueueActive(false)}
                    className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    বন্ধ করুন
                  </button>
                </div>

                <p className="text-xs text-slate-700 bg-white border border-emerald-200 rounded p-2.5 whitespace-pre-line max-h-36 overflow-y-auto">
                  {appendOfficialFooter(
                    personalizeText(waMessage, currentQueueTarget.member),
                    waViewUrl || undefined,
                  )}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={buildWaUrl(currentQueueTarget.waDigits, currentQueueTarget.member)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      const sentId = currentQueueTarget.member.id;
                      setWaStatuses((prev) => ({ ...prev, [sentId]: 'opened' }));
                      if (queueIndex + 1 < selectedWaRecipients.length) {
                        setTimeout(() => setQueueIndex((q) => q + 1), 350);
                      } else {
                        showToast('সব নির্বাচিত সদস্যকে হোয়াটসঅ্যাপে খোলা হয়েছে!');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>WhatsApp-এ মেসেজ দিন ও পরের জনে যান</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => {
                      const targetId = currentQueueTarget.member.id;
                      setNoWhatsappIds((prev) => new Set(prev).add(targetId));
                      setWaStatuses((prev) => ({ ...prev, [targetId]: 'no_whatsapp' }));
                      showToast(`${currentQueueTarget.member.name}-কে "হোয়াটসঅ্যাপ নেই" মার্ক করা হয়েছে`, 'info');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>হোয়াটসঅ্যাপ নেই</span>
                  </button>

                  {queueIndex + 1 < selectedWaRecipients.length ? (
                    <button
                      type="button"
                      onClick={() => setQueueIndex((q) => q + 1)}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                      <span>স্কিপ</span>
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {!channelStatus?.whatsappConfigured ? (
              <p className="text-[11px] text-slate-500">
                কিউ চালু করে দ্রুত একে একে সবাইকে মেসেজ পাঠান, অথবা <strong>.vcf কন্টাক্ট ডাউনলোড</strong> করে ফোনে সেভ করে হোয়াটসঅ্যাপ ব্রডকাস্টে একসাথে সবাইকে মেসেজ দিন। অটো-সেন্ডের জন্য <code className="text-slate-700">WHATSAPP_ACCESS_TOKEN</code> ও <code className="text-slate-700">WHATSAPP_PHONE_NUMBER_ID</code> যোগ করুন।
              </p>
            ) : null}
          </div>
        </div>
        ) : null}
      </div>

      <ConfirmActionModal
        open={confirmSendChannel !== null}
        title={
          confirmSendChannel === 'email'
            ? 'বাল্ক ইমেইল পাঠানো নিশ্চিত করুন'
            : 'বাল্ক হোয়াটসঅ্যাপ পাঠানো নিশ্চিত করুন'
        }
        message={
          confirmSendChannel === 'email'
            ? `আপনি কি ${isDivisionalModerator ? `${currentDivision} বিভাগের ` : ''}নির্বাচিত ${toBnDigits(selectedEmailRecipients.length)} জন সদস্যের ইমেইলে এই বার্তা পাঠাতে চান?`
            : `আপনি কি নির্বাচিত ${toBnDigits(selectedWaRecipients.length)} জন সদস্যের হোয়াটসঅ্যাপে এই বার্তা পাঠাতে চান?`
        }
        busyLabel="পাঠানো হচ্ছে..."
        busy={sendingEmail || sendingWa}
        onCancel={() => setConfirmSendChannel(null)}
        onConfirm={async () => {
          if (confirmSendChannel === 'email') {
            await handleSendBulkEmailServer();
          } else if (confirmSendChannel === 'wa') {
            await handleSendBulkWhatsAppServer();
          }
          setConfirmSendChannel(null);
        }}
      />
    </div>
  );
}
