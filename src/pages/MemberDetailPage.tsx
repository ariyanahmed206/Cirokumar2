import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  AtSign,
  BookOpen,
  Briefcase,
  Check,
  Droplets,
  Feather,
  Heart,
  LogIn,
  Mail,
  MapPin,
  Phone,
  Share2,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatBnDate, toBnDigits } from '../utils/bengali';
import { MemberAvatar } from '../components/MemberAvatar';
import { AttachmentPreviewModal } from '../components/ShareAndPreview';
import { buildShareUrl } from '../utils/shareUrl';
import {
  fetchWithAdaptiveTimeout,
  getNetworkQuality,
  readCachedJsonFallback,
  writeCachedJsonFallback,
} from '../utils/networkAdaptive';

interface MemberDetailPageProps {
  memberId: string;
  navigate: (path: string) => void;
}

export function MemberDetailPage({ memberId, navigate }: MemberDetailPageProps) {
  const {
    state,
    isBootstrapping,
    currentMemberAuth,
    currentAdmin,
    updateMemberShareUsername,
    showToast,
  } = useStore();
  const [fallbackMember, setFallbackMember] = useState<(typeof state.members)[number] | null>(null);
  const [loadingFallback, setLoadingFallback] = useState(false);

  // Share-only username inline editor (shown only when logged-in owner views their own profile)
  const [usernameInput, setUsernameInput] = useState('');
  const [usernameEditing, setUsernameEditing] = useState(false);
  const [usernameBusy, setUsernameBusy] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [photoPreviewOpen, setPhotoPreviewOpen] = useState(false);

  const normalizedLookup = memberId.trim().toLowerCase();
  const normalizedLookupNoAt = normalizedLookup.replace(/^@+/, '');
  const stateMember = state.members.find(
    (m) =>
      m.id === memberId ||
      m.memberNo.toLowerCase() === normalizedLookup ||
      (m.username && m.username.toLowerCase() === normalizedLookupNoAt),
  );
  const member =
    stateMember ||
    (fallbackMember &&
    (fallbackMember.id === memberId ||
      fallbackMember.memberNo.toLowerCase() === normalizedLookup ||
      (fallbackMember.username && fallbackMember.username.toLowerCase() === normalizedLookupNoAt))
      ? fallbackMember
      : undefined);

  useEffect(() => {
    setFallbackMember(null);
    if (stateMember || !memberId.trim()) {
      setLoadingFallback(false);
      return;
    }
    let cancelled = false;
    setLoadingFallback(true);
    const cacheKey = `/api/public/member/${encodeURIComponent(memberId)}`;
    const endpoint = `${cacheKey}?t=${Date.now()}`;
    const quality = getNetworkQuality();

    void readCachedJsonFallback<{ ok?: boolean; member?: (typeof state.members)[number] }>(cacheKey)
      .then((cached) => {
        if (!cancelled && cached?.ok && cached.member) {
          setFallbackMember(cached.member);
          setLoadingFallback(false);
        }
      })
      .catch(() => undefined);

    void fetchWithAdaptiveTimeout(endpoint, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
      timeoutMs: quality === 'fast' ? 12_000 : 25_000,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (!cancelled && body?.ok && body.member) {
          setFallbackMember(body.member);
          void writeCachedJsonFallback(cacheKey, body);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingFallback(false);
      });
    return () => {
      cancelled = true;
    };
  }, [memberId, stateMember]);

  useEffect(() => {
    if (member) {
      document.title = `${member.name} (${member.memberNo}) — চিরকুমার সংঘ বাংলাদেশ`;
      setUsernameInput(member.username || '');
    }
  }, [member]);

  if (!member && (isBootstrapping || loadingFallback)) {
    return (
      <section className="py-24">
        <div className="max-w-xl mx-auto px-4 text-center space-y-3">
          <div className="w-8 h-8 border-2 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-600">সদস্য প্রোফাইল লোড হচ্ছে...</p>
        </div>
      </section>
    );
  }

  if (!member) {
    return (
      <section className="py-20">
        <div className="max-w-xl mx-auto px-4 text-center space-y-4">
          <h1 className="text-2xl font-bold text-slate-900">সদস্য পাওয়া যায়নি</h1>
          <p className="text-sm text-slate-600">
            আপনি যে সদস্যের প্রোফাইল খুঁজছেন তা সরানো হয়েছে বা বিদ্যমান নেই।
          </p>
          <button
            type="button"
            onClick={() => navigate('/members')}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ফিরে যান</span>
          </button>
        </div>
      </section>
    );
  }

  const isOwnProfile = Boolean(currentMemberAuth && currentMemberAuth.id === member.id);
  const shareUrl = buildShareUrl(`/member/${member.username || member.id}`);

  const handleSaveUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    setUsernameBusy(true);
    try {
      const cleaned = usernameInput.trim().replace(/^@+/, '').toLowerCase();
      const res = await updateMemberShareUsername(cleaned || null);
      if (!res.ok) {
        showToast(res.error || 'ইউজারনেম সেট করা যায়নি', 'error');
        return;
      }
      setUsernameEditing(false);
      showToast(
        res.username
          ? `শেয়ার ইউজারনেম @${res.username} সেট হয়েছে`
          : 'শেয়ার ইউজারনেম সরানো হয়েছে',
      );
    } finally {
      setUsernameBusy(false);
    }
  };

  const handleCopyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      showToast('শেয়ার লিংক কপি হয়েছে');
      window.setTimeout(() => setCopiedShare(false), 2200);
    } catch {
      // ignore
    }
  };

  const memberCommittees = state.committees
    .map((c) => {
      const found = c.assignments.find((a) => a.memberId === member.id);
      return found ? { committeeId: c.id, committeeName: c.name, role: found.role } : null;
    })
    .filter(
      (item): item is { committeeId: string; committeeName: string; role: string } =>
        item !== null,
    );

  return (
    <section className="py-8 lg:py-12 bg-slate-50/60 min-h-[75vh]">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-5">

        {/* Share Username inline bar strictly for the logged-in profile owner */}
        {isOwnProfile ? (
          <div className="rounded-xl border border-blue-200 bg-white p-4 space-y-3 no-print">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <AtSign className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">
                    আপনার প্রোফাইল শেয়ার ইউজারনেম
                  </p>
                  <p className="text-[11px] text-slate-500 truncate font-mono">{shareUrl}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyShareUrl}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                >
                  {copiedShare ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                  <span>{copiedShare ? 'কপি হয়েছে' : 'লিংক কপি'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setUsernameEditing((v) => !v)}
                  className="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  {usernameEditing
                    ? 'বন্ধ করুন'
                    : member.username
                      ? 'ইউজারনেম পরিবর্তন'
                      : 'ইউজারনেম সেট করুন'}
                </button>
              </div>
            </div>

            {usernameEditing ? (
              <form
                onSubmit={handleSaveUsername}
                className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2.5"
              >
                <div className="flex-1">
                  <input
                    type="text"
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    placeholder="যেমন: rahim_cks (শুধু শেয়ার করার জন্য)"
                    className="w-full px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none font-mono"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    এটি শুধু শেয়ার লিংকের জন্য — মূল ডাটাবেইজ ও সদস্য নম্বর ({member.memberNo}) আগের মতোই থাকবে।
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={usernameBusy}
                  className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 cursor-pointer self-start shrink-0"
                >
                  {usernameBusy ? 'সংরক্ষণ হচ্ছে...' : 'সেভ করুন'}
                </button>
              </form>
            ) : null}
          </div>
        ) : null}

        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          {/* Blue Header */}
          <div className="p-6 sm:p-8 bg-blue-600 flex items-center justify-between gap-6">
            <div className="space-y-3 min-w-0">
              <div className="space-y-1">
                <h1 className="text-2xl sm:text-3xl font-bold text-white leading-tight">
                  {member.name}
                </h1>
                <p className="text-sm text-blue-100 tabular-nums">
                  সদস্য নং: {member.memberNo}
                  {member.username ? ` · @${member.username}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/letter/${encodeURIComponent(member.username || member.id)}`)
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[36px] text-xs sm:text-sm font-semibold text-amber-950 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg transition-colors cursor-pointer"
                >
                  <Feather className="w-3.5 h-3.5" />
                  <span>চিঠি লিখুন</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      isOwnProfile
                        ? '/member/dashboard'
                        : `/member/login?memberNo=${encodeURIComponent(member.memberNo)}`,
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[36px] text-xs sm:text-sm font-semibold text-blue-900 bg-white hover:bg-blue-50 border border-white/90 rounded-lg transition-colors cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{isOwnProfile ? 'ড্যাশবোর্ড' : 'সদস্য লগইন'}</span>
                </button>
              </div>
            </div>

            {member.photoUrl ? (
              <button
                type="button"
                onClick={() => setPhotoPreviewOpen(true)}
                title="অরিজিনাল ছবি বড় করে দেখুন ও ডাউনলোড করুন"
                className="rounded-full shrink-0 cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-white/80"
              >
                <MemberAvatar
                  src={member.photoUrl}
                  photoVisible
                  previewSize="thumb"
                  alt={member.name}
                  className="w-20 h-20 sm:w-24 sm:h-24 rounded-full border-3 border-white bg-white shadow-sm hover:opacity-95 transition-opacity"
                />
              </button>
            ) : (
              <MemberAvatar
                src={undefined}
                photoVisible={false}
                alt={member.name}
                className="w-20 h-20 sm:w-24 sm:h-24 rounded-full border-3 border-white bg-white shadow-sm shrink-0"
                logoClassName="bg-white p-1.5"
              />
            )}
          </div>

          {/* Details Grid */}
          <div className="p-6 sm:p-8 space-y-6">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
              <div className="flex items-start gap-3">
                <Briefcase className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                <div>
                  <dt className="text-xs font-medium text-slate-500">পেশা</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">{member.profession}</dd>
                </div>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">বয়স</dt>
                <dd className="mt-0.5 font-medium text-slate-900 tabular-nums">
                  {toBnDigits(member.age)} বছর
                </dd>
              </div>
              <div className="flex items-start gap-3">
                <MapPin className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                <div>
                  <dt className="text-xs font-medium text-slate-500">এলাকা</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">{member.area}</dd>
                </div>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">যোগদানের তারিখ</dt>
                <dd className="mt-0.5 font-medium text-slate-900 tabular-nums">
                  {formatBnDate(member.joinedAt)}
                </dd>
              </div>
              {member.bloodGroup ? (
                <div className="flex items-start gap-3">
                  <Droplets className="w-4 h-4 text-red-600 mt-1 shrink-0" />
                  <div>
                    <dt className="text-xs font-medium text-slate-500">রক্তের গ্রুপ</dt>
                    <dd className="mt-0.5 font-bold text-red-700">{member.bloodGroup}</dd>
                  </div>
                </div>
              ) : null}
              {member.education ? (
                <div className="flex items-start gap-3">
                  <BookOpen className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                  <div>
                    <dt className="text-xs font-medium text-slate-500">শিক্ষা</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{member.education}</dd>
                  </div>
                </div>
              ) : null}
              {member.hobbies ? (
                <div className="flex items-start gap-3">
                  <Heart className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                  <div>
                    <dt className="text-xs font-medium text-slate-500">শখ</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{member.hobbies}</dd>
                  </div>
                </div>
              ) : null}
            </dl>

            {member.about ? (
              <div className="pt-6 border-t border-slate-100 space-y-1.5">
                <h2 className="text-base font-bold text-slate-900">আমার সম্পর্কে</h2>
                <p className="text-sm sm:text-base text-slate-700 leading-relaxed whitespace-pre-line">
                  {member.about}
                </p>
              </div>
            ) : null}

            {(() => {
              const canViewContact = Boolean(currentAdmin || isOwnProfile);
              const visiblePhone = canViewContact
                ? isOwnProfile
                  ? currentMemberAuth?.phone || member.phone
                  : member.phone
                : undefined;
              const visibleEmail = canViewContact
                ? isOwnProfile
                  ? currentMemberAuth?.email || member.email
                  : member.email
                : undefined;
              if (!visiblePhone && !visibleEmail) return null;
              return (
                <div className="pt-6 border-t border-slate-100 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900">যোগাযোগ</h2>
                    <span className="text-[11px] font-medium text-slate-500">
                      {currentAdmin && !isOwnProfile
                        ? '(শুধুমাত্র এডমিনের জন্য দৃশ্যমান)'
                        : '(শুধুমাত্র আপনার নিজের জন্য দৃশ্যমান)'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {visiblePhone ? (
                      <a
                        href={`tel:${visiblePhone}`}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-blue-700 bg-blue-50/70 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors tabular-nums"
                      >
                        <Phone className="w-4 h-4" />
                        <span>{visiblePhone}</span>
                      </a>
                    ) : null}
                    {visibleEmail ? (
                      <a
                        href={`mailto:${visibleEmail}`}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-blue-700 bg-blue-50/70 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors break-all"
                      >
                        <Mail className="w-4 h-4 shrink-0" />
                        <span>{visibleEmail}</span>
                      </a>
                    ) : null}
                  </div>
                </div>
              );
            })()}

            {memberCommittees.length > 0 ? (
              <div className="pt-6 border-t border-slate-100 space-y-3">
                <h2 className="text-base font-bold text-slate-900">সাংগঠনিক দায়িত্ব</h2>
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {memberCommittees.map((item) => (
                    <li
                      key={item.committeeId}
                      className="px-4 py-3 flex items-center justify-between gap-4 text-sm"
                    >
                      <button
                        type="button"
                        onClick={() => navigate(`/committee/${item.committeeId}`)}
                        className="font-semibold text-blue-700 hover:underline text-left cursor-pointer"
                      >
                        {item.committeeName}
                      </button>
                      <span className="text-slate-600 shrink-0">{item.role}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>
      </div>
      {member.photoUrl ? (
        <AttachmentPreviewModal
          isOpen={photoPreviewOpen}
          onClose={() => setPhotoPreviewOpen(false)}
          title={`${member.name} (${member.memberNo})`}
          imageUrl={member.photoUrl}
        />
      ) : null}
    </section>
  );
}
