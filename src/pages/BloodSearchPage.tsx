import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Droplets,
  HeartHandshake,
  Mail,
  MapPin,
  Phone,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  BD_DIVISIONS,
  getDistrictsForDivision,
  getUpazilasForDistrict,
  parseMemberLocation,
} from '../data/bdLocations';
import { BLOOD_GROUPS, Member, PublicBloodDonor } from '../types';
import { readImageFile, toBnDigits } from '../utils/bengali';
import { hasEnglishLetters, translateEnglishToBengali } from '../utils/bnTransliterate';
import { MemberAvatar } from '../components/MemberAvatar';

interface BloodSearchPageProps {
  navigate: (path: string) => void;
}

type BloodTab = 'search' | 'update' | 'register';

type UnifiedDonor =
  | { kind: 'member'; id: string; bloodGroup: string; name: string; area: string; member: Member; loc: ReturnType<typeof parseMemberLocation> }
  | { kind: 'public'; id: string; bloodGroup: string; name: string; area: string; donor: PublicBloodDonor; loc: ReturnType<typeof parseMemberLocation> };

export function BloodSearchPage({ navigate }: BloodSearchPageProps) {
  const {
    state,
    isBootstrapping,
    currentAdmin,
    currentRole,
    currentMemberAuth,
    updateMemberBloodGroup,
    getAuthHeaders,
    showToast,
  } = useStore();

  const isSuperAdmin = Boolean(currentAdmin) && currentRole !== 'moderator';
  const [activeTab, setActiveTab] = useState<BloodTab>('search');
  const [callingDonorId, setCallingDonorId] = useState<string | null>(null);
  const [publicDonors, setPublicDonors] = useState<PublicBloodDonor[]>([]);
  const [loadingPublicDonors, setLoadingPublicDonors] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingDonorId, setDeletingDonorId] = useState<string | null>(null);

  // --- Tab 1: Donor Search Filters ---
  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [division, setDivision] = useState<string>('');
  const [district, setDistrict] = useState<string>('');
  const [upazila, setUpazila] = useState<string>('');
  const [donorQuery, setDonorQuery] = useState<string>('');

  // --- Tab 2: Existing Member Self Blood-Group Update ---
  const [profileQuery, setProfileQuery] = useState<string>('');
  const [candidateMember, setCandidateMember] = useState<Member | null>(null);
  const [confirmedMember, setConfirmedMember] = useState<Member | null>(null);
  const [chosenBloodGroup, setChosenBloodGroup] = useState<string>('');
  const [savingGroup, setSavingGroup] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState<{ name: string; bloodGroup: string } | null>(
    null,
  );

  // --- Tab 3: Standalone (Non-Member) Donor Registration ---
  const donorPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regBloodGroup, setRegBloodGroup] = useState('');
  const [regDivision, setRegDivision] = useState('');
  const [regDistrict, setRegDistrict] = useState('');
  const [regUpazila, setRegUpazila] = useState('');
  const [regPhotoUrl, setRegPhotoUrl] = useState<string | undefined>(undefined);
  const [regPhotoBusy, setRegPhotoBusy] = useState(false);
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regError, setRegError] = useState('');
  const [regSuccess, setRegSuccess] = useState<PublicBloodDonor | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingPublicDonors(true);
    void fetch('/api/public/blood-donors', {
      cache: 'no-store',
      credentials: 'include',
      headers: currentAdmin ? getAuthHeaders() : undefined,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json().catch(() => null)) as { ok?: boolean; donors?: PublicBloodDonor[] } | null;
      })
      .then((body) => {
        if (!active || !body?.ok || !Array.isArray(body.donors)) return;
        setPublicDonors(body.donors);
      })
      .catch(() => {
        // Non-blocking: member donors still render
      })
      .finally(() => {
        if (active) setLoadingPublicDonors(false);
      });
    return () => {
      active = false;
    };
  }, [currentAdmin, getAuthHeaders]);

  const districts = useMemo(() => getDistrictsForDivision(division), [division]);
  const upazilas = useMemo(
    () => getUpazilasForDistrict(division, district),
    [division, district],
  );
  const regDistricts = useMemo(() => getDistrictsForDivision(regDivision), [regDivision]);
  const regUpazilas = useMemo(
    () => getUpazilasForDistrict(regDivision, regDistrict),
    [regDivision, regDistrict],
  );

  const parsedMembers = useMemo(
    () =>
      state.members.map((m) => ({
        member: m,
        loc: parseMemberLocation(m.area),
      })),
    [state.members],
  );

  const donorsWithBloodGroup = useMemo<UnifiedDonor[]>(() => {
    const memberDonors: UnifiedDonor[] = parsedMembers
      .filter((item) => Boolean(item.member.bloodGroup))
      .map(({ member, loc }) => ({
        kind: 'member',
        id: member.id,
        bloodGroup: member.bloodGroup || '',
        name: member.name,
        area: member.area,
        member,
        loc,
      }));
    const standaloneDonors: UnifiedDonor[] = publicDonors.map((donor) => ({
      kind: 'public',
      id: donor.id,
      bloodGroup: donor.bloodGroup,
      name: donor.name,
      area: donor.area,
      donor,
      loc: parseMemberLocation(donor.area),
    }));
    return [...standaloneDonors, ...memberDonors];
  }, [parsedMembers, publicDonors]);

  const filteredDonors = useMemo(() => {
    const q = donorQuery.trim().toLowerCase();
    const bnQ = q && hasEnglishLetters(q) ? translateEnglishToBengali(q, 'location').toLowerCase() : '';

    return donorsWithBloodGroup.filter((item) => {
      if (selectedGroup !== 'all' && item.bloodGroup !== selectedGroup) return false;
      if (division) {
        const divMatch = item.loc.division === division || item.area.includes(division);
        if (!divMatch) return false;
      }
      if (district) {
        const distMatch = item.loc.district === district || item.area.includes(district);
        if (!distMatch) return false;
      }
      if (upazila) {
        const upzMatch = item.loc.upazila === upazila || item.area.includes(upazila);
        if (!upzMatch) return false;
      }
      if (q) {
        const memberNo = item.kind === 'member' ? item.member.memberNo : '';
        const hay = `${item.name} ${memberNo} ${item.area} ${item.bloodGroup}`.toLowerCase();
        const matchRaw = hay.includes(q);
        const matchBn = bnQ ? hay.includes(bnQ) : false;
        if (!matchRaw && !matchBn) return false;
      }
      return true;
    });
  }, [donorsWithBloodGroup, selectedGroup, division, district, upazila, donorQuery]);

  // Tab 2 profile search matches
  const profileMatches = useMemo(() => {
    const q = profileQuery.trim().toLowerCase();
    if (!q) return [];
    const bnNameQ = hasEnglishLetters(q)
      ? translateEnglishToBengali(q, 'name').toLowerCase()
      : '';
    return state.members
      .filter((m) => {
        const hay = `${m.name} ${m.memberNo} ${currentAdmin ? m.phone || '' : ''} ${m.email || ''} ${m.area}`.toLowerCase();
        return hay.includes(q) || (bnNameQ ? hay.includes(bnNameQ) : false);
      })
      .slice(0, 30);
  }, [state.members, profileQuery, currentAdmin]);

  const handleDirectBloodCall = async (id: string, knownPhone?: string) => {
    if (knownPhone) {
      const clean = knownPhone.replace(/[^+\d]/g, '');
      if (clean) {
        window.location.href = `tel:${clean}`;
        return;
      }
    }
    setCallingDonorId(id);
    try {
      const res = await fetch(`/api/public/blood-donor-phone/${encodeURIComponent(id)}`, {
        cache: 'no-store',
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; phone?: string; error?: string };
      if (!res.ok || !body.ok || !body.phone) {
        showToast(body.error || 'রক্তদাতার নম্বর পাওয়া যায়নি', 'error');
        return;
      }
      window.location.href = `tel:${body.phone}`;
    } catch {
      showToast('কল সংযোগ করতে সমস্যা হয়েছে — আবার চেষ্টা করুন', 'error');
    } finally {
      setCallingDonorId(null);
    }
  };

  const handleDeletePublicDonor = async (id: string) => {
    setDeletingDonorId(id);
    try {
      const res = await fetch(`/api/admin/blood-donors/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !body.ok) {
        showToast(body.error || 'রক্তদাতা মুছে ফেলা যায়নি', 'error');
        return;
      }
      setPublicDonors((prev) => prev.filter((d) => d.id !== id));
      setConfirmDeleteId(null);
      showToast('রক্তদাতার তথ্য মুছে ফেলা হয়েছে');
    } catch {
      showToast('রক্তদাতা মুছে ফেলা যায়নি', 'error');
    } finally {
      setDeletingDonorId(null);
    }
  };

  const handleRegPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRegPhotoBusy(true);
    setRegError('');
    try {
      const res = await readImageFile(file, { maxDim: 480, quality: 0.76, targetBytes: 45_000 });
      if (!res.ok) {
        setRegError(res.error);
        showToast(res.error, 'error');
        return;
      }
      setRegPhotoUrl(res.dataUrl);
    } finally {
      setRegPhotoBusy(false);
    }
  };

  const resetRegForm = () => {
    setRegName('');
    setRegPhone('');
    setRegBloodGroup('');
    setRegDivision('');
    setRegDistrict('');
    setRegUpazila('');
    setRegPhotoUrl(undefined);
    setRegError('');
  };

  const handleRegisterDonor = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    const cleanName = regName.trim();
    const cleanPhone = regPhone.trim();
    if (cleanName.length < 2) {
      setRegError('অনুগ্রহ করে আপনার সঠিক নাম লিখুন');
      return;
    }
    if (!cleanPhone) {
      setRegError('অনুগ্রহ করে আপনার মোবাইল নম্বর লিখুন');
      return;
    }
    if (!regBloodGroup) {
      setRegError('অনুগ্রহ করে আপনার রক্তের গ্রুপ নির্বাচন করুন');
      return;
    }
    if (!regDivision || !regDistrict) {
      setRegError('অনুগ্রহ করে বিভাগ ও জেলা নির্বাচন করুন');
      return;
    }
    setRegSubmitting(true);
    try {
      const res = await fetch('/api/public/blood-donors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          phone: cleanPhone,
          bloodGroup: regBloodGroup,
          division: regDivision,
          district: regDistrict,
          upazila: regUpazila || undefined,
          photoUrl: regPhotoUrl || undefined,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        donor?: PublicBloodDonor;
        error?: string;
      };
      if (!res.ok || !body.ok || !body.donor) {
        const msg = body.error || 'রক্তদাতা হিসেবে যুক্ত করা যায়নি — আবার চেষ্টা করুন';
        setRegError(msg);
        showToast(msg, 'error');
        return;
      }
      setPublicDonors((prev) => [body.donor!, ...prev.filter((d) => d.id !== body.donor!.id)]);
      setRegSuccess(body.donor);
      resetRegForm();
      showToast(`${body.donor.name} রক্তদাতা তালিকায় যুক্ত হয়েছেন`);
    } catch {
      const msg = 'সার্ভারের সাথে সংযোগ করা যায়নি — আবার চেষ্টা করুন';
      setRegError(msg);
      showToast(msg, 'error');
    } finally {
      setRegSubmitting(false);
    }
  };

  const resetSearchFilters = () => {
    setSelectedGroup('all');
    setDivision('');
    setDistrict('');
    setUpazila('');
    setDonorQuery('');
  };

  const handleConfirmProfile = () => {
    if (!candidateMember) return;
    setConfirmedMember(candidateMember);
    setChosenBloodGroup(candidateMember.bloodGroup || '');
    setCandidateMember(null);
  };

  const handleSaveBloodGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmedMember || !chosenBloodGroup) {
      showToast('অনুগ্রহ করে আপনার রক্তের গ্রুপ নির্বাচন করুন', 'error');
      return;
    }
    setSavingGroup(true);
    const res = await updateMemberBloodGroup(confirmedMember.id, chosenBloodGroup);
    setSavingGroup(false);
    if (!res.ok) return;

    showToast(`${confirmedMember.name}-এর রক্তের গ্রুপ (${chosenBloodGroup}) সংরক্ষিত হয়েছে`);
    setSavedSuccess({ name: confirmedMember.name, bloodGroup: chosenBloodGroup });
    setConfirmedMember(null);
    setChosenBloodGroup('');
    setProfileQuery('');
  };

  return (
    <section className="py-10 lg:py-14 bg-slate-50/70 min-h-[75vh]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        {/* Page Header + Primary Switch */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-6">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-red-700 inline-flex items-center gap-1.5">
              <Droplets className="w-3.5 h-3.5" />
              <span>জরুরি মানবিক সেবা</span>
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              জরুরি রক্ত সন্ধান
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">
              সংগঠনের রক্তদাতা সদস্যদের গ্রুপ ও বিভাগ, জেলা বা উপজেলা অনুযায়ী খুঁজে নিন। নিবন্ধিত {toBnDigits(donorsWithBloodGroup.length)} জন রক্তদাতা।
            </p>
          </div>

          <div className="flex flex-col gap-2 self-start md:self-auto items-stretch md:items-end">
            <div className="inline-flex flex-wrap p-1 bg-slate-200/80 rounded-xl gap-0.5">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('search');
                  setSavedSuccess(null);
                  setRegSuccess(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'search'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Search className="w-3.5 h-3.5 text-red-600" />
                <span>রক্তদাতা খুঁজুন</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('update');
                  setSavedSuccess(null);
                  setRegSuccess(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'update'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5 text-blue-700" />
                <span>আগে সদস্য হলে রক্তের গ্রুপ যোগ করুন</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveTab('register');
                setSavedSuccess(null);
                setRegSuccess(null);
                setRegError('');
              }}
              className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] text-xs sm:text-sm font-bold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'register'
                  ? 'bg-red-600 text-white border-red-600 shadow-xs'
                  : 'bg-white text-red-700 border-red-300 hover:bg-red-50'
              }`}
            >
              <HeartHandshake className="w-4 h-4" />
              <span>ডোনার হিসেবে যুক্ত হোন</span>
            </button>
          </div>
        </div>

        {activeTab === 'search' ? (
          <div className="space-y-6">
            {/* Filter Controls Card */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
              {/* Blood Group Selector */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700">রক্তের গ্রুপ নির্বাচন করুন</span>
                  {selectedGroup !== 'all' || division || district || upazila || donorQuery ? (
                    <button
                      type="button"
                      onClick={resetSearchFilters}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>সব ফিল্টার রিসেট করুন</span>
                    </button>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedGroup('all')}
                    className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      selectedGroup === 'all'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    সব গ্রুপ
                  </button>
                  {BLOOD_GROUPS.map((bg) => {
                    const active = selectedGroup === bg;
                    return (
                      <button
                        key={bg}
                        type="button"
                        onClick={() => setSelectedGroup(bg)}
                        className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-red-600 text-white border-red-600'
                            : 'bg-white text-red-700 border-red-200 hover:bg-red-50'
                        }`}
                      >
                        {bg}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Cascading Location Filters + Search Query */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-start">
                <div className="space-y-3">
                  <div>
                    <label htmlFor="blood-filter-div" className="block text-xs font-medium text-slate-600 mb-1">
                      বিভাগ
                    </label>
                    <select
                      id="blood-filter-div"
                      value={division}
                      onChange={(e) => {
                        setDivision(e.target.value);
                        setDistrict('');
                        setUpazila('');
                      }}
                      className="w-full px-3 py-2 min-h-[42px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
                    >
                      <option value="">সকল বিভাগ</option>
                      {BD_DIVISIONS.map((d) => (
                        <option key={d.name} value={d.name}>
                          {d.name} বিভাগ
                        </option>
                      ))}
                    </select>
                  </div>

                  {division ? (
                    <div>
                      <label htmlFor="blood-filter-dist" className="block text-xs font-medium text-slate-600 mb-1">
                        জেলা ({division} বিভাগ)
                      </label>
                      <select
                        id="blood-filter-dist"
                        value={district}
                        onChange={(e) => {
                          setDistrict(e.target.value);
                          setUpazila('');
                        }}
                        className="w-full px-3 py-2 min-h-[42px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
                      >
                        <option value="">সকল জেলা</option>
                        {districts.map((dist) => (
                          <option key={dist.name} value={dist.name}>
                            {dist.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}

                  {division && district && upazilas.length > 0 ? (
                    <div>
                      <label htmlFor="blood-filter-upz" className="block text-xs font-medium text-slate-600 mb-1">
                        উপজেলা / থানা ({district})
                      </label>
                      <select
                        id="blood-filter-upz"
                        value={upazila}
                        onChange={(e) => setUpazila(e.target.value)}
                        className="w-full px-3 py-2 min-h-[42px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
                      >
                        <option value="">সকল উপজেলা</option>
                        {upazilas.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                </div>

                <div>
                  <label htmlFor="blood-filter-q" className="block text-xs font-medium text-slate-600 mb-1">
                    নাম বা এলাকা খুঁজুন
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="blood-filter-q"
                      type="text"
                      value={donorQuery}
                      onChange={(e) => setDonorQuery(e.target.value)}
                      placeholder="নাম, এলাকা বা সদস্য নং..."
                      className="w-full pl-9 pr-3 py-2 min-h-[42px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Prompt banner for existing members */}
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-slate-800">
                <span className="font-bold">আপনি কি আগে সদস্য হয়েছেন কিন্তু রক্তের গ্রুপ দেননি?</span>{' '}
                <span className="text-slate-600">আপনার প্রোফাইল খুঁজে মাত্র ১০ সেকেন্ডে রক্তের গ্রুপ যোগ করুন।</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('update')}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>রক্তের গ্রুপ যোগ করুন</span>
              </button>
            </div>

            {/* Donor Cards Grid */}
            {isBootstrapping && loadingPublicDonors ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {[1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="h-44 rounded-xl border border-slate-200 bg-white p-5 animate-pulse"
                  />
                ))}
              </div>
            ) : filteredDonors.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-4">
                <Droplets className="w-10 h-10 text-red-500 mx-auto" />
                <div className="space-y-1">
                  <h2 className="text-lg font-bold text-slate-900">
                    {donorsWithBloodGroup.length === 0
                      ? 'এখনো কোনো রক্তদাতা যুক্ত হননি'
                      : 'এই ফিল্টারে কোনো রক্তদাতা পাওয়া যায়নি'}
                  </h2>
                  <p className="text-sm text-slate-600 max-w-md mx-auto">
                    {donorsWithBloodGroup.length === 0
                      ? 'আগে সদস্য হলে রক্তের গ্রুপ যোগ করুন অথবা সরাসরি ডোনার হিসেবে যুক্ত হোন।'
                      : 'অন্য বিভাগ, জেলা বা উপজেলা পরিবর্তন করে আবার খুঁজে দেখুন।'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('register')}
                    className="px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer"
                  >
                    ডোনার হিসেবে যুক্ত হোন
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('update')}
                    className="px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                  >
                    রক্তের গ্রুপ যোগ করুন
                  </button>
                  {donorsWithBloodGroup.length > 0 ? (
                    <button
                      type="button"
                      onClick={resetSearchFilters}
                      className="px-4 py-2.5 min-h-[42px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      ফিল্টার রিসেট করুন
                    </button>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs font-medium text-slate-600 tabular-nums">
                  মোট {toBnDigits(filteredDonors.length)} জন রক্তদাতা পাওয়া গেছে
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredDonors.map((item) => {
                    const isMember = item.kind === 'member';
                    const photoUrl = isMember ? item.member.photoUrl : item.donor.photoUrl;
                    const photoVisible = isMember ? item.member.photoVisible : true;
                    const phone = isMember ? item.member.phone : item.donor.phone;
                    const hasPhone = isMember ? Boolean(item.member.hasPhone || item.member.phone) : item.donor.hasPhone;
                    const subtitle = isMember
                      ? `সদস্য নং: ${item.member.memberNo} · ${item.member.profession}`
                      : 'স্বেচ্ছাসেবী রক্তদাতা';
                    return (
                      <article
                        key={item.id}
                        className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4 hover:border-red-300 transition-colors"
                      >
                        <div className="flex items-start gap-3.5">
                          <MemberAvatar
                            src={photoUrl}
                            photoVisible={photoVisible}
                            alt={item.name}
                            className="w-14 h-14 rounded-full border border-slate-200 bg-white shrink-0"
                          />

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <h2 className="text-base font-bold text-slate-900 leading-snug truncate">
                                {item.name}
                              </h2>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-600 text-white text-xs font-bold shrink-0">
                                <Droplets className="w-3 h-3" />
                                <span>{item.bloodGroup}</span>
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 tabular-nums">{subtitle}</p>
                            <p className="text-xs text-slate-700 inline-flex items-start gap-1">
                              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                              <span>{item.area}</span>
                            </p>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                          {currentAdmin && phone ? (
                            <a
                              href={`tel:${phone}`}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 tabular-nums"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              <span>{phone}</span>
                            </a>
                          ) : hasPhone ? (
                            <button
                              type="button"
                              onClick={() => void handleDirectBloodCall(item.id, phone)}
                              disabled={callingDonorId === item.id}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[36px] text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60 cursor-pointer"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              <span>{callingDonorId === item.id ? 'সংযুক্ত হচ্ছে...' : 'কল করুন'}</span>
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">মোবাইল দেওয়া নেই</span>
                          )}

                          {isMember ? (
                            <button
                              type="button"
                              onClick={() => navigate(`/member/${item.id}`)}
                              className="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 cursor-pointer"
                            >
                              প্রোফাইল দেখুন
                            </button>
                          ) : isSuperAdmin ? (
                            confirmDeleteId === item.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={deletingDonorId === item.id}
                                  onClick={() => void handleDeletePublicDonor(item.id)}
                                  className="px-2.5 py-1.5 min-h-[34px] text-xs font-semibold text-white bg-rose-600 rounded-lg hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
                                >
                                  {deletingDonorId === item.id ? 'মুছছে...' : 'নিশ্চিত'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2.5 py-1.5 min-h-[34px] text-xs font-semibold text-slate-600 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                                >
                                  না
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(item.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] text-xs font-semibold text-rose-700 bg-rose-50 rounded-lg hover:bg-rose-100 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>মুছুন</span>
                              </button>
                            )
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : activeTab === 'register' ? (
          /* Tab 3: Standalone Non-Member Donor Registration */
          <div className="max-w-2xl mx-auto space-y-6">
            {regSuccess ? (
              <div className="rounded-xl border border-emerald-200 bg-white p-8 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-xl font-bold text-slate-900">
                    ধন্যবাদ! আপনি রক্তদাতা তালিকায় যুক্ত হয়েছেন
                  </h2>
                  <p className="text-sm text-slate-600">
                    <span className="font-semibold text-slate-900">{regSuccess.name}</span> — আপনার রক্তের গ্রুপ{' '}
                    <span className="font-bold text-red-600">{regSuccess.bloodGroup}</span> ({regSuccess.area}) এখন জরুরি রক্ত সন্ধান তালিকায় প্রদর্শিত হচ্ছে।
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRegSuccess(null);
                      setActiveTab('search');
                    }}
                    className="px-5 py-2.5 min-h-[42px] text-xs sm:text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer"
                  >
                    রক্তদাতা তালিকা দেখুন
                  </button>
                  <button
                    type="button"
                    onClick={() => setRegSuccess(null)}
                    className="px-5 py-2.5 min-h-[42px] text-xs sm:text-sm font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    আরও একজন ডোনার যুক্ত করুন
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleRegisterDonor}
                className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5"
              >
                <div className="space-y-1.5 pb-4 border-b border-slate-200">
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900 inline-flex items-center gap-2">
                    <HeartHandshake className="w-5 h-5 text-red-600 shrink-0" />
                    <span>ডোনার হিসেবে যুক্ত হোন</span>
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    সাইটে সদস্য বা বায়োডাটা না হয়েও এই ফর্মটি পূরণ করে সরাসরি জরুরি রক্তদাতা তালিকায় যুক্ত হতে পারবেন।
                  </p>
                </div>

                {regError ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-rose-800"
                  >
                    {regError}
                  </div>
                ) : null}

                {/* Optional Photo Upload */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <MemberAvatar
                    src={regPhotoUrl}
                    photoVisible={true}
                    alt={regName || 'রক্তদাতার ছবি'}
                    className="w-20 h-20 rounded-full border border-slate-200 bg-slate-50 shrink-0"
                  />
                  <div className="space-y-1.5">
                    <label className="block text-sm font-semibold text-slate-800">
                      ছবি (ঐচ্ছিক)
                    </label>
                    <input
                      ref={donorPhotoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleRegPhotoChange(e)}
                      className="sr-only"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={regPhotoBusy}
                        onClick={() => donorPhotoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200/70 disabled:opacity-60 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{regPhotoBusy ? 'লোড হচ্ছে...' : regPhotoUrl ? 'ছবি পরিবর্তন করুন' : 'ছবি আপলোড করুন'}</span>
                      </button>
                      {regPhotoUrl ? (
                        <button
                          type="button"
                          onClick={() => setRegPhotoUrl(undefined)}
                          className="inline-flex items-center gap-1 px-3 py-2 min-h-[38px] text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>বাদ দিন</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Required Name & Phone */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="reg-donor-name" className="block text-sm font-semibold text-slate-800 mb-1.5">
                      নাম <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="reg-donor-name"
                      type="text"
                      required
                      maxLength={100}
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="আপনার পূর্ণ নাম লিখুন"
                      className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-red-600 focus:ring-2 focus:ring-red-600/15 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-donor-phone" className="block text-sm font-semibold text-slate-800 mb-1.5">
                      মোবাইল নম্বর <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="reg-donor-phone"
                      type="tel"
                      required
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="যেমন: 017XXXXXXXX"
                      className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-red-600 focus:ring-2 focus:ring-red-600/15 focus:outline-none tabular-nums"
                    />
                  </div>
                </div>

                {/* Required Blood Group */}
                <div className="space-y-2">
                  <span className="block text-sm font-semibold text-slate-800">
                    রক্তের গ্রুপ <span className="text-red-600">*</span>
                  </span>
                  <div className="grid grid-cols-4 gap-2">
                    {BLOOD_GROUPS.map((bg) => {
                      const active = regBloodGroup === bg;
                      return (
                        <button
                          key={bg}
                          type="button"
                          onClick={() => setRegBloodGroup(bg)}
                          className={`py-2.5 min-h-[44px] rounded-lg text-sm font-bold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-red-600 text-white border-red-600'
                              : 'bg-white text-slate-800 border-slate-300 hover:border-red-300 hover:bg-red-50'
                          }`}
                        >
                          {bg}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Location Selectors: Division, District, Upazila */}
                <div className="space-y-2">
                  <span className="block text-sm font-semibold text-slate-800">
                    ঠিকানা (বিভাগ, জেলা ও উপজেলা) <span className="text-red-600">*</span>
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="reg-donor-div" className="sr-only">বিভাগ</label>
                      <select
                        id="reg-donor-div"
                        required
                        value={regDivision}
                        onChange={(e) => {
                          setRegDivision(e.target.value);
                          setRegDistrict('');
                          setRegUpazila('');
                        }}
                        className="w-full px-3 py-2.5 min-h-[44px] text-sm bg-white border border-slate-300 rounded-lg focus:border-red-600 focus:outline-none"
                      >
                        <option value="">বিভাগ নির্বাচন করুন *</option>
                        {BD_DIVISIONS.map((d) => (
                          <option key={d.name} value={d.name}>
                            {d.name} বিভাগ
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="reg-donor-dist" className="sr-only">জেলা</label>
                      <select
                        id="reg-donor-dist"
                        required
                        disabled={!regDivision}
                        value={regDistrict}
                        onChange={(e) => {
                          setRegDistrict(e.target.value);
                          setRegUpazila('');
                        }}
                        className="w-full px-3 py-2.5 min-h-[44px] text-sm bg-white border border-slate-300 rounded-lg focus:border-red-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                      >
                        <option value="">জেলা নির্বাচন করুন *</option>
                        {regDistricts.map((dist) => (
                          <option key={dist.name} value={dist.name}>
                            {dist.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="reg-donor-upz" className="sr-only">উপজেলা</label>
                      <select
                        id="reg-donor-upz"
                        disabled={!regDistrict || regUpazilas.length === 0}
                        value={regUpazila}
                        onChange={(e) => setRegUpazila(e.target.value)}
                        className="w-full px-3 py-2.5 min-h-[44px] text-sm bg-white border border-slate-300 rounded-lg focus:border-red-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                      >
                        <option value="">উপজেলা / থানা</option>
                        {regUpazilas.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('search')}
                    className="px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={regSubmitting || regPhotoBusy}
                    className="inline-flex items-center justify-center gap-2 px-6 py-2.5 min-h-[44px] text-xs sm:text-sm font-bold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60 cursor-pointer"
                  >
                    <HeartHandshake className="w-4 h-4" />
                    <span>{regSubmitting ? 'জমা হচ্ছে...' : 'রক্তদাতা হিসেবে জমা দিন'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          /* Tab 2: Existing Member Self Blood Group Selection */
          <div className="max-w-3xl mx-auto space-y-6">
            {savedSuccess ? (
              <div className="rounded-xl border border-emerald-200 bg-white p-8 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-xl font-bold text-slate-900">
                    রক্তের গ্রুপ সফলভাবে যোগ হয়েছে!
                  </h2>
                  <p className="text-sm text-slate-600">
                    <span className="font-semibold text-slate-900">{savedSuccess.name}</span> — আপনার রক্তের গ্রুপ{' '}
                    <span className="font-bold text-red-600">{savedSuccess.bloodGroup}</span> এখন জরুরি রক্ত সন্ধান তালিকায় যুক্ত হয়েছে।
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSavedSuccess(null);
                      setActiveTab('search');
                    }}
                    className="px-5 py-2.5 min-h-[42px] text-xs sm:text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer"
                  >
                    জরুরি রক্ত সন্ধান তালিকা দেখুন
                  </button>
                  <button
                    type="button"
                    onClick={() => setSavedSuccess(null)}
                    className="px-5 py-2.5 min-h-[42px] text-xs sm:text-sm font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    আরেকজনের রক্তের গ্রুপ যোগ করুন
                  </button>
                </div>
              </div>
            ) : confirmedMember ? (
              /* Step 3: Blood Group Selector after Confirming Profile */
              <form
                onSubmit={handleSaveBloodGroup}
                className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6"
              >
                <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmedMember(null);
                      setChosenBloodGroup('');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>অন্য প্রোফাইল খুঁজুন</span>
                  </button>
                  <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>প্রোফাইল নিশ্চিত হয়েছে</span>
                  </span>
                </div>

                {/* Confirmed Member Card Summary */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center gap-4">
                  <MemberAvatar
                    src={confirmedMember.photoUrl}
                    photoVisible={confirmedMember.photoVisible}
                    alt={confirmedMember.name}
                    className="w-16 h-16 rounded-full border border-slate-200 bg-white shrink-0"
                  />
                  <div className="min-w-0 space-y-1 text-xs sm:text-sm">
                    <h2 className="text-base font-bold text-slate-900">{confirmedMember.name}</h2>
                    <p className="text-slate-600 tabular-nums">
                      সদস্য নং: {confirmedMember.memberNo}
                    </p>
                    <p className="text-slate-600">{confirmedMember.area}</p>
                    {currentAdmin && confirmedMember.phone ? (
                      <p className="text-slate-600 tabular-nums">মোবাইল: {confirmedMember.phone}</p>
                    ) : null}
                  </div>
                </div>

                {/* Blood Group Selection Grid */}
                <div className="space-y-3">
                  <label className="block text-sm font-bold text-slate-900">
                    আপনার সঠিক রক্তের গ্রুপ নির্বাচন করুন *
                  </label>
                  <div className="grid grid-cols-4 gap-2.5">
                    {BLOOD_GROUPS.map((bg) => {
                      const active = chosenBloodGroup === bg;
                      return (
                        <button
                          key={bg}
                          type="button"
                          onClick={() => setChosenBloodGroup(bg)}
                          className={`py-3 min-h-[48px] rounded-xl text-sm font-bold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-red-600 text-white border-red-600 shadow-xs'
                              : 'bg-white text-slate-800 border-slate-300 hover:border-red-300 hover:bg-red-50/60'
                          }`}
                        >
                          {bg}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmedMember(null);
                      setChosenBloodGroup('');
                    }}
                    className="px-4 py-2.5 min-h-[42px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={savingGroup || !chosenBloodGroup}
                    className="px-6 py-2.5 min-h-[42px] text-xs sm:text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                  >
                    {savingGroup ? 'সংরক্ষণ হচ্ছে...' : 'রক্তের গ্রুপ সেভ করুন'}
                  </button>
                </div>
              </form>
            ) : (
              /* Step 1: Search Member Name -> Inspect Photo + Phone + Email + Address */
              <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
                <div className="space-y-1.5">
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                    পুরোনো সদস্যের রক্তের গ্রুপ যোগ করুন
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    আপনি আগে সদস্য ফর্ম জমা দিয়ে থাকলে নিচে আপনার নাম লিখুন। ফলাফলে ছবি, ইমেইল ও ঠিকানা দেখে আপনার সঠিক প্রোফাইল নিশ্চিত করুন।
                  </p>
                </div>

                <div>
                  <label htmlFor="blood-self-search" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    আপনার নাম বা সদস্য নং লিখুন
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="blood-self-search"
                      type="text"
                      value={profileQuery}
                      onChange={(e) => setProfileQuery(e.target.value)}
                      placeholder="যেমন: মোঃ নাজমুল সেখ বা CKS-101"
                      className="w-full pl-10 pr-4 py-2.5 min-h-[46px] text-sm border border-slate-300 rounded-xl focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                    />
                  </div>
                </div>

                {!profileQuery.trim() ? (
                  <p className="text-xs text-slate-500 text-center py-6 bg-slate-50 rounded-lg border border-dashed border-slate-200">
                    আপনার প্রোফাইল খুঁজতে উপরের বক্সে নাম লিখুন।
                  </p>
                ) : profileMatches.length === 0 ? (
                  <div className="text-center py-8 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                    <p className="text-sm font-semibold text-slate-800">
                      "{profileQuery}" নামে কোনো সদস্য পাওয়া যায়নি
                    </p>
                    <p className="text-xs text-slate-500">
                      বানান মিলিয়ে আবার চেষ্টা করুন অথবা নতুন সদস্য হিসেবে বায়োডাটা জমা দিন।
                    </p>
                    <button
                      type="button"
                      onClick={() => navigate('/biodata')}
                      className="mt-2 inline-flex px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                    >
                      নতুন সদস্য নিবন্ধন ফর্ম
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-slate-600 tabular-nums">
                      পাওয়া গেছে {toBnDigits(profileMatches.length)} জন সদস্য — আপনার সঠিক প্রোফাইলটি নির্বাচন করুন:
                    </p>
                    <div className="space-y-3">
                      {profileMatches.map((m) => (
                        <div
                          key={m.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-blue-300 transition-colors"
                        >
                          <div className="flex items-start gap-3.5 min-w-0">
                            <MemberAvatar
                              src={m.photoUrl}
                              photoVisible={m.photoVisible}
                              alt={m.name}
                              className="w-16 h-16 rounded-full border border-slate-200 bg-white shrink-0"
                            />

                            <div className="min-w-0 space-y-1 text-xs">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm sm:text-base font-bold text-slate-900">{m.name}</p>
                                <span className="text-slate-500 tabular-nums">({m.memberNo})</span>
                                {m.bloodGroup ? (
                                  <span className="px-2 py-0.5 rounded bg-red-600 text-white font-bold">
                                    {m.bloodGroup}
                                  </span>
                                ) : null}
                              </div>
                              <p className="text-slate-700 inline-flex items-start gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                <span>ঠিকানা: {m.area}</span>
                              </p>
                              {(currentAdmin || currentMemberAuth?.id === m.id) ? (
                                <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-700">
                                  {(currentAdmin ? m.phone : currentMemberAuth?.phone) ? (
                                    <span className="inline-flex items-center gap-1 tabular-nums">
                                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                                      <span>
                                        নাম্বার: {currentAdmin ? m.phone : currentMemberAuth?.phone}
                                      </span>
                                    </span>
                                  ) : null}
                                  {(currentAdmin ? m.email : currentMemberAuth?.email) ? (
                                    <span className="inline-flex items-center gap-1 break-all">
                                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                      <span>
                                        ইমেইল: {currentAdmin ? m.email : currentMemberAuth?.email}
                                      </span>
                                    </span>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setCandidateMember(m)}
                            className="px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
                          >
                            {m.bloodGroup ? 'রক্তের গ্রুপ পরিবর্তন' : 'এটি আমার প্রোফাইল'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Step 2: Profile Confirmation Dialog */}
      {candidateMember ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-blood-profile-title"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          onClick={() => setCandidateMember(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <h3 id="confirm-blood-profile-title" className="text-lg font-bold text-slate-900">
                প্রোফাইল নিশ্চিত করুন
              </h3>
              <p className="text-xs sm:text-sm text-slate-600">
                নিচের তথ্যগুলো মিলিয়ে দেখুন — এটি কি আপনার নিজের প্রোফাইল?
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-start gap-3.5">
              <MemberAvatar
                src={candidateMember.photoUrl}
                photoVisible={candidateMember.photoVisible}
                alt={candidateMember.name}
                className="w-16 h-16 rounded-full border border-slate-200 bg-white shrink-0"
              />
              <div className="min-w-0 space-y-1 text-xs">
                <p className="text-sm font-bold text-slate-900">{candidateMember.name}</p>
                <p className="text-slate-600 tabular-nums">সদস্য নং: {candidateMember.memberNo}</p>
                <p className="text-slate-700">ঠিকানা: {candidateMember.area}</p>
                {currentAdmin || currentMemberAuth?.id === candidateMember.id ? (
                  <>
                    <p className="text-slate-700 tabular-nums">
                      মোবাইল:{' '}
                      {(currentAdmin ? candidateMember.phone : currentMemberAuth?.phone) ||
                        'দেওয়া নেই'}
                    </p>
                    <p className="text-slate-700 break-all">
                      ইমেইল:{' '}
                      {(currentAdmin ? candidateMember.email : currentMemberAuth?.email) ||
                        'দেওয়া নেই'}
                    </p>
                  </>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setCandidateMember(null)}
                className="px-4 py-2.5 min-h-[42px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                না, এটি আমি নই
              </button>
              <button
                type="button"
                onClick={handleConfirmProfile}
                className="px-5 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                হ্যাঁ, নিশ্চিত করুন
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
