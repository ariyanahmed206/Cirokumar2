import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Download, Folder, FolderOpen } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { Committee, Member } from '../types';
import { toBnDigits } from '../utils/bengali';
import { preloadPhotocardAssets } from '../utils/photocardCache';
import { MemberAvatar } from '../components/MemberAvatar';
import {
  DIVISION_FOLDER_ORDER,
  getDivisionFolderForCommittee,
  isTopLevelCommittee,
} from '../utils/committeeRoles';

const DigitalIdCardModal = lazy(() =>
  import('../components/DigitalIdCardModal').then((m) => ({ default: m.DigitalIdCardModal })),
);

interface CommitteesPageProps {
  navigate: (path: string) => void;
}

export function CommitteesPage({ navigate }: CommitteesPageProps) {
  const { state } = useStore();
  const [selectedDivision, setSelectedDivision] = useState<string | null>(() => {
    try {
      const q = new URLSearchParams(window.location.search || '').get('division');
      return q ? q.trim() : null;
    } catch {
      return null;
    }
  });

  const syncDivision = (div: string | null) => {
    setSelectedDivision(div);
    try {
      const url = new URL(window.location.href);
      if (div) url.searchParams.set('division', div);
      else url.searchParams.delete('division');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // ignore URL update issues
    }
  };

  const { topLevelCommittees, divisionFolders } = useMemo(() => {
    const top: Committee[] = [];
    const grouped = new Map<string, Committee[]>();
    for (const c of state.committees) {
      if (isTopLevelCommittee(c)) {
        top.push(c);
      } else {
        const divName = getDivisionFolderForCommittee(c) || 'অন্যান্য শাখা ও কমিটি';
        const list = grouped.get(divName) || [];
        list.push(c);
        grouped.set(divName, list);
      }
    }
    const orderRank = (label: string) => {
      const idx = DIVISION_FOLDER_ORDER.indexOf(label);
      return idx === -1 ? 999 : idx;
    };
    const folders = Array.from(grouped.entries())
      .map(([name, committees]) => ({ name, committees }))
      .sort((a, b) => orderRank(a.name) - orderRank(b.name));
    // Ensure আদর্শ নেতা comes before কেন্দ্রীয় কমিটি
    top.sort((a, b) => {
      const aIdeal = a.id === 'com_mxdaege0_8f0b47ae' || a.name.includes('আদর্শ নেতা') ? 0 : 1;
      const bIdeal = b.id === 'com_mxdaege0_8f0b47ae' || b.name.includes('আদর্শ নেতা') ? 0 : 1;
      return aIdeal - bIdeal;
    });
    return { topLevelCommittees: top, divisionFolders: folders };
  }, [state.committees]);

  const activeFolder = selectedDivision
    ? divisionFolders.find((f) => f.name === selectedDivision) || null
    : null;

  const renderCommitteeCard = (committee: Committee) => (
    <article
      key={committee.id}
      onClick={() => navigate(`/committee/${committee.id}`)}
      className="group rounded-xl border border-slate-200 bg-white p-6 hover:border-blue-300 transition-colors cursor-pointer flex flex-col justify-between space-y-6"
    >
      <div className="space-y-2.5">
        <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
          <span>{toBnDigits(committee.assignments.length)} জন সদস্য</span>
          {committee.term ? (
            <>
              <span aria-hidden="true">·</span>
              <span>মেয়াদ {committee.term}</span>
            </>
          ) : null}
        </div>
        <h2 className="text-xl font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
          {committee.name}
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          {committee.description || 'সংগঠনের কার্যক্রম পরিচালনাকারী কমিটি।'}
        </p>
      </div>

      <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-blue-700">
        <span>সদস্যদের তালিকা দেখুন</span>
        <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
      </div>
    </article>
  );

  return (
    <section className="py-12 lg:py-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
        <div className="pb-6 border-b border-slate-200 space-y-1.5">
          <p className="text-xs font-medium text-blue-700 tabular-nums">
            মোট কমিটি: {toBnDigits(state.committees.length)} টি
          </p>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">সংগঠনের কমিটি</h1>
          <p className="text-sm text-slate-600">
            সংঘের কার্যক্রম সুষ্ঠুভাবে পরিচালনার জন্য গঠিত পরিষদ ও বিভাগীয় উপ-কমিটিসমূহ।
          </p>
        </div>

        {state.committees.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-12 text-center text-sm text-slate-600">
            এখনও কোনো কমিটি তৈরি করা হয়নি
          </div>
        ) : activeFolder ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <FolderOpen className="w-6 h-6 text-blue-700 shrink-0" />
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
                    {activeFolder.name}
                  </h2>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {toBnDigits(activeFolder.committees.length)} টি কমিটি
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => syncDivision(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>সব বিভাগে ফিরুন</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {activeFolder.committees.map(renderCommitteeCard)}
            </div>
          </div>
        ) : (
          <div className="space-y-10">
            {topLevelCommittees.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {topLevelCommittees.map(renderCommitteeCard)}
              </div>
            ) : null}

            {divisionFolders.length > 0 ? (
              <div className="space-y-5">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <h2 className="text-lg font-bold text-slate-900">
                    বিভাগীয় কমিটি ও শাখাসমূহ
                  </h2>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {toBnDigits(divisionFolders.length)} টি বিভাগ
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {divisionFolders.map((folder) => {
                    const totalMembers = folder.committees.reduce(
                      (acc, c) => acc + c.assignments.length,
                      0,
                    );
                    return (
                      <button
                        key={folder.name}
                        type="button"
                        onClick={() => syncDivision(folder.name)}
                        className="group text-left rounded-xl border border-slate-200 bg-white p-5 hover:border-blue-300 hover:bg-blue-50/30 transition-colors cursor-pointer flex flex-col justify-between space-y-5"
                      >
                        <div className="flex items-start gap-3.5">
                          <div className="w-11 h-11 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0 group-hover:bg-blue-100 transition-colors">
                            <Folder className="w-5 h-5 text-blue-700" />
                          </div>
                          <div className="min-w-0 space-y-1">
                            <h3 className="text-lg font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                              {folder.name}
                            </h3>
                            <p className="text-xs text-slate-500 tabular-nums">
                              {toBnDigits(folder.committees.length)} টি কমিটি ·{' '}
                              {toBnDigits(totalMembers)} জন সদস্য
                            </p>
                          </div>
                        </div>
                        <div className="space-y-1 text-xs text-slate-600">
                          {folder.committees.slice(0, 3).map((c) => (
                            <p key={c.id} className="truncate">
                              • {c.name}
                            </p>
                          ))}
                          {folder.committees.length > 3 ? (
                            <p className="text-slate-400">
                              +{toBnDigits(folder.committees.length - 3)} টি আরও...
                            </p>
                          ) : null}
                        </div>
                        <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-blue-700">
                          <span>ফোল্ডার খুলুন</span>
                          <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}

interface CommitteeDetailPageProps {
  committeeId: string;
  navigate: (path: string) => void;
}

export function CommitteeDetailPage({ committeeId, navigate }: CommitteeDetailPageProps) {
  const { state, isBootstrapping } = useStore();
  const [cardTarget, setCardTarget] = useState<{ memberId: string; committeeId: string } | null>(
    null,
  );
  const committee = state.committees.find((c) => c.id === committeeId);
  const activeAssignment = cardTarget && committee
    ? committee.assignments.find((a) => a.memberId === cardTarget.memberId) || null
    : null;
  const activeIsExternal = Boolean(activeAssignment?.isExternal);
  const activeMemberFromStore =
    activeAssignment && !activeIsExternal
      ? state.members.find((m) => m.id === activeAssignment.memberId) || null
      : null;
  const activeUsesSnapshot = Boolean(
    activeAssignment && (activeIsExternal || !activeMemberFromStore),
  );
  const activeCardMember: Member | null = cardTarget
    ? activeAssignment && activeUsesSnapshot
      ? {
          id: activeAssignment.memberId,
          memberNo: activeIsExternal ? 'তালিকার বাইরে' : 'স্থায়ী সদস্য',
          name: activeAssignment.name?.trim() || 'নাম নেই',
          age: 0,
          profession: activeAssignment.role || 'সদস্য',
          area: '',
          phone: '',
          email: '',
          hobbies: '',
          about: '',
          photoUrl: activeAssignment.photoUrl,
          photoVisible: Boolean(activeAssignment.photoUrl),
          joinedAt: '',
        }
      : activeMemberFromStore && activeAssignment
        ? {
            ...activeMemberFromStore,
            name: activeAssignment.name?.trim() || activeMemberFromStore.name,
            photoUrl: activeAssignment.photoUrl || activeMemberFromStore.photoUrl,
            photoVisible: Boolean(activeAssignment.photoUrl || activeMemberFromStore.photoUrl),
          }
        : activeMemberFromStore
    : null;

  useEffect(() => {
    if (!committee) return;
    document.title = `${committee.name} — চিরকুমার সংঘ বাংলাদেশ`;
    preloadPhotocardAssets();
    for (const assignment of committee.assignments.slice(0, 8)) {
      const m = assignment.isExternal
        ? null
        : state.members.find((mem) => mem.id === assignment.memberId) || null;
      if (assignment.photoUrl && assignment.photoUrl !== m?.photoUrl) {
        preloadPhotocardAssets({
          id: assignment.memberId,
          photoUrl: assignment.photoUrl,
          photoVisible: true,
        });
      } else if (m && m.photoUrl) {
        preloadPhotocardAssets(m);
      } else if (assignment.photoUrl) {
        preloadPhotocardAssets({
          id: assignment.memberId,
          photoUrl: assignment.photoUrl,
          photoVisible: true,
        });
      }
    }
  }, [committee, state.members]);

  if (!committee && isBootstrapping) {
    return (
      <section className="py-24">
        <div className="max-w-xl mx-auto px-4 text-center space-y-3">
          <div className="w-8 h-8 border-2 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-600">কমিটি লোড হচ্ছে...</p>
        </div>
      </section>
    );
  }

  if (!committee) {
    return (
      <section className="py-20">
        <div className="max-w-xl mx-auto px-4 text-center space-y-4">
          <h1 className="text-2xl font-bold text-slate-900">কমিটি পাওয়া যায়নি</h1>
          <p className="text-sm text-slate-600">আপনি যে কমিটি খুঁজছেন তা বিদ্যমান নেই।</p>
          <button
            type="button"
            onClick={() => navigate('/committees')}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ফিরে যান</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="py-8 lg:py-12">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="pb-6 border-b border-slate-200 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span>{toBnDigits(committee.assignments.length)} জন সদস্য</span>
            {committee.term ? (
              <>
                <span aria-hidden="true">·</span>
                <span>মেয়াদ: {committee.term}</span>
              </>
            ) : null}
          </div>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">{committee.name}</h1>
          {committee.description ? (
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-3xl">
              <span className="font-medium text-slate-800">বর্ণনা: </span>
              {committee.description}
            </p>
          ) : null}
        </div>

        <div className="space-y-4">
          <h2 className="text-lg font-bold text-slate-900">সদস্যরা</h2>
          {committee.assignments.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-10 text-center text-sm text-slate-600">
              এই কমিটিতে এখনও কোনো সদস্য যোগ করা হয়নি
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {committee.assignments.map((assignment) => {
                const isExternal = Boolean(assignment.isExternal);
                const member = isExternal
                  ? null
                  : state.members.find((m) => m.id === assignment.memberId) || null;
                const displayName = assignment.name?.trim() || member?.name || 'নাম নেই';
                const displayPhoto = assignment.photoUrl || member?.photoUrl;
                const usesSnapshotPhoto = Boolean(
                  assignment.photoUrl && assignment.photoUrl !== member?.photoUrl,
                );
                const canOpenProfile = Boolean(member);
                const canOpenCard = Boolean(member || isExternal || assignment.name || assignment.photoUrl);
                const preloadTarget = usesSnapshotPhoto
                  ? assignment.photoUrl
                    ? {
                        id: assignment.memberId,
                        photoUrl: assignment.photoUrl,
                        photoVisible: true,
                      }
                    : null
                  : member;
                return (
                  <article
                    key={assignment.memberId}
                    onClick={() => canOpenProfile && member && navigate(`/member/${member.id}`)}
                    className={`rounded-xl border border-slate-200 bg-white p-5 flex items-center gap-4 ${
                      canOpenProfile ? 'hover:border-blue-300 cursor-pointer transition-colors' : ''
                    }`}
                  >
                    <MemberAvatar
                      memberId={assignment.memberId}
                      committeeId={usesSnapshotPhoto || isExternal ? committee.id : undefined}
                      src={displayPhoto}
                      photoVisible={Boolean(displayPhoto)}
                      alt={displayName}
                      priority
                      className="w-14 h-14 rounded-lg border border-slate-200 bg-white shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs font-semibold text-blue-700">{assignment.role}</p>
                      <h3 className="text-base font-bold text-slate-900 truncate">
                        {displayName}
                      </h3>
                      {member ? (
                        <p className="text-xs text-slate-500 truncate tabular-nums">
                          {member.memberNo} · {member.profession} · {member.area}
                        </p>
                      ) : null}
                    </div>
                    {canOpenCard ? (
                      <button
                        type="button"
                        onMouseEnter={() => preloadTarget && preloadPhotocardAssets(preloadTarget)}
                        onTouchStart={() => preloadTarget && preloadPhotocardAssets(preloadTarget)}
                        onClick={(e) => {
                          e.stopPropagation();
                          setCardTarget({
                            memberId: assignment.memberId,
                            committeeId: committee.id,
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors shrink-0 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>ফটোকার্ড</span>
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {cardTarget && activeCardMember ? (
        <Suspense fallback={null}>
          <DigitalIdCardModal
            member={activeCardMember}
            initialCommitteeId={cardTarget.committeeId}
            isExternal={activeUsesSnapshot}
            onClose={() => setCardTarget(null)}
          />
        </Suspense>
      ) : null}
    </section>
  );
}
