import React, { lazy, Suspense, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  Filter,
  FolderUp,
  IdCard,
  Images,
  Layers,
  ListOrdered,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Shuffle,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { Committee, Member } from '../types';
import { getTodayIso, readImageFile, toBnDigits } from '../utils/bengali';
import { MemberAvatar } from './MemberAvatar';
import { preloadPhotocardAssets } from '../utils/photocardCache';
import {
  COMMITTEE_ROLE_POOL_100,
  extractUniqueCommitteeRoles,
  findCentralCommittee,
  generateUniqueCommitteeRoles,
  sortCommitteeAssignmentsByRank,
} from '../utils/committeeRoles';
import {
  BD_DIVISIONS,
  getDistrictsForDivision,
  parseMemberLocation,
  ParsedLocation,
} from '../data/bdLocations';
import { ResilientImage } from './ResilientImage';
import { ConfirmActionModal } from './ConfirmActionModal';

const DigitalIdCardModal = lazy(() =>
  import('./DigitalIdCardModal').then((m) => ({ default: m.DigitalIdCardModal })),
);
const BulkCommitteePhotocardModal = lazy(() =>
  import('./BulkCommitteePhotocardModal').then((m) => ({
    default: m.BulkCommitteePhotocardModal,
  })),
);

function detectDivisionFromText(text: string): string {
  const trimmed = (text || '').trim();
  if (!trimmed) return '';
  const parsed = parseMemberLocation(trimmed);
  return parsed.division || '';
}

function numericMemberNo(memberNo: string): number {
  const match = memberNo.match(/(\d+)/);
  return match ? Number(match[1]) : 999999;
}

function csvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return `"${safe}"`;
}

function downloadCommitteeCsv(committee: Committee, membersById: Map<string, Member>) {
  const header = ['ক্রম', 'সদস্য নং', 'নাম', 'পদবি', 'পেশা', 'এলাকা', 'ফোন'];
  const rows = committee.assignments.map((a, idx) => {
    const isExt = Boolean(a.isExternal);
    const m = isExt ? undefined : membersById.get(a.memberId);
    const displayName = a.name?.trim() || m?.name || (isExt ? 'নাম নেই' : 'অজানা সদস্য');
    return [
      String(idx + 1),
      isExt ? 'তালিকার বাইরে' : m?.memberNo || '',
      displayName,
      a.role || 'সদস্য',
      m?.profession || '',
      m?.area || '',
      m?.phone || '',
    ]
      .map(csvCell)
      .join(',');
  });
  const csv = `\uFEFF${header.map(csvCell).join(',')}\n${rows.join('\n')}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = committee.name.replace(/[^\u0980-\u09FFa-zA-Z0-9_-]+/g, '_');
  a.href = url;
  a.download = `committee_${safeName || committee.id}_${getTodayIso()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const CENTRAL_COMMITTEE_ID = 'com_mxdfuy4i_464a78d3';

function safeZipSegment(value: string): string {
  return (value || '')
    .trim()
    .replace(/[/\\?%*:|"<>]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 48);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি'));
    reader.readAsDataURL(blob);
  });
}

type BulkRoleMode = 'same' | 'individual' | 'random';
type ActivePanel = 'none' | 'single-add' | 'bulk-add' | 'bulk-remove' | 'excel-import';
type SingleAddMode = 'list' | 'manual';
type CommitteeMembershipFilter = 'all' | 'none' | 'in_other';

interface BulkManualRow {
  rowId: string;
  name: string;
  role: string;
  memberNo?: string;
  linkedMemberId?: string;
  photoUrl: string;
  photoIsCustom?: boolean;
  readingPhoto: boolean;
}

const BN_TO_EN_DIGITS: Record<string, string> = {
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

function toEnDigits(input: string): string {
  return (input || '').replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] || d);
}

function normalizeMemberNoKey(raw: string): string {
  const en = toEnDigits(raw).trim().toUpperCase();
  if (!en) return '';
  const digits = en.replace(/[^0-9]/g, '');
  if (!digits) return '';
  const num = Number(digits);
  return Number.isFinite(num) && num > 0 ? String(num) : '';
}

function findMemberByMemberNo(rawNo: string, members: Member[]): Member | undefined {
  const trimmed = toEnDigits(rawNo).trim().toUpperCase();
  if (!trimmed) return undefined;
  const exact = members.find((m) => toEnDigits(m.memberNo).trim().toUpperCase() === trimmed);
  if (exact) return exact;
  const key = normalizeMemberNoKey(trimmed);
  if (!key) return undefined;
  return members.find((m) => normalizeMemberNoKey(m.memberNo) === key);
}

function findBiodataMatchesForRow(
  name: string,
  memberNo: string,
  members: Member[],
): Member[] {
  const qName = (name || '').trim().toLowerCase();
  const qNoKey = normalizeMemberNoKey(memberNo || '');
  const tokens = qName
    .replace(/[.,।:;()\-–—/]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^(মোঃ|মো:|মোহাম্মদ|মোহাম্মাদ|md\.?)$/i, '').trim())
    .filter((t) => t.length >= 2);

  if (!qNoKey && qName.length < 2) return [];

  const scored: Array<{ m: Member; score: number }> = [];
  for (const m of members) {
    let score = 0;
    const mName = m.name.toLowerCase();
    if (qNoKey && normalizeMemberNoKey(m.memberNo) === qNoKey) {
      score += 1000;
    }
    if (qName.length >= 2) {
      if (mName === qName) score += 500;
      else if (mName.includes(qName) || qName.includes(mName)) score += 300;
      else if (tokens.length > 0) {
        let hit = 0;
        for (const t of tokens) {
          if (mName.includes(t)) hit += 1;
        }
        if (hit > 0) score += hit * 60;
      }
    }
    if (score > 0) scored.push({ m, score });
  }
  scored.sort(
    (a, b) => b.score - a.score || numericMemberNo(a.m.memberNo) - numericMemberNo(b.m.memberNo),
  );
  return scored.slice(0, 15).map((s) => s.m);
}

function createEmptyBulkManualRow(seed?: string): BulkManualRow {
  return {
    rowId: `row_${seed || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`}`,
    name: '',
    role: '',
    memberNo: '',
    linkedMemberId: undefined,
    photoUrl: '',
    photoIsCustom: false,
    readingPhoto: false,
  };
}

interface OtherCommitteeInfo {
  committeeId: string;
  committeeName: string;
  role: string;
}

function formatOtherCommitteeSummary(items: OtherCommitteeInfo[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) {
    return `${items[0].committeeName} (${items[0].role})`;
  }
  return items.map((i) => `${i.committeeName} (${i.role})`).join(', ');
}

export function AdminCommitteeManager() {
  const {
    state,
    currentRole,
    currentDivision,
    committeeChangeRequests,
    refreshCommitteeChangeRequests,
    approveCommitteeChangeRequest,
    rejectCommitteeChangeRequest,
    showToast,
    addCommittee,
    deleteCommittee,
    assignCommitteeMember,
    assignExternalCommitteeMember,
    bulkAssignCommitteeMembers,
    bulkAssignExternalCommitteeMembers,
    removeCommitteeMember,
    bulkRemoveCommitteeMembers,
    saveCommitteeOrder,
    permanentSaveCommittee,
  } = useStore();

  const isSuperAdmin = currentRole !== 'moderator';
  const isDivisionalModerator = currentRole === 'moderator' && Boolean(currentDivision);
  const [showReqHistory, setShowReqHistory] = useState(false);
  const [reqActionBusyId, setReqActionBusyId] = useState<string | null>(null);
  const [reqReviewNotes, setReqReviewNotes] = useState<Record<string, string>>({});

  const visibleCommittees = useMemo(() => {
    if (!isDivisionalModerator || !currentDivision) return state.committees;
    return state.committees.filter((c) => {
      if (c.id === CENTRAL_COMMITTEE_ID) return false;
      const byName = detectDivisionFromText(c.name);
      const byDesc = detectDivisionFromText(c.description || '');
      return byName === currentDivision || byDesc === currentDivision;
    });
  }, [isDivisionalModerator, currentDivision, state.committees]);

  const pendingCommitteeRequests = useMemo(
    () => committeeChangeRequests.filter((r) => r.status === 'pending'),
    [committeeChangeRequests],
  );
  const historyCommitteeRequests = useMemo(
    () => committeeChangeRequests.filter((r) => r.status !== 'pending'),
    [committeeChangeRequests],
  );

  // List view state
  const [selectedCommitteeId, setSelectedCommitteeId] = useState<string | null>(null);
  const [createFormOpen, setCreateFormOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDivision, setNewDivision] = useState('');
  const [newTerm, setNewTerm] = useState('২০২৫–২০২৭');
  const [newDesc, setNewDesc] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Detail view state
  const [memberSearch, setMemberSearch] = useState('');
  const [activePanel, setActivePanel] = useState<ActivePanel>('none');
  const [busy, setBusy] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    tone: 'danger' | 'primary';
    busyLabel: string;
    action: () => Promise<void>;
  } | null>(null);

  // Single add state (list vs manual/external)
  const [singleAddMode, setSingleAddMode] = useState<SingleAddMode>('list');
  const [singleDivision, setSingleDivision] = useState('');
  const [singleDistrict, setSingleDistrict] = useState('');
  const [singleMembershipFilter, setSingleMembershipFilter] =
    useState<CommitteeMembershipFilter>('all');
  const [singleSearch, setSingleSearch] = useState('');
  const [singleMemberId, setSingleMemberId] = useState('');
  const [singleRole, setSingleRole] = useState('');

  // Manual (external) member add state
  const [manualName, setManualName] = useState('');
  const [manualRole, setManualRole] = useState('');
  const [manualPhotoUrl, setManualPhotoUrl] = useState<string>('');
  const [manualReadingPhoto, setManualReadingPhoto] = useState(false);
  const manualPhotoInputRef = useRef<HTMLInputElement | null>(null);

  // Inline edit state (role for regular, name + role + photo for external)
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editingRole, setEditingRole] = useState('');
  const [editingIsExternal, setEditingIsExternal] = useState(false);
  const [editingName, setEditingName] = useState('');
  const [editingPhotoUrl, setEditingPhotoUrl] = useState<string | undefined>(undefined);
  const [editingPhotoChanged, setEditingPhotoChanged] = useState(false);
  const [editingRemovePhoto, setEditingRemovePhoto] = useState(false);
  const [editingReadingPhoto, setEditingReadingPhoto] = useState(false);

  // Excel import, zip roster & bulk photocard state
  const [excelRows, setExcelRows] = useState<BulkManualRow[]>([]);
  const [excelFileName, setExcelFileName] = useState('');
  const [excelProgress, setExcelProgress] = useState<{ done: number; total: number } | null>(null);
  const excelFileInputRef = useRef<HTMLInputElement | null>(null);
  const [zipBusy, setZipBusy] = useState<'export' | 'import' | null>(null);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);
  const zipImportInputRef = useRef<HTMLInputElement | null>(null);
  const [bulkPhotocardOpen, setBulkPhotocardOpen] = useState(false);
  const editPhotoInputRef = useRef<HTMLInputElement | null>(null);

  // Quick photocard preview modal
  const [cardTargetMemberId, setCardTargetMemberId] = useState<string | null>(null);

  // Bulk add state (list 2-step wizard vs manual/external multi-row)
  const [bulkAddMode, setBulkAddMode] = useState<SingleAddMode>('list');
  const [bulkStep, setBulkStep] = useState<1 | 2>(1);
  const [bulkDivision, setBulkDivision] = useState('');
  const [bulkDistrict, setBulkDistrict] = useState('');
  const [bulkMembershipFilter, setBulkMembershipFilter] =
    useState<CommitteeMembershipFilter>('all');
  const [bulkSearch, setBulkSearch] = useState('');
  const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([]);
  const [bulkRoleMode, setBulkRoleMode] = useState<BulkRoleMode>('same');
  const [bulkSameRole, setBulkSameRole] = useState('');
  const [bulkIndividualRoles, setBulkIndividualRoles] = useState<Record<string, string>>({});
  const [randomAdvisorCount, setRandomAdvisorCount] = useState<number>(2);
  const [randomLockedRoles, setRandomLockedRoles] = useState<Record<string, string>>({});
  const [randomAssignedRoles, setRandomAssignedRoles] = useState<Record<string, string>>({});

  // Bulk manual (external) multi-row state
  const [bulkManualRows, setBulkManualRows] = useState<BulkManualRow[]>(() => [
    createEmptyBulkManualRow('init_1'),
    createEmptyBulkManualRow('init_2'),
  ]);
  const [bulkManualDefaultRole, setBulkManualDefaultRole] = useState('');
  const [bulkManualProgress, setBulkManualProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const bulkManualFileRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Bulk remove state
  const [removeSelectedIds, setRemoveSelectedIds] = useState<string[]>([]);

  const membersById = useMemo(() => {
    const map = new Map<string, Member>();
    state.members.forEach((m) => map.set(m.id, m));
    return map;
  }, [state.members]);

  const sortedMembers = useMemo(
    () =>
      [...state.members].sort((a, b) => numericMemberNo(a.memberNo) - numericMemberNo(b.memberNo)),
    [state.members],
  );

  // Parse every member's division/district once for fast divisional committee filtering
  const memberLocationsById = useMemo(() => {
    const map = new Map<string, ParsedLocation>();
    for (const m of sortedMembers) {
      map.set(m.id, parseMemberLocation(m.area || ''));
    }
    return map;
  }, [sortedMembers]);

  const divisionStats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of sortedMembers) {
      const div = memberLocationsById.get(m.id)?.division;
      if (div) counts.set(div, (counts.get(div) || 0) + 1);
    }
    return BD_DIVISIONS.map((d) => ({
      name: d.name,
      count: counts.get(d.name) || 0,
    }));
  }, [sortedMembers, memberLocationsById]);

  const getDistrictStats = (divisionName: string) => {
    if (!divisionName) return [];
    const counts = new Map<string, number>();
    for (const m of sortedMembers) {
      const loc = memberLocationsById.get(m.id);
      if (loc?.division === divisionName && loc.district) {
        counts.set(loc.district, (counts.get(loc.district) || 0) + 1);
      }
    }
    const base = getDistrictsForDivision(divisionName);
    const seen = new Set<string>();
    const list: { name: string; count: number }[] = [];
    for (const dist of base) {
      seen.add(dist.name);
      list.push({ name: dist.name, count: counts.get(dist.name) || 0 });
    }
    for (const [name, count] of counts.entries()) {
      if (!seen.has(name)) list.push({ name, count });
    }
    return list;
  };

  const singleDistrictStats = useMemo(
    () => getDistrictStats(singleDivision),
    [singleDivision, sortedMembers, memberLocationsById],
  );

  const hasMemberPhoto = (m: Member): boolean =>
    Boolean(typeof m.photoUrl === 'string' && m.photoUrl.trim());

  const centralCommitteeRoles = useMemo(() => {
    const central = findCentralCommittee(state.committees);
    return extractUniqueCommitteeRoles(central);
  }, [state.committees]);

  const bulkDistrictStats = useMemo(() => {
    if (bulkDivision) return getDistrictStats(bulkDivision);
    const counts = new Map<string, number>();
    for (const m of sortedMembers) {
      const dist = memberLocationsById.get(m.id)?.district;
      if (dist) counts.set(dist, (counts.get(dist) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [bulkDivision, sortedMembers, memberLocationsById]);

  const selectedCommittee = useMemo(
    () => visibleCommittees.find((c) => c.id === selectedCommitteeId) || null,
    [visibleCommittees, selectedCommitteeId],
  );

  const detectedCommitteeDivision = useMemo(() => {
    if (!selectedCommittee) return '';
    return (
      detectDivisionFromText(selectedCommittee.name) ||
      detectDivisionFromText(selectedCommittee.description || '')
    );
  }, [selectedCommittee]);

  const assignedIdSet = useMemo(() => {
    const set = new Set<string>();
    if (selectedCommittee) {
      selectedCommittee.assignments.forEach((a) => set.add(a.memberId));
    }
    return set;
  }, [selectedCommittee]);

  // Map every member -> all OTHER committees they already belong to (for multi-committee visibility)
  const otherCommitteesByMemberId = useMemo(() => {
    const map = new Map<string, OtherCommitteeInfo[]>();
    for (const comm of state.committees) {
      if (selectedCommittee && comm.id === selectedCommittee.id) continue;
      for (const a of comm.assignments) {
        if (a.isExternal) continue;
        const list = map.get(a.memberId) || [];
        list.push({
          committeeId: comm.id,
          committeeName: comm.name,
          role: a.role || 'সদস্য',
        });
        map.set(a.memberId, list);
      }
    }
    return map;
  }, [state.committees, selectedCommittee]);

  const resetDetailPanels = () => {
    setActivePanel('none');
    setSingleAddMode('list');
    setSingleDivision('');
    setSingleDistrict('');
    setSingleMembershipFilter('all');
    setSingleSearch('');
    setSingleMemberId('');
    setSingleRole('');
    setManualName('');
    setManualRole('');
    setManualPhotoUrl('');
    setManualReadingPhoto(false);
    setBulkAddMode('list');
    setBulkStep(1);
    setBulkDivision('');
    setBulkDistrict('');
    setBulkMembershipFilter('all');
    setBulkSearch('');
    setBulkSelectedIds([]);
    setBulkRoleMode('same');
    setBulkSameRole('');
    setBulkIndividualRoles({});
    setRandomAdvisorCount(2);
    setRandomLockedRoles({});
    setRandomAssignedRoles({});
    setBulkManualRows([createEmptyBulkManualRow('reset_1'), createEmptyBulkManualRow('reset_2')]);
    setBulkManualDefaultRole('');
    setBulkManualProgress(null);
    setExcelRows([]);
    setExcelFileName('');
    setExcelProgress(null);
    setRemoveSelectedIds([]);
    setEditingMemberId(null);
    setEditingRole('');
    setEditingIsExternal(false);
    setEditingName('');
    setEditingPhotoUrl(undefined);
    setEditingPhotoChanged(false);
    setEditingRemovePhoto(false);
    setEditingReadingPhoto(false);
  };

  const openCommittee = (id: string) => {
    setSelectedCommitteeId(id);
    setMemberSearch('');
    setConfirmDeleteId(null);
    resetDetailPanels();
  };

  const closeCommittee = () => {
    setSelectedCommitteeId(null);
    setMemberSearch('');
    setCardTargetMemberId(null);
    resetDetailPanels();
  };

  const handleCreateCommittee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      showToast('অনুগ্রহ করে কমিটির নাম পূরণ করুন', 'error');
      return;
    }
    const cleanName = newName.trim();
    const baseDesc = newDesc.trim();
    const scopedDesc =
      isDivisionalModerator &&
      currentDivision &&
      detectDivisionFromText(cleanName) !== currentDivision &&
      detectDivisionFromText(baseDesc) !== currentDivision
        ? `${currentDivision} বিভাগীয় কমিটি${baseDesc ? ` · ${baseDesc}` : ''}`
        : baseDesc;
    setBusy(true);
    const ok = await addCommittee({
      name: cleanName,
      description: scopedDesc,
      term: newTerm.trim() || undefined,
    });
    setBusy(false);
    if (!ok) return;
    setNewName('');
    setNewDivision(isDivisionalModerator && currentDivision ? currentDivision : '');
    setNewDesc('');
    setCreateFormOpen(false);
    if (!isDivisionalModerator) {
      showToast('নতুন কমিটি যোগ করা হয়েছে');
    }
  };

  const handleDeleteCommittee = async (id: string) => {
    setBusy(true);
    const ok = await deleteCommittee(id);
    setBusy(false);
    setConfirmDeleteId(null);
    if (!ok) return;
    if (!isDivisionalModerator) {
      if (selectedCommitteeId === id) {
        closeCommittee();
      }
      showToast('কমিটি মুছে ফেলা হয়েছে', 'info');
    }
  };

  // Filtered committee assignments for detail list
  const filteredAssignments = useMemo(() => {
    if (!selectedCommittee) return [];
    const q = memberSearch.trim().toLowerCase();
    if (!q) return selectedCommittee.assignments;
    return selectedCommittee.assignments.filter((a) => {
      const m = a.isExternal ? undefined : membersById.get(a.memberId);
      const displayName = a.name?.trim() || m?.name || '';
      return (
        a.role.toLowerCase().includes(q) ||
        displayName.toLowerCase().includes(q) ||
        (a.isExternal && 'তালিকার বাইরে'.includes(q)) ||
        (m?.memberNo.toLowerCase().includes(q) ?? false) ||
        (m?.area.toLowerCase().includes(q) ?? false)
      );
    });
  }, [selectedCommittee, memberSearch, membersById]);

  // Live profile match suggestions while adding an external member manually
  const manualProfileMatches = useMemo(() => {
    const q = manualName.trim().toLowerCase();
    if (q.length < 2) return [];
    const matches = sortedMembers.filter((m) => m.name.toLowerCase().includes(q));
    matches.sort((a, b) => {
      const aExact = a.name.toLowerCase() === q ? 0 : a.name.toLowerCase().startsWith(q) ? 1 : 2;
      const bExact = b.name.toLowerCase() === q ? 0 : b.name.toLowerCase().startsWith(q) ? 1 : 2;
      return aExact - bExact;
    });
    return matches.slice(0, 5);
  }, [manualName, sortedMembers]);

  const isCentralCommittee = useMemo(() => {
    if (!selectedCommittee) return false;
    return (
      selectedCommittee.id === CENTRAL_COMMITTEE_ID ||
      /কেন্দ্রী[যয়]/.test(selectedCommittee.name)
    );
  }, [selectedCommittee]);

  // Single add filtered member options (division -> district -> committee status -> search)
  const singleFilteredMembers = useMemo(() => {
    const q = singleSearch.trim().toLowerCase();
    return sortedMembers.filter((m) => {
      const loc = memberLocationsById.get(m.id);
      if (singleDivision && loc?.division !== singleDivision) return false;
      if (singleDistrict && loc?.district !== singleDistrict) return false;
      const inOther = (otherCommitteesByMemberId.get(m.id)?.length || 0) > 0;
      const inAny = inOther || assignedIdSet.has(m.id);
      if (singleMembershipFilter === 'none' && inAny) return false;
      if (singleMembershipFilter === 'in_other' && !inOther) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.memberNo.toLowerCase().includes(q) ||
        m.area.toLowerCase().includes(q)
      );
    });
  }, [
    sortedMembers,
    memberLocationsById,
    singleDivision,
    singleDistrict,
    singleMembershipFilter,
    otherCommitteesByMemberId,
    assignedIdSet,
    singleSearch,
  ]);

  // Bulk add base list before membership status filter (so counts stay accurate)
  const bulkBaseMembers = useMemo(() => {
    const q = bulkSearch.trim().toLowerCase();
    return sortedMembers.filter((m) => {
      const loc = memberLocationsById.get(m.id);
      if (bulkDivision && loc?.division !== bulkDivision) return false;
      if (bulkDistrict && loc?.district !== bulkDistrict) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.memberNo.toLowerCase().includes(q) ||
        m.area.toLowerCase().includes(q) ||
        m.profession.toLowerCase().includes(q)
      );
    });
  }, [sortedMembers, memberLocationsById, bulkDivision, bulkDistrict, bulkSearch]);

  const bulkMembershipCounts = useMemo(() => {
    let none = 0;
    let inOther = 0;
    for (const m of bulkBaseMembers) {
      const otherLen = otherCommitteesByMemberId.get(m.id)?.length || 0;
      if (otherLen > 0) {
        inOther += 1;
      } else if (!assignedIdSet.has(m.id)) {
        none += 1;
      }
    }
    return { all: bulkBaseMembers.length, none, inOther };
  }, [bulkBaseMembers, otherCommitteesByMemberId, assignedIdSet]);

  // Bulk add filtered member list (division -> district -> search -> committee status)
  const bulkFilteredMembers = useMemo(() => {
    if (bulkMembershipFilter === 'all') return bulkBaseMembers;
    return bulkBaseMembers.filter((m) => {
      const inOther = (otherCommitteesByMemberId.get(m.id)?.length || 0) > 0;
      const inAny = inOther || assignedIdSet.has(m.id);
      if (bulkMembershipFilter === 'none') return !inAny;
      return inOther;
    });
  }, [bulkBaseMembers, bulkMembershipFilter, otherCommitteesByMemberId, assignedIdSet]);

  const availableVisibleBulkIds = useMemo(
    () => bulkFilteredMembers.filter((m) => !assignedIdSet.has(m.id)).map((m) => m.id),
    [bulkFilteredMembers, assignedIdSet],
  );

  // Eligible members in the currently filtered district (or visible list):
  // MUST have a photo AND MUST NOT already belong to any other committee (nor this one)
  const eligibleTargetMembersInfo = useMemo(() => {
    const scopeMembers = bulkDistrict
      ? sortedMembers.filter((m) => {
          const loc = memberLocationsById.get(m.id);
          if (bulkDivision && loc?.division !== bulkDivision) return false;
          return loc?.district === bulkDistrict;
        })
      : bulkBaseMembers;

    const eligibleIds: string[] = [];
    let skippedNoPhoto = 0;
    let skippedInOther = 0;
    let skippedBoth = 0;

    for (const m of scopeMembers) {
      if (assignedIdSet.has(m.id)) continue;
      const missingPhoto = !hasMemberPhoto(m);
      const inOther = (otherCommitteesByMemberId.get(m.id)?.length || 0) > 0;
      if (!missingPhoto && !inOther) {
        eligibleIds.push(m.id);
      } else if (missingPhoto && inOther) {
        skippedBoth += 1;
        skippedNoPhoto += 1;
        skippedInOther += 1;
      } else if (missingPhoto) {
        skippedNoPhoto += 1;
      } else {
        skippedInOther += 1;
      }
    }
    return { eligibleIds, skippedNoPhoto, skippedInOther, skippedBoth };
  }, [
    bulkDistrict,
    bulkDivision,
    bulkBaseMembers,
    sortedMembers,
    memberLocationsById,
    assignedIdSet,
    otherCommitteesByMemberId,
  ]);

  const toggleBulkSelect = (memberId: string) => {
    setBulkSelectedIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId],
    );
  };

  const selectAllVisibleBulk = () => {
    setBulkSelectedIds((prev) => {
      const set = new Set(prev);
      availableVisibleBulkIds.forEach((id) => set.add(id));
      return Array.from(set);
    });
  };

  const selectAllEligibleBulk = () => {
    const { eligibleIds, skippedNoPhoto, skippedInOther } = eligibleTargetMembersInfo;
    if (eligibleIds.length === 0) {
      showToast(
        `${bulkDistrict ? `${bulkDistrict} জেলায় ` : ''}ছবিসহ এবং অন্য কমিটিতে নেই এমন কোনো নতুন সদস্য পাওয়া যায়নি`,
        'error',
      );
      return;
    }
    setBulkSelectedIds((prev) => {
      const set = new Set(prev);
      eligibleIds.forEach((id) => set.add(id));
      return Array.from(set);
    });
    const skippedParts: string[] = [];
    if (skippedNoPhoto > 0) skippedParts.push(`ছবি নেই ${toBnDigits(skippedNoPhoto)} জন`);
    if (skippedInOther > 0) skippedParts.push(`অন্য কমিটিতে ${toBnDigits(skippedInOther)} জন`);
    const skipNote = skippedParts.length > 0 ? ` (বাদ: ${skippedParts.join(', ')})` : '';
    showToast(
      `${bulkDistrict ? `${bulkDistrict} জেলার ` : ''}${toBnDigits(eligibleIds.length)} জন সদস্য সিলেক্ট হয়েছে${skipNote}`,
    );
  };

  const handleRollRandomRoles = (
    overrideAdvisorCount?: number,
    overrideLocked?: Record<string, string>,
  ) => {
    const count = overrideAdvisorCount ?? randomAdvisorCount;
    const locked = overrideLocked ?? randomLockedRoles;
    const existingRoles = (selectedCommittee?.assignments || [])
      .filter((a) => !bulkSelectedIds.includes(a.memberId))
      .map((a) => a.role);
    const generated = generateUniqueCommitteeRoles(
      bulkSelectedIds,
      count,
      locked,
      existingRoles,
      centralCommitteeRoles,
    );
    setRandomAssignedRoles(generated);
  };

  const handleAutoSortCommittee = async () => {
    if (!selectedCommittee || selectedCommittee.assignments.length < 2) return;
    const sorted = sortCommitteeAssignmentsByRank(selectedCommittee.assignments, membersById);
    setBusy(true);
    const ok = await saveCommitteeOrder(
      selectedCommittee.id,
      sorted.map((a) => a.memberId),
    );
    setBusy(false);
    if (ok && !isDivisionalModerator) {
      showToast('পদবি অনুযায়ী কমিটি অটো সিরিয়াল করা হয়েছে');
    }
  };

  const handleMoveAssignment = async (memberId: string, direction: 'up' | 'down') => {
    if (!selectedCommittee) return;
    const list = [...selectedCommittee.assignments];
    const idx = list.findIndex((a) => a.memberId === memberId);
    if (idx === -1) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const tmp = list[idx];
    list[idx] = list[targetIdx];
    list[targetIdx] = tmp;
    await saveCommitteeOrder(
      selectedCommittee.id,
      list.map((a) => a.memberId),
    );
  };

  const handleBulkAddSubmit = async () => {
    if (!selectedCommittee || bulkSelectedIds.length === 0) return;
    const existingRoles = selectedCommittee.assignments
      .filter((a) => !bulkSelectedIds.includes(a.memberId))
      .map((a) => a.role);
    let roleMap = randomAssignedRoles;
    if (bulkRoleMode === 'random') {
      const missingAny = bulkSelectedIds.some((id) => !(roleMap[id] || '').trim());
      if (missingAny) {
        roleMap = generateUniqueCommitteeRoles(
          bulkSelectedIds,
          randomAdvisorCount,
          randomLockedRoles,
          existingRoles,
          centralCommitteeRoles,
        );
        setRandomAssignedRoles(roleMap);
      }
    }
    const items = bulkSelectedIds.map((memberId) => ({
      memberId,
      role:
        bulkRoleMode === 'same'
          ? bulkSameRole.trim() || 'সদস্য'
          : bulkRoleMode === 'random'
            ? (roleMap[memberId] || '').trim() || 'সদস্য'
            : (bulkIndividualRoles[memberId] ?? '').trim() || bulkSameRole.trim() || 'সদস্য',
    }));
    setBusy(true);
    const ok = await bulkAssignCommitteeMembers(selectedCommittee.id, items);
    if (ok) {
      if (!isDivisionalModerator) {
        // Auto-sort the committee by hierarchy immediately after bulk add
        const mergedMap = new Map(selectedCommittee.assignments.map((a) => [a.memberId, a]));
        for (const item of items) {
          const prev = mergedMap.get(item.memberId);
          mergedMap.set(item.memberId, prev ? { ...prev, role: item.role } : item);
        }
        const sorted = sortCommitteeAssignmentsByRank(Array.from(mergedMap.values()), membersById);
        await saveCommitteeOrder(
          selectedCommittee.id,
          sorted.map((a) => a.memberId),
        );
        showToast(`${toBnDigits(items.length)} জন সদস্য যুক্ত ও অটো সিরিয়াল করা হয়েছে`);
      }
      resetDetailPanels();
    }
    setBusy(false);
  };

  const handleApproveProfileMatch = async (member: Member) => {
    if (!selectedCommittee) return;
    if (assignedIdSet.has(member.id)) {
      showToast(`'${member.name}' ইতিমধ্যে এই কমিটিতে যুক্ত আছেন`, 'info');
      return;
    }
    setBusy(true);
    const ok = await assignCommitteeMember(
      selectedCommittee.id,
      member.id,
      manualRole.trim() || 'সদস্য',
    );
    setBusy(false);
    if (!ok) return;
    if (!isDivisionalModerator) {
      showToast(`অনুমোদিত: '${member.name}' (${member.memberNo}) প্রোফাইল থেকে কমিটিতে যুক্ত হয়েছে`);
    }
    setManualName('');
    setManualRole('');
    setManualPhotoUrl('');
  };

  const handleExportCommitteeZip = async () => {
    if (!selectedCommittee || selectedCommittee.assignments.length === 0) return;
    setZipBusy('export');
    setZipProgress({ done: 0, total: selectedCommittee.assignments.length });
    try {
      const zip = new JSZip();
      const photosFolder = zip.folder('photos');
      const manifestMembers: Array<{
        order: number;
        memberId: string;
        isExternal: boolean;
        memberNo: string;
        name: string;
        role: string;
        photoFile: string | null;
      }> = [];

      for (let i = 0; i < selectedCommittee.assignments.length; i += 1) {
        const a = selectedCommittee.assignments[i];
        const isExt = Boolean(a.isExternal);
        const mem = isExt ? undefined : membersById.get(a.memberId);
        const displayName = a.name?.trim() || mem?.name || (isExt ? 'নাম নেই' : 'অজানা সদস্য');
        const photoSrc = a.photoUrl || mem?.photoUrl || '';
        let photoFile: string | null = null;

        if (photoSrc && photosFolder) {
          try {
            let blob: Blob | null = null;
            if (photoSrc.startsWith('data:')) {
              const res = await fetch(photoSrc);
              blob = await res.blob();
            } else {
              const res = await fetch(photoSrc);
              if (res.ok) blob = await res.blob();
            }
            if (blob && blob.size > 0 && blob.type.startsWith('image/')) {
              const ext = blob.type.includes('png')
                ? 'png'
                : blob.type.includes('webp')
                  ? 'webp'
                  : 'jpg';
              const idxLabel = String(i + 1).padStart(2, '0');
              const safeName = safeZipSegment(displayName) || 'member';
              const fileName = `${idxLabel}_${safeName}.${ext}`;
              photosFolder.file(fileName, blob);
              photoFile = `photos/${fileName}`;
            }
          } catch {
            photoFile = null;
          }
        }

        manifestMembers.push({
          order: i + 1,
          memberId: a.memberId,
          isExternal: isExt,
          memberNo: isExt ? '' : mem?.memberNo || '',
          name: displayName,
          role: a.role || 'সদস্য',
          photoFile,
        });
        setZipProgress({ done: i + 1, total: selectedCommittee.assignments.length });
      }

      zip.file(
        'committee.json',
        JSON.stringify(
          {
            version: 1,
            committeeId: selectedCommittee.id,
            committeeName: selectedCommittee.name,
            term: selectedCommittee.term || '',
            description: selectedCommittee.description || '',
            exportedAt: new Date().toISOString(),
            members: manifestMembers,
          },
          null,
          2,
        ),
      );

      const outBlob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(outBlob);
      const link = document.createElement('a');
      const safeComm = safeZipSegment(selectedCommittee.name) || selectedCommittee.id;
      link.href = url;
      link.download = `committee_${safeComm}_with_photos_${getTodayIso()}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast(
        `${toBnDigits(manifestMembers.length)} জনের তালিকা ছবিসহ ZIP হিসেবে ডাউনলোড হয়েছে`,
      );
    } catch {
      showToast('ছবিসহ ZIP তৈরি করতে সমস্যা হয়েছে', 'error');
    } finally {
      setZipBusy(null);
      setZipProgress(null);
    }
  };

  const handleImportCommitteeZipChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedCommittee) return;

    setZipBusy('import');
    setZipProgress(null);
    try {
      const zip = await JSZip.loadAsync(file);
      const manifestEntry = zip.file('committee.json');
      if (!manifestEntry) {
        showToast('এই ZIP ফাইলে committee.json পাওয়া যায়নি', 'error');
        return;
      }
      const parsed = JSON.parse(await manifestEntry.async('text'));
      const rawMembers = Array.isArray(parsed?.members) ? parsed.members : [];
      if (rawMembers.length === 0) {
        showToast('ZIP ফাইলে কোনো সদস্যের তথ্য নেই', 'error');
        return;
      }

      setZipProgress({ done: 0, total: rawMembers.length });
      let savedCount = 0;

      for (let i = 0; i < rawMembers.length; i += 1) {
        const entry = rawMembers[i];
        const name = String(entry?.name || '').trim();
        const role = String(entry?.role || 'সদস্য').trim() || 'সদস্য';
        const rawMemberId = String(entry?.memberId || '').trim();
        const isExtFlag = Boolean(entry?.isExternal);
        const photoPath = typeof entry?.photoFile === 'string' ? entry.photoFile.trim() : '';

        if (!name) {
          setZipProgress({ done: i + 1, total: rawMembers.length });
          continue;
        }

        let photoDataUrl: string | undefined;
        if (photoPath && !photoPath.includes('..') && !photoPath.startsWith('/')) {
          const zFile = zip.file(photoPath);
          if (zFile) {
            const rawBlob = await zFile.async('blob');
            const lower = photoPath.toLowerCase();
            const inferredType = lower.endsWith('.png')
              ? 'image/png'
              : lower.endsWith('.webp')
                ? 'image/webp'
                : rawBlob.type && rawBlob.type.startsWith('image/')
                  ? rawBlob.type
                  : 'image/jpeg';
            const typedBlob = rawBlob.type ? rawBlob : new Blob([rawBlob], { type: inferredType });
            if (typedBlob.size > 0 && typedBlob.size <= 12 * 1024 * 1024) {
              photoDataUrl = await blobToDataUrl(typedBlob);
            }
          }
        }

        const matchedInternal =
          !isExtFlag && rawMemberId && membersById.has(rawMemberId)
            ? membersById.get(rawMemberId)
            : undefined;

        let ok = false;
        if (matchedInternal) {
          ok = await assignCommitteeMember(selectedCommittee.id, matchedInternal.id, role, {
            name,
            ...(photoDataUrl ? { photoUrl: photoDataUrl } : {}),
          });
        } else {
          ok = await assignExternalCommitteeMember(selectedCommittee.id, {
            ...(rawMemberId && isExtFlag ? { memberId: rawMemberId } : {}),
            name,
            role,
            ...(photoDataUrl ? { photoUrl: photoDataUrl } : {}),
          });
        }
        if (ok) savedCount += 1;
        setZipProgress({ done: i + 1, total: rawMembers.length });
      }

      showToast(`${toBnDigits(savedCount)} জন সদস্য ছবিসহ কমিটিতে আপলোড হয়েছে`);
    } catch {
      showToast('ZIP ফাইলটি পড়া যায়নি — সঠিক ছবিসহ ZIP ফাইল আপলোড করুন', 'error');
    } finally {
      setZipBusy(null);
      setZipProgress(null);
    }
  };

  const handleManualPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (manualPhotoInputRef.current) manualPhotoInputRef.current.value = '';
    if (!file) return;
    setManualReadingPhoto(true);
    try {
      const res = await readImageFile(file, { preserveOriginal: true });
      if (!res.ok) {
        showToast(res.error || 'ছবি পড়া যায়নি', 'error');
        return;
      }
      setManualPhotoUrl(res.dataUrl);
    } finally {
      setManualReadingPhoto(false);
    }
  };

  const handleEditPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (editPhotoInputRef.current) editPhotoInputRef.current.value = '';
    if (!file) return;
    setEditingReadingPhoto(true);
    try {
      const res = await readImageFile(file, { preserveOriginal: true });
      if (!res.ok) {
        showToast(res.error || 'ছবি পড়া যায়নি', 'error');
        return;
      }
      setEditingPhotoUrl(res.dataUrl);
      setEditingPhotoChanged(true);
      setEditingRemovePhoto(false);
    } finally {
      setEditingReadingPhoto(false);
    }
  };

  const handleManualAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCommittee) return;
    if (!manualName.trim()) {
      showToast('অনুগ্রহ করে সদস্যের নাম লিখুন', 'error');
      return;
    }
    setBusy(true);
    const ok = await assignExternalCommitteeMember(selectedCommittee.id, {
      name: manualName.trim(),
      role: manualRole.trim() || 'সদস্য',
      photoUrl: manualPhotoUrl || undefined,
    });
    setBusy(false);
    if (!ok) return;
    if (!isDivisionalModerator) {
      showToast('তালিকার বাইরের সদস্য কমিটিতে যুক্ত হয়েছে');
    }
    setManualName('');
    setManualRole('');
    setManualPhotoUrl('');
  };

  const updateBulkManualRow = (rowId: string, patch: Partial<BulkManualRow>) => {
    setBulkManualRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  };

  const handleBulkManualPhotoChange = async (
    rowId: string,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    const inputEl = bulkManualFileRefs.current[rowId];
    if (inputEl) inputEl.value = '';
    if (!file) return;
    updateBulkManualRow(rowId, { readingPhoto: true });
    try {
      const res = await readImageFile(file, { preserveOriginal: true });
      if (!res.ok) {
        showToast(res.error || 'ছবি পড়া যায়নি', 'error');
        return;
      }
      updateBulkManualRow(rowId, { photoUrl: res.dataUrl, photoIsCustom: true });
    } finally {
      updateBulkManualRow(rowId, { readingPhoto: false });
    }
  };

  const addBulkManualRow = () => {
    setBulkManualRows((prev) => [...prev, createEmptyBulkManualRow()]);
  };

  const removeBulkManualRow = (rowId: string) => {
    setBulkManualRows((prev) => {
      if (prev.length <= 1) {
        return [createEmptyBulkManualRow()];
      }
      return prev.filter((r) => r.rowId !== rowId);
    });
  };

  const saveMixedCommitteeRows = async (
    rows: BulkManualRow[],
    defaultRole: string,
    onProgress: (done: number, total: number) => void,
  ): Promise<{ addedCount: number; failedIndices: number[] }> => {
    if (!selectedCommittee) return { addedCount: 0, failedIndices: rows.map((_, i) => i) };
    const failedIndices: number[] = [];
    let addedCount = 0;

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const cleanName = r.name.trim();
      const cleanRole = r.role.trim() || defaultRole.trim() || 'সদস্য';
      const linkedMem = r.linkedMemberId ? membersById.get(r.linkedMemberId) : undefined;
      let ok = false;
      if (linkedMem) {
        ok = await assignCommitteeMember(selectedCommittee.id, linkedMem.id, cleanRole, {
          name: cleanName,
          ...(r.photoIsCustom && r.photoUrl ? { photoUrl: r.photoUrl } : {}),
        });
      } else {
        ok = await assignExternalCommitteeMember(selectedCommittee.id, {
          name: cleanName,
          role: cleanRole,
          ...(r.photoUrl ? { photoUrl: r.photoUrl } : {}),
        });
      }
      if (ok) addedCount += 1;
      else failedIndices.push(i);
      onProgress(i + 1, rows.length);
    }

    return { addedCount, failedIndices };
  };

  const handleBulkManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCommittee) return;
    const validRows = bulkManualRows.filter((r) => r.name.trim().length > 0);
    if (validRows.length === 0) {
      showToast('কমপক্ষে একজনের নাম লিখুন', 'error');
      return;
    }
    const hasLinked = validRows.some((r) => Boolean(r.linkedMemberId && membersById.has(r.linkedMemberId)));
    setBusy(true);
    setBulkManualProgress({ done: 0, total: validRows.length });

    let result: { addedCount: number; failedIndices: number[] };
    if (hasLinked) {
      result = await saveMixedCommitteeRows(validRows, bulkManualDefaultRole, (done, total) =>
        setBulkManualProgress({ done, total }),
      );
    } else {
      const items = validRows.map((r) => ({
        name: r.name.trim(),
        role: r.role.trim() || bulkManualDefaultRole.trim() || 'সদস্য',
        photoUrl: r.photoUrl || undefined,
      }));
      result = await bulkAssignExternalCommitteeMembers(
        selectedCommittee.id,
        items,
        (done, total) => setBulkManualProgress({ done, total }),
      );
    }

    setBulkManualProgress(null);
    setBusy(false);

    if (result.failedIndices.length === 0) {
      if (!isDivisionalModerator) {
        showToast(`${toBnDigits(result.addedCount)} জন সদস্য কমিটিতে যুক্ত হয়েছে`);
      }
      resetDetailPanels();
      return;
    }

    if (result.addedCount > 0) {
      showToast(
        `${toBnDigits(result.addedCount)} জন যুক্ত হয়েছে, ${toBnDigits(result.failedIndices.length)} জন যুক্ত হয়নি`,
        'error',
      );
      const failedSet = new Set(result.failedIndices);
      setBulkManualRows(validRows.filter((_, idx) => failedSet.has(idx)));
    }
  };

  const handleDownloadSampleExcel = () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['নাম', 'পদবী', 'সদস্য নং'],
      ['মোঃ রহিম উদ্দিন', 'সভাপতি', 'CKS-101'],
      ['মোঃ করিম মিয়া', 'সাধারণ সম্পাদক', 'CKS-102'],
      ['মোঃ সাজ্জাদ হোসেন', 'উপদেষ্টা', ''],
    ]);
    ws['!cols'] = [{ wch: 28 }, { wch: 24 }, { wch: 16 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Committee');
    XLSX.writeFile(wb, 'committee_demo.xlsx');
    showToast('ডেমো এক্সেল ডাউনলোড হয়েছে — নাম, পদবী ও সদস্য নং (ঐচ্ছিক) বসিয়ে আপলোড করুন');
  };

  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const workbook = XLSX.read(buf, { type: 'array' });
      const firstSheet = workbook.SheetNames[0];
      if (!firstSheet) {
        showToast('এক্সেল ফাইলে কোনো শীট পাওয়া যায়নি', 'error');
        return;
      }
      const sheet = workbook.Sheets[firstSheet];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
      const parsed: BulkManualRow[] = [];
      let startIdx = 0;
      let nameIdx = 0;
      let roleIdx = 1;
      let memberNoIdx = -1;
      let matchedCount = 0;

      if (matrix.length > 0) {
        const firstRow = Array.isArray(matrix[0]) ? matrix[0] : [];
        const headers = firstRow.map((cell) => String(cell ?? '').trim().toLowerCase());
        const foundName = headers.findIndex((h) => h.includes('নাম') || h.includes('name'));
        const foundRole = headers.findIndex(
          (h) =>
            h.includes('পদব') ||
            h.includes('role') ||
            h.includes('designation') ||
            h.includes('post'),
        );
        const foundNo = headers.findIndex(
          (h) =>
            h.includes('সদস্য নং') ||
            h.includes('সদস্য নম') ||
            h.includes('সদস্য আইডি') ||
            h.includes('member no') ||
            h.includes('member_no') ||
            h.includes('memberno') ||
            h.includes('cks') ||
            h === 'id' ||
            h.includes('আইডি'),
        );
        const looksLikeHeader = foundName >= 0 || foundRole >= 0 || foundNo >= 0;
        if (looksLikeHeader) {
          startIdx = 1;
          if (foundName >= 0) nameIdx = foundName;
          if (foundRole >= 0) roleIdx = foundRole;
          if (foundNo >= 0) memberNoIdx = foundNo;
        } else {
          // Headerless 3-column sheet detection if col 2 looks like CKS-... or numeric id
          const sampleCol2 = String(firstRow[2] ?? '').trim();
          if (sampleCol2 && /^(CKS[- ]?)?[০-৯0-9]{1,6}$/i.test(sampleCol2)) {
            memberNoIdx = 2;
          }
        }
      }

      for (let i = startIdx; i < matrix.length; i += 1) {
        const row = Array.isArray(matrix[i]) ? matrix[i] : [];
        const name = String(row[nameIdx] ?? '').trim();
        const role = roleIdx >= 0 ? String(row[roleIdx] ?? '').trim() : '';
        const rawMemberNo = memberNoIdx >= 0 ? String(row[memberNoIdx] ?? '').trim() : '';
        if (!name && !rawMemberNo) continue;

        const matchedMem = rawMemberNo ? findMemberByMemberNo(rawMemberNo, sortedMembers) : undefined;
        if (matchedMem) matchedCount += 1;

        parsed.push({
          rowId: `xlsx_${i}_${Date.now().toString(36)}`,
          name: name || matchedMem?.name || '',
          role: role || 'সদস্য',
          memberNo: rawMemberNo,
          linkedMemberId: matchedMem?.id,
          photoUrl: matchedMem?.photoUrl || '',
          photoIsCustom: false,
          readingPhoto: false,
        });
      }
      if (parsed.length === 0) {
        showToast('এক্সেল ফাইলে কোনো বৈধ নাম, পদবী বা সদস্য নং পাওয়া যায়নি', 'error');
        return;
      }
      setExcelFileName(file.name);
      setExcelRows(parsed);
      showToast(
        matchedCount > 0
          ? `${toBnDigits(parsed.length)} জনের তালিকা লোড হয়েছে — সদস্য নং থেকে ${toBnDigits(matchedCount)} জনের বায়োডাটা ও ছবি মিলেছে!`
          : `${toBnDigits(parsed.length)} জনের তালিকা লোড হয়েছে — নিচের সিলেক্ট বক্স থেকে বায়োডাটা ম্যাচ বা ছবি যোগ করুন`,
      );
    } catch {
      showToast('এক্সেল ফাইলটি পড়া যায়নি — সঠিক .xlsx, .xls বা .csv ফাইল দিন', 'error');
    }
  };

  const handleExcelRowPhotoPick = async (rowId: string, file?: File) => {
    if (!file) return;
    setExcelRows((prev) =>
      prev.map((r) => (r.rowId === rowId ? { ...r, readingPhoto: true } : r)),
    );
    try {
      const res = await readImageFile(file, { preserveOriginal: true });
      if (!res.ok) {
        setExcelRows((prev) =>
          prev.map((r) => (r.rowId === rowId ? { ...r, readingPhoto: false } : r)),
        );
        showToast(res.error || 'ছবি পড়া যায়নি', 'error');
        return;
      }
      setExcelRows((prev) =>
        prev.map((r) =>
          r.rowId === rowId
            ? { ...r, photoUrl: res.dataUrl, photoIsCustom: true, readingPhoto: false }
            : r,
        ),
      );
    } catch (err: any) {
      setExcelRows((prev) =>
        prev.map((r) => (r.rowId === rowId ? { ...r, readingPhoto: false } : r)),
      );
      showToast(err?.message || 'ছবি পড়া যায়নি', 'error');
    }
  };

  const handleSelectBiodataForRow = (
    target: 'excel' | 'manual',
    rowId: string,
    memberId: string,
  ) => {
    const updater = (prev: BulkManualRow[]) =>
      prev.map((r) => {
        if (r.rowId !== rowId) return r;
        if (!memberId) {
          return {
            ...r,
            linkedMemberId: undefined,
            ...(r.photoIsCustom ? {} : { photoUrl: '' }),
          };
        }
        const mem = membersById.get(memberId);
        if (!mem) return r;
        return {
          ...r,
          linkedMemberId: mem.id,
          memberNo: mem.memberNo,
          // Keep manual/Excel name untouched; automatically pull biodata photo unless custom uploaded
          photoUrl: r.photoIsCustom && r.photoUrl ? r.photoUrl : mem.photoUrl || '',
        };
      });
    if (target === 'excel') setExcelRows(updater);
    else setBulkManualRows(updater);
  };

  const handleSaveExcelCommitteeRows = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCommittee) return;
    const validRows = excelRows.filter((r) => r.name.trim().length > 0);
    if (validRows.length === 0) {
      showToast('সেভ করার মতো কোনো সদস্য নেই', 'error');
      return;
    }
    const hasLinked = validRows.some((r) => Boolean(r.linkedMemberId && membersById.has(r.linkedMemberId)));
    setBusy(true);
    setExcelProgress({ done: 0, total: validRows.length });

    let result: { addedCount: number; failedIndices: number[] };
    if (hasLinked) {
      result = await saveMixedCommitteeRows(validRows, 'সদস্য', (done, total) =>
        setExcelProgress({ done, total }),
      );
    } else {
      const items = validRows.map((r) => ({
        name: r.name.trim(),
        role: r.role.trim() || 'সদস্য',
        photoUrl: r.photoUrl || undefined,
      }));
      result = await bulkAssignExternalCommitteeMembers(
        selectedCommittee.id,
        items,
        (done, total) => setExcelProgress({ done, total }),
      );
    }

    setExcelProgress(null);
    setBusy(false);

    if (result.failedIndices.length === 0) {
      if (!isDivisionalModerator) {
        showToast(`${toBnDigits(result.addedCount)} জন সদস্য (ছবিসহ) কমিটিতে স্থায়ীভাবে সেভ হয়েছে!`);
      }
      resetDetailPanels();
      return;
    }
    if (result.addedCount > 0) {
      showToast(
        `${toBnDigits(result.addedCount)} জন সেভ হয়েছে, ${toBnDigits(result.failedIndices.length)} জন হয়নি`,
        'error',
      );
      const failedSet = new Set(result.failedIndices);
      setExcelRows(validRows.filter((_, idx) => failedSet.has(idx)));
    }
  };

  const requestPermanentSave = () => {
    if (!selectedCommittee) return;
    if (selectedCommittee.assignments.length === 0) {
      showToast('পার্মানেন্ট সেভ করতে আগে কমিটিতে সদস্য যোগ করুন', 'error');
      return;
    }
    setPendingConfirm({
      title: 'কমিটি পার্মানেন্ট সেভ নিশ্চিত করুন',
      message: `আপনি কি '${selectedCommittee.name}' কমিটির সব (${toBnDigits(selectedCommittee.assignments.length)} জন) সদস্যের নাম, পদবি ও ছবি স্থায়ীভাবে সেভ করতে চান? এরপর কোনো সদস্য বায়োডাটা থেকে ডিলিট হলেও এই কমিটিতে তার নাম, পদবি ও ছবি অক্ষত থাকবে।`,
      tone: 'primary',
      busyLabel: 'পার্মানেন্ট সেভ হচ্ছে...',
      action: async () => {
        setBusy(true);
        const res = await permanentSaveCommittee(selectedCommittee.id);
        setBusy(false);
        if (res.ok) {
          showToast(
            `${toBnDigits(res.lockedCount || selectedCommittee.assignments.length)} জন সদস্য (ছবি: ${toBnDigits(res.withPhotoCount || 0)}) পার্মানেন্টভাবে সংরক্ষিত হয়েছে!`,
          );
        }
      },
    });
  };

  const handleSingleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCommittee || !singleMemberId) {
      showToast('অনুগ্রহ করে একজন সদস্য নির্বাচন করুন', 'error');
      return;
    }
    setBusy(true);
    const ok = await assignCommitteeMember(
      selectedCommittee.id,
      singleMemberId,
      singleRole.trim() || 'সদস্য',
    );
    setBusy(false);
    if (!ok) return;
    if (!isDivisionalModerator) {
      showToast('সদস্য কমিটিতে যুক্ত হয়েছে');
    }
    setSingleMemberId('');
    setSingleRole('');
    setSingleSearch('');
  };

  const requestSaveInlineRole = (memberId: string, memberName: string) => {
    if (!selectedCommittee) return;
    setPendingConfirm({
      title: 'কমিটির পদবি সংশোধন নিশ্চিত করুন',
      message: `আপনি কি '${memberName}'-এর পদবি "${editingRole.trim() || 'সদস্য'}" হিসেবে সেভ করতে চান?`,
      tone: 'primary',
      busyLabel: 'সেভ হচ্ছে...',
      action: () => handleSaveInlineRole(memberId),
    });
  };

  const handleSaveInlineRole = async (memberId: string) => {
    if (!selectedCommittee) return;
    setBusy(true);
    const ok = await assignCommitteeMember(
      selectedCommittee.id,
      memberId,
      editingRole.trim() || 'সদস্য',
    );
    setBusy(false);
    if (!ok) return;
    setEditingMemberId(null);
    setEditingRole('');
    if (!isDivisionalModerator) {
      showToast('পদবি আপডেট করা হয়েছে');
    }
  };

  const handleSaveExternalEdit = async (memberId: string) => {
    if (!selectedCommittee) return;
    if (!editingName.trim()) {
      showToast('অনুগ্রহ করে নাম লিখুন', 'error');
      return;
    }
    setBusy(true);
    const ok = editingIsExternal
      ? await assignExternalCommitteeMember(selectedCommittee.id, {
          memberId,
          name: editingName.trim(),
          role: editingRole.trim() || 'সদস্য',
          ...(editingRemovePhoto
            ? { removePhoto: true }
            : editingPhotoChanged
              ? { photoUrl: editingPhotoUrl || '' }
              : {}),
        })
      : await assignCommitteeMember(
          selectedCommittee.id,
          memberId,
          editingRole.trim() || 'সদস্য',
          {
            name: editingName.trim(),
            ...(editingRemovePhoto
              ? { removePhoto: true }
              : editingPhotoChanged
                ? { photoUrl: editingPhotoUrl || '' }
                : {}),
          },
        );
    setBusy(false);
    if (!ok) return;
    setEditingMemberId(null);
    setEditingIsExternal(false);
    setEditingName('');
    setEditingRole('');
    setEditingPhotoUrl(undefined);
    setEditingPhotoChanged(false);
    setEditingRemovePhoto(false);
    if (!isDivisionalModerator) {
      showToast('সদস্যের নাম, পদবি ও ছবি আপডেট করা হয়েছে');
    }
  };

  const handleBulkRemoveSubmit = async () => {
    if (!selectedCommittee || removeSelectedIds.length === 0) return;
    const count = removeSelectedIds.length;
    setBusy(true);
    const ok = await bulkRemoveCommitteeMembers(selectedCommittee.id, removeSelectedIds);
    setBusy(false);
    if (ok) {
      if (!isDivisionalModerator) {
        showToast(`${toBnDigits(count)} জন সদস্য কমিটি থেকে সরানো হয়েছে`, 'info');
      }
      resetDetailPanels();
    }
  };

  const toggleRemoveSelect = (memberId: string) => {
    setRemoveSelectedIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId],
    );
  };

  const formatReqTime = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('bn-BD', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const renderRequestPayloadPreview = (payload: Record<string, any>) => {
    if (!payload) return null;
    const items = Array.isArray(payload.items) ? payload.items : [];
    const memberIds = Array.isArray(payload.memberIds) ? payload.memberIds : [];
    const singlePhoto =
      typeof payload.photoUrl === 'string' && payload.photoUrl.trim() ? payload.photoUrl : '';
    const singleName =
      typeof payload.name === 'string' && payload.name.trim()
        ? payload.name.trim()
        : typeof payload.memberId === 'string'
          ? membersById.get(payload.memberId)?.name || ''
          : '';
    const singleRole = typeof payload.role === 'string' ? payload.role.trim() : '';

    if (items.length > 0) {
      const names = items.slice(0, 6).map((it: any) => {
        const mem = it?.memberId ? membersById.get(it.memberId) : undefined;
        const label = String(it?.name || mem?.name || it?.memberId || 'সদস্য');
        const r = it?.role ? ` (${it.role})` : '';
        return `${label}${r}`;
      });
      return (
        <p className="text-[11px] text-slate-600 leading-relaxed">
          {names.join(' · ')}
          {items.length > 6 ? ` · আরও ${toBnDigits(items.length - 6)} জন` : ''}
        </p>
      );
    }

    if (memberIds.length > 0) {
      const names = memberIds.slice(0, 6).map((id: string) => membersById.get(id)?.name || id);
      return (
        <p className="text-[11px] text-slate-600 leading-relaxed">
          {names.join(' · ')}
          {memberIds.length > 6 ? ` · আরও ${toBnDigits(memberIds.length - 6)} জন` : ''}
        </p>
      );
    }

    if (singleName || singlePhoto) {
      return (
        <div className="flex items-center gap-2">
          {singlePhoto ? (
            <img
              src={singlePhoto}
              alt={singleName || 'প্রস্তাবিত ছবি'}
              className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
            />
          ) : null}
          {singleName ? (
            <p className="text-[11px] text-slate-700">
              {singleName}
              {singleRole ? ` (${singleRole})` : ''}
            </p>
          ) : null}
        </div>
      );
    }

    return null;
  };

  const handleApproveRequest = async (id: string) => {
    setReqActionBusyId(id);
    const note = (reqReviewNotes[id] || '').trim();
    const res = await approveCommitteeChangeRequest(id, note);
    setReqActionBusyId(null);
    if (!res.ok) {
      showToast(res.error || 'অনুমোদন করা যায়নি', 'error');
      return;
    }
    setReqReviewNotes((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    showToast('অনুমোদন করা হয়েছে — পরিবর্তন কমিটিতে কার্যকর হয়েছে');
  };

  const handleRejectRequest = async (id: string) => {
    setReqActionBusyId(id);
    const note = (reqReviewNotes[id] || '').trim();
    const res = await rejectCommitteeChangeRequest(id, note);
    setReqActionBusyId(null);
    if (!res.ok) {
      showToast(res.error || 'বাতিল করা যায়নি', 'error');
      return;
    }
    setReqReviewNotes((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    showToast('অনুরোধটি বাতিল করা হয়েছে', 'info');
  };

  const renderApprovalQueuePanel = (filterCommitteeId?: string) => {
    const pendingList = filterCommitteeId
      ? pendingCommitteeRequests.filter((r) => r.committeeId === filterCommitteeId)
      : pendingCommitteeRequests;
    const historyList = filterCommitteeId
      ? historyCommitteeRequests.filter((r) => r.committeeId === filterCommitteeId)
      : historyCommitteeRequests;

    if (!isDivisionalModerator && pendingList.length === 0 && historyList.length === 0) {
      return null;
    }
    if (isDivisionalModerator && filterCommitteeId && pendingList.length === 0 && historyList.length === 0) {
      return null;
    }

    return (
      <div
        className={`rounded-xl border p-4 sm:p-5 space-y-3.5 ${
          pendingList.length > 0
            ? 'border-amber-300 bg-amber-50/60'
            : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Clock
              className={`w-4 h-4 shrink-0 ${
                pendingList.length > 0 ? 'text-amber-700' : 'text-slate-500'
              }`}
            />
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              {isSuperAdmin ? 'কমিটি পরিবর্তনের অনুমোদন তালিকা' : 'আপনার পাঠানো পরিবর্তনের অনুরোধ'}
            </h3>
            {pendingList.length > 0 ? (
              <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-amber-600 text-white tabular-nums">
                {toBnDigits(pendingList.length)} টি অপেক্ষমাণ
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            {historyList.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowReqHistory((v) => !v)}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {showReqHistory
                  ? 'ইতিহাস লুকান'
                  : `পূর্বের ইতিহাস (${toBnDigits(historyList.length)})`}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void refreshCommitteeChangeRequests()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>রিফ্রেশ</span>
            </button>
          </div>
        </div>

        {pendingList.length === 0 ? (
          <p className="text-xs text-slate-600">
            {isDivisionalModerator
              ? 'বর্তমানে অনুমোদনের অপেক্ষায় কোনো অনুরোধ নেই। আপনি সদস্য যোগ, পদবি পরিবর্তন বা বাদ দিলে তা এখানে দেখা যাবে এবং এডমিন অনুমোদন দিলে কার্যকর হবে।'
              : 'বর্তমানে কোনো বিভাগীয় মডারেটরের অনুরোধ অপেক্ষমাণ নেই।'}
          </p>
        ) : (
          <div className="space-y-2.5">
            {pendingList.map((req) => {
              const actionBusy = reqActionBusyId === req.id;
              return (
                <div
                  key={req.id}
                  className="rounded-lg border border-amber-200 bg-white p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs sm:text-sm font-bold text-slate-900">
                          {req.summary}
                        </span>
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-blue-50 text-blue-800 border border-blue-200">
                          {req.division} বিভাগ
                        </span>
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-50 text-amber-800 border border-amber-200">
                          অপেক্ষমাণ
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        কমিটি: <strong className="text-slate-700">{req.committeeName}</strong>
                        {' · '}অনুরোধকারী: <strong className="text-slate-700">{req.requestedBy}</strong>
                        {req.createdAt ? ` · ${formatReqTime(req.createdAt)}` : ''}
                      </p>
                    </div>
                  </div>

                  {renderRequestPayloadPreview(req.payload)}

                  {isSuperAdmin ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={reqReviewNotes[req.id] || ''}
                        onChange={(e) =>
                          setReqReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="মন্তব্য (ঐচ্ছিক)"
                        className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-blue-600"
                      />
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleApproveRequest(req.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{actionBusy ? 'প্রসেস হচ্ছে...' : 'অনুমোদন দিন'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleRejectRequest(req.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>বাতিল করুন</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        {showReqHistory && historyList.length > 0 ? (
          <div className="pt-2 border-t border-slate-200 space-y-2">
            <p className="text-[11px] font-bold text-slate-500">পূর্বের সিদ্ধান্তসমূহ</p>
            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
              {historyList.slice(0, 20).map((req) => (
                <div
                  key={req.id}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 truncate">{req.summary}</p>
                    <p className="text-[11px] text-slate-500">
                      {req.committeeName} · {req.requestedBy}
                      {req.reviewedBy ? ` · সিদ্ধান্ত: ${req.reviewedBy}` : ''}
                      {req.reviewNote ? ` · মন্তব্য: ${req.reviewNote}` : ''}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-bold rounded shrink-0 ${
                      req.status === 'approved'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-red-50 text-red-700 border border-red-200'
                    }`}
                  >
                    {req.status === 'approved' ? 'অনুমোদিত' : 'বাতিল'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  // --- DETAIL VIEW (when a committee row is clicked) ---
  if (selectedCommittee) {
    return (
      <div className="rounded-xl border border-blue-400 bg-white p-5 sm:p-6 space-y-5 shadow-xs">
        {/* Committee header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
              {selectedCommittee.name}
            </h2>
            <p className="text-xs text-slate-500 tabular-nums">
              মোট সদস্য: {toBnDigits(selectedCommittee.assignments.length)} জন
              {selectedCommittee.term ? ` · মেয়াদ: ${selectedCommittee.term}` : ''}
              {selectedCommittee.description ? ` · ${selectedCommittee.description}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={closeCommittee}
            className="px-4 py-2 min-h-[38px] text-xs font-semibold text-white bg-orange-600 rounded-lg hover:bg-orange-700 transition-colors cursor-pointer shrink-0"
          >
            কমিটি বন্ধ করুন
          </button>
        </div>

        {isDivisionalModerator ? (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900">
            এই কমিটিতে আপনি কাউকে যোগ, পদবি পরিবর্তন, ক্রম পরিবর্তন বা বাদ দিলে তা সরাসরি পরিবর্তন হবে না — এডমিন অনুমোদনের পর কার্যকর হবে।
          </div>
        ) : null}

        {renderApprovalQueuePanel(selectedCommittee.id)}

        {/* Central Committee Missing Members Excel Download */}
        {isCentralCommittee ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs sm:text-sm font-bold text-emerald-950 flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>কেন্দ্রীয় কমিটির বাকি সদস্যদের এক্সেল ফাইল</span>
              </p>
              <p className="text-[11px] sm:text-xs text-emerald-800">
                রিস্টোরের পর বাকি ১১ জনের নাম, পদবী ও ৬ জনের ছবির তালিকা এখান থেকেই ডাউনলোড করুন।
              </p>
            </div>
            <a
              href="/downloads/central_committee_missing_members.xlsx"
              download="central_committee_missing_members.xlsx"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>এক্সেল ফাইল ডাউনলোড (.xlsx)</span>
            </a>
          </div>
        ) : null}

        {/* Hidden ZIP import input */}
        <input
          ref={zipImportInputRef}
          type="file"
          accept=".zip"
          onChange={handleImportCommitteeZipChange}
          className="hidden"
        />

        {/* Organized Action Toolbar (Grouped cleanly into 2 sections) */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3.5">
          {/* Group 1: Member Management */}
          <div className="lg:col-span-5 space-y-2">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
              সদস্য পরিচালনা
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (activePanel === 'single-add') {
                    resetDetailPanels();
                  } else {
                    resetDetailPanels();
                    setActivePanel('single-add');
                    if (detectedCommitteeDivision) {
                      setSingleDivision(detectedCommitteeDivision);
                    }
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white rounded-lg transition-colors cursor-pointer ${
                  activePanel === 'single-add'
                    ? 'bg-blue-800 ring-2 ring-blue-300'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>সদস্য যোগ করুন</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (activePanel === 'bulk-add') {
                    resetDetailPanels();
                  } else {
                    resetDetailPanels();
                    setActivePanel('bulk-add');
                    setBulkStep(1);
                    if (detectedCommitteeDivision) {
                      setBulkDivision(detectedCommitteeDivision);
                    }
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white rounded-lg transition-colors cursor-pointer ${
                  activePanel === 'bulk-add'
                    ? 'bg-violet-800 ring-2 ring-violet-300'
                    : 'bg-violet-600 hover:bg-violet-700'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>বাল্ক যোগ করুন</span>
              </button>

              <button
                type="button"
                disabled={selectedCommittee.assignments.length === 0}
                onClick={() => {
                  if (activePanel === 'bulk-remove') {
                    resetDetailPanels();
                  } else {
                    resetDetailPanels();
                    setActivePanel('bulk-remove');
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  activePanel === 'bulk-remove'
                    ? 'bg-red-800 ring-2 ring-red-300'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>বাল্ক সরান</span>
              </button>
            </div>
          </div>

          {/* Group 2: Files, Photos, Cards & Save */}
          <div className="lg:col-span-7 space-y-2 lg:border-l lg:border-slate-200 lg:pl-4">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
              তালিকা, ফাইল, ফটোকার্ড ও সংরক্ষণ
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={selectedCommittee.assignments.length === 0}
                onClick={() => {
                  downloadCommitteeCsv(selectedCommittee, membersById);
                  showToast('কমিটির রিপোর্ট CSV ডাউনলোড হয়েছে');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Download className="w-3.5 h-3.5" />
                <span>রিপোর্ট (CSV)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (activePanel === 'excel-import') {
                    resetDetailPanels();
                  } else {
                    resetDetailPanels();
                    setActivePanel('excel-import');
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white rounded-lg transition-colors cursor-pointer ${
                  activePanel === 'excel-import'
                    ? 'bg-teal-800 ring-2 ring-teal-300'
                    : 'bg-teal-600 hover:bg-teal-700'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>এক্সেল আপলোড</span>
              </button>

              <button
                type="button"
                disabled={selectedCommittee.assignments.length === 0 || zipBusy !== null}
                onClick={() => void handleExportCommitteeZip()}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>
                  {zipBusy === 'export' && zipProgress
                    ? `ডাউনলোড ${toBnDigits(zipProgress.done)}/${toBnDigits(zipProgress.total)}`
                    : 'ছবিসহ ডাউনলোড'}
                </span>
              </button>

              <button
                type="button"
                disabled={zipBusy !== null || busy}
                onClick={() => zipImportInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-cyan-700 hover:bg-cyan-800 rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <FolderUp className="w-3.5 h-3.5" />
                <span>
                  {zipBusy === 'import' && zipProgress
                    ? `আপলোড ${toBnDigits(zipProgress.done)}/${toBnDigits(zipProgress.total)}`
                    : 'ছবিসহ আপলোড'}
                </span>
              </button>

              <button
                type="button"
                disabled={selectedCommittee.assignments.length === 0}
                onClick={() => setBulkPhotocardOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Images className="w-3.5 h-3.5" />
                <span>বাল্ক ফটোকার্ড</span>
              </button>

              {!isDivisionalModerator ? (
                <button
                  type="button"
                  disabled={selectedCommittee.assignments.length === 0 || busy}
                  onClick={requestPermanentSave}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>পার্মানেন্ট সেভ</span>
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {/* Excel Upload & Per-Member Photo Panel */}
        {activePanel === 'excel-import' ? (
          <form
            onSubmit={handleSaveExcelCommitteeRows}
            className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-teal-700" />
                  <span>এক্সেল ফাইল থেকে কমিটি সদস্য যোগ</span>
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  ডেমো ফাইলটি ডাউনলোড করে Google Sheets বা Excel-এ <strong>নাম</strong>, <strong>পদবী</strong> এবং চাইলে <strong>সদস্য নং</strong> (যেমন: CKS-101) বসিয়ে আপলোড করুন (.xlsx, .xls বা .csv)। সদস্য নং দিলে বায়োডাটার সাথে মিলে ছবি অটোমেটিক চলে আসবে, আর নাম থাকবে এক্সেলেরটাই।
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadSampleExcel}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-800 bg-white border border-teal-300 rounded-lg hover:bg-teal-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>ডেমো এক্সেল ডাউনলোড</span>
                </button>
                <button
                  type="button"
                  onClick={resetDetailPanels}
                  className="p-2 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-white cursor-pointer"
                  aria-label="বন্ধ করুন"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={excelFileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleExcelFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => excelFileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] text-xs font-bold text-white bg-teal-600 hover:bg-teal-700 rounded-lg shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-4 h-4" />
                <span>{excelFileName ? 'অন্য এক্সেল ফাইল নিন' : 'এক্সেল ফাইল নির্বাচন করুন'}</span>
              </button>
              {excelFileName ? (
                <span className="text-xs font-semibold text-teal-900 bg-white border border-teal-200 px-3 py-1.5 rounded-lg">
                  {excelFileName} · {toBnDigits(excelRows.length)} জন
                </span>
              ) : null}
            </div>

            {excelRows.length > 0 ? (
              <div className="space-y-3">
                <div className="max-h-[480px] overflow-y-auto space-y-2.5 pr-1">
                  {excelRows.map((row, idx) => {
                    const linkedMem = row.linkedMemberId
                      ? membersById.get(row.linkedMemberId)
                      : undefined;
                    const matches = findBiodataMatchesForRow(
                      row.name,
                      row.memberNo || '',
                      sortedMembers,
                    );
                    const selectCandidates = linkedMem
                      ? [linkedMem, ...matches.filter((m) => m.id !== linkedMem.id)]
                      : matches;
                    const linkedOthers = linkedMem
                      ? otherCommitteesByMemberId.get(linkedMem.id) || []
                      : [];
                    return (
                      <div
                        key={row.rowId}
                        className={`rounded-lg border bg-white p-3 space-y-2.5 ${
                          linkedMem ? 'border-emerald-300 bg-emerald-50/20' : 'border-slate-200'
                        }`}
                      >
                        <div className="flex flex-wrap sm:flex-nowrap items-start gap-3">
                          <span className="w-6 pt-2 text-xs font-bold text-slate-500 tabular-nums shrink-0 text-center">
                            {toBnDigits(idx + 1)}
                          </span>

                          <div className="w-12 h-12 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden shrink-0 flex items-center justify-center">
                            {row.photoUrl ? (
                              <MemberAvatar
                                memberId={linkedMem && !row.photoIsCustom ? linkedMem.id : undefined}
                                src={row.photoUrl}
                                photoVisible
                                alt={row.name}
                                className="w-full h-full rounded-lg"
                              />
                            ) : (
                              <Camera className="w-4 h-4 text-slate-400" />
                            )}
                          </div>

                          <div className="flex-1 min-w-[200px] space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={row.name}
                                onChange={(e) =>
                                  setExcelRows((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, name: e.target.value } : r,
                                    ),
                                  )
                                }
                                placeholder="নাম"
                                className="px-2.5 py-1.5 min-h-[36px] text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-500"
                              />
                              <input
                                type="text"
                                value={row.role}
                                onChange={(e) =>
                                  setExcelRows((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, role: e.target.value } : r,
                                    ),
                                  )
                                }
                                placeholder="পদবী"
                                className="px-2.5 py-1.5 min-h-[36px] text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-teal-500"
                              />
                            </div>

                            {/* Biodata Member Match Dropdown */}
                            <div className="space-y-1">
                              <select
                                value={row.linkedMemberId || ''}
                                onChange={(e) =>
                                  handleSelectBiodataForRow('excel', row.rowId, e.target.value)
                                }
                                aria-label="বায়োডাটা থেকে সদস্য সিলেক্ট করুন"
                                className={`w-full px-2.5 py-1.5 min-h-[34px] text-xs rounded-md border focus:outline-none ${
                                  linkedMem
                                    ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950 font-medium'
                                    : 'bg-slate-50 border-slate-300 text-slate-700'
                                }`}
                              >
                                <option value="">
                                  {selectCandidates.length > 0
                                    ? `বায়োডাটা থেকে সিলেক্ট করুন (${toBnDigits(selectCandidates.length)} জন মিলেছে)`
                                    : 'তালিকার বাইরে (এই নামে বায়োডাটা পাওয়া যায়নি)'}
                                </option>
                                {selectCandidates.map((m) => {
                                  const others = otherCommitteesByMemberId.get(m.id) || [];
                                  const otherTag =
                                    others.length > 0
                                      ? ` [অন্য কমিটি: ${others[0].committeeName}]`
                                      : '';
                                  return (
                                    <option key={m.id} value={m.id}>
                                      {m.name} · {m.memberNo}
                                      {m.area ? ` · ${m.area}` : ''}
                                      {otherTag}
                                    </option>
                                  );
                                })}
                              </select>
                              {linkedMem ? (
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                                  <span className="font-semibold text-emerald-800 inline-flex items-center gap-1 tabular-nums">
                                    <UserCheck className="w-3 h-3 shrink-0" />
                                    <span>
                                      ম্যাচ: {linkedMem.memberNo} (কমিটিতে নাম থাকবে &ldquo;{row.name}&rdquo;)
                                    </span>
                                  </span>
                                  {linkedOthers.length > 0 ? (
                                    <span className="text-amber-800 inline-flex items-center gap-1">
                                      <Layers className="w-3 h-3 shrink-0" />
                                      <span>অন্য কমিটিতে: {formatOtherCommitteeSummary(linkedOthers)}</span>
                                    </span>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                            <label className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md cursor-pointer">
                              <Camera className="w-3.5 h-3.5" />
                              <span>
                                {row.readingPhoto
                                  ? 'পড়া হচ্ছে...'
                                  : row.photoUrl
                                    ? 'ছবি বদলান'
                                    : 'ছবি আপলোড'}
                              </span>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = '';
                                  void handleExcelRowPhotoPick(row.rowId, file);
                                }}
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                setExcelRows((prev) => prev.filter((r) => r.rowId !== row.rowId))
                              }
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                              aria-label="সরিয়ে ফেলুন"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {excelProgress ? (
                  <div className="rounded-lg bg-white border border-teal-200 p-3 space-y-1.5">
                    <p className="text-xs font-semibold text-teal-900 tabular-nums">
                      কমিটিতে সেভ হচ্ছে... {toBnDigits(excelProgress.done)} /{' '}
                      {toBnDigits(excelProgress.total)}
                    </p>
                    <div className="h-2 rounded-full bg-teal-100 overflow-hidden">
                      <div
                        className="h-full bg-teal-600 transition-all"
                        style={{
                          width: `${Math.round((excelProgress.done / Math.max(1, excelProgress.total)) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={resetDetailPanels}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-5 py-2 min-h-[38px] text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    <span>সেভ করুন ({toBnDigits(excelRows.length)} জন)</span>
                  </button>
                </div>
              </div>
            ) : null}
          </form>
        ) : null}

        {/* Search committee members */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
            placeholder="সদস্য খুঁজুন..."
            className="w-full pl-10 pr-9 py-2.5 min-h-[42px] text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500"
          />
          {memberSearch ? (
            <button
              type="button"
              onClick={() => setMemberSearch('')}
              aria-label="খোঁজা মুছুন"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : null}
        </div>

        {/* Single Member Add Panel (2 Options: From Member List vs Manual/External) */}
        {activePanel === 'single-add' ? (
          <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">নতুন সদস্য যোগ করুন</h3>
              <button
                type="button"
                onClick={resetDetailPanels}
                aria-label="বন্ধ করুন"
                className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 2-Option Segmented Selector */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-white border border-blue-200/80 rounded-lg">
              <button
                type="button"
                onClick={() => setSingleAddMode('list')}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  singleAddMode === 'list'
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span>সদস্য তালিকা থেকে</span>
              </button>
              <button
                type="button"
                onClick={() => setSingleAddMode('manual')}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  singleAddMode === 'manual'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5 shrink-0" />
                <span>ম্যানুয়াল (তালিকার বাইরে)</span>
              </button>
            </div>

            {singleAddMode === 'list' ? (
              <form onSubmit={handleSingleAddSubmit} className="space-y-4">
                <div className="rounded-lg border border-blue-100 bg-white/80 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <Filter className="w-3.5 h-3.5 text-blue-600" />
                      <span>বিভাগ ও জেলা অনুযায়ী ফিল্টার</span>
                    </span>
                    {singleDivision || singleDistrict ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSingleDivision('');
                          setSingleDistrict('');
                          setSingleMemberId('');
                        }}
                        className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                      >
                        ফিল্টার মুছুন
                      </button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={singleDivision}
                      onChange={(e) => {
                        const nextDiv = e.target.value;
                        setSingleDivision(nextDiv);
                        setSingleDistrict('');
                        setSingleMemberId('');
                      }}
                      aria-label="বিভাগ নির্বাচন করুন"
                      className="px-3 py-2 min-h-[38px] text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
                    >
                      <option value="">সব বিভাগ ({toBnDigits(sortedMembers.length)} জন)</option>
                      {divisionStats.map((d) => (
                        <option key={d.name} value={d.name}>
                          {d.name} বিভাগ ({toBnDigits(d.count)} জন)
                        </option>
                      ))}
                    </select>
                    <select
                      disabled={!singleDivision}
                      value={singleDistrict}
                      onChange={(e) => {
                        setSingleDistrict(e.target.value);
                        setSingleMemberId('');
                      }}
                      aria-label="জেলা নির্বাচন করুন"
                      className="px-3 py-2 min-h-[38px] text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      <option value="">
                        {singleDivision ? `সব জেলা (${singleDivision})` : 'আগে বিভাগ নির্বাচন করুন'}
                      </option>
                      {singleDistrictStats.map((dist) => (
                        <option key={dist.name} value={dist.name}>
                          {dist.name} ({toBnDigits(dist.count)} জন)
                        </option>
                      ))}
                    </select>
                  </div>
                  {singleDivision ? (
                    <p className="text-xs text-blue-700 inline-flex items-center gap-1 tabular-nums">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span>
                        {singleDivision}
                        {singleDistrict ? ` · ${singleDistrict}` : ' বিভাগ'}:{' '}
                        {toBnDigits(singleFilteredMembers.length)} জন সদস্য পাওয়া গেছে
                      </span>
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {(
                      [
                        { id: 'all', label: 'সবাই' },
                        { id: 'none', label: 'কোনো কমিটিতে নেই' },
                        { id: 'in_other', label: 'অন্য কমিটিতে আছে' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSingleMembershipFilter(opt.id);
                          setSingleMemberId('');
                        }}
                        className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                          singleMembershipFilter === opt.id
                            ? opt.id === 'in_other'
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-blue-700 text-white border-blue-700'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={singleSearch}
                    onChange={(e) => setSingleSearch(e.target.value)}
                    placeholder="নাম, সদস্য নং বা এলাকা লিখে খুঁজুন..."
                    className="sm:col-span-2 px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg"
                  />
                  <select
                    required
                    value={singleMemberId}
                    onChange={(e) => setSingleMemberId(e.target.value)}
                    className="px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="">সদস্য নির্বাচন করুন...</option>
                    {singleFilteredMembers.map((m) => {
                      const loc = memberLocationsById.get(m.id);
                      const locLabel = loc?.district || loc?.division || m.area;
                      const others = otherCommitteesByMemberId.get(m.id) || [];
                      const otherTag =
                        others.length === 1
                          ? ` [অন্য কমিটিতে: ${others[0].committeeName}]`
                          : others.length > 1
                            ? ` [${toBnDigits(others.length)}টি অন্য কমিটিতে]`
                            : '';
                      return (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.memberNo})
                          {locLabel ? ` · ${locLabel}` : ''}
                          {assignedIdSet.has(m.id) ? ' — এই কমিটিতে যুক্ত' : ''}
                          {otherTag}
                        </option>
                      );
                    })}
                  </select>
                  <input
                    type="text"
                    value={singleRole}
                    onChange={(e) => setSingleRole(e.target.value)}
                    placeholder="পদবি (যেমন: সভাপতি, উপদেষ্টা, সদস্য)"
                    className="px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>

                {singleMemberId && (otherCommitteesByMemberId.get(singleMemberId)?.length || 0) > 0 ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-900">
                    <Layers className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-semibold">এই সদস্য ইতিমধ্যে অন্য কমিটিতে আছেন:</p>
                      <p className="text-amber-800 leading-relaxed">
                        {formatOtherCommitteeSummary(otherCommitteesByMemberId.get(singleMemberId) || [])}
                      </p>
                    </div>
                  </div>
                ) : null}
                <div className="flex items-center gap-2.5">
                  <button
                    type="submit"
                    disabled={busy || !singleMemberId}
                    className="px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    যোগ করুন
                  </button>
                  <button
                    type="button"
                    onClick={resetDetailPanels}
                    className="px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    বাতিল
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleManualAddSubmit} className="space-y-4">
                <p className="text-xs text-slate-600">
                  সদস্য তালিকার বাইরে থেকে কারো নাম, পদবি ও ছবি আপলোড করে সরাসরি এই কমিটিতে যোগ করুন। এটি কমিটির তালিকা ও ফটোকার্ডে দেখা যাবে।
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="পূর্ণ নাম * (যেমন: মোঃ করিম উদ্দিন)"
                    className="px-3 py-2 min-h-[42px] text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="text"
                    value={manualRole}
                    onChange={(e) => setManualRole(e.target.value)}
                    placeholder="পদবি (যেমন: সভাপতি, উপদেষ্টা, সদস্য)"
                    className="px-3 py-2 min-h-[42px] text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-500"
                  />
                </div>

                {/* Live Member Profile Match Suggestions */}
                {manualProfileMatches.length > 0 ? (
                  <div className="rounded-lg border border-blue-300 bg-blue-50/75 p-3 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-blue-950">
                      <UserCheck className="w-4 h-4 text-blue-700 shrink-0" />
                      <span>
                        এই নামে সদস্য প্রোফাইলে {toBnDigits(manualProfileMatches.length)} জন পাওয়া গেছে — চাইলে অনুমোদন দিয়ে সরাসরি যুক্ত করুন:
                      </span>
                    </div>
                    <div className="space-y-2">
                      {manualProfileMatches.map((m) => {
                        const alreadyIn = assignedIdSet.has(m.id);
                        const others = otherCommitteesByMemberId.get(m.id) || [];
                        return (
                          <div
                            key={m.id}
                            className="rounded-lg border border-blue-200 bg-white px-3 py-2.5 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <MemberAvatar
                                memberId={m.id}
                                src={m.photoUrl}
                                photoVisible={Boolean(m.photoUrl)}
                                alt={m.name}
                                className="w-10 h-10 rounded-full border border-slate-200 bg-white shrink-0"
                              />
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                    {m.name}
                                  </p>
                                  <span className="text-[11px] font-medium text-blue-700 tabular-nums">
                                    {m.memberNo}
                                  </span>
                                </div>
                                {m.area ? (
                                  <p className="text-[11px] text-slate-500 truncate">{m.area}</p>
                                ) : null}
                                {others.length > 0 ? (
                                  <p className="text-[11px] font-medium text-amber-800 inline-flex items-center gap-1 max-w-full">
                                    <Layers className="w-3 h-3 text-amber-600 shrink-0" />
                                    <span className="truncate">
                                      অন্য কমিটিতে: {formatOtherCommitteeSummary(others)}
                                    </span>
                                  </p>
                                ) : (
                                  <p className="text-[11px] text-emerald-700">
                                    অন্য কোনো কমিটিতে নেই
                                  </p>
                                )}
                              </div>
                            </div>
                            {alreadyIn ? (
                              <span className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 bg-slate-100 rounded-md shrink-0">
                                এই কমিটিতে যুক্ত
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleApproveProfileMatch(m)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer disabled:opacity-50 shrink-0"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>অনুমোদন দিয়ে যুক্ত করুন</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <div className="rounded-lg border border-slate-200 bg-white p-3.5 flex flex-wrap items-center gap-4">
                  {manualPhotoUrl ? (
                    <img
                      src={manualPhotoUrl}
                      alt={manualName || 'প্রিভিউ'}
                      className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-xl bg-slate-100 border border-dashed border-slate-300 text-slate-500 flex items-center justify-center shrink-0">
                      <Camera className="w-6 h-6" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-800">ছবি আপলোড করুন (ঐচ্ছিক)</p>
                    <p className="text-[11px] text-slate-500">
                      মূল সাইজ ও রেজুলেশনে সংরক্ষণ হবে যাতে ফটোকার্ড ঘোলা না হয়।
                    </p>
                    <input
                      ref={manualPhotoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleManualPhotoChange}
                      className="hidden"
                    />
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={manualReadingPhoto || busy}
                        onClick={() => manualPhotoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>
                          {manualReadingPhoto
                            ? 'পড়া হচ্ছে...'
                            : manualPhotoUrl
                              ? 'ছবি পরিবর্তন করুন'
                              : 'ছবি নির্বাচন করুন'}
                        </span>
                      </button>
                      {manualPhotoUrl ? (
                        <button
                          type="button"
                          onClick={() => setManualPhotoUrl('')}
                          className="px-2.5 py-1.5 min-h-[34px] text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
                        >
                          ছবি মুছুন
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="submit"
                    disabled={busy || manualReadingPhoto || !manualName.trim()}
                    className="px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {busy ? 'যোগ হচ্ছে...' : 'যোগ করুন'}
                  </button>
                  <button
                    type="button"
                    onClick={resetDetailPanels}
                    className="px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    বাতিল
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : null}

        {/* Bulk Add Panel (2 Options: From Member List vs Manual/External Multi-Row) */}
        {activePanel === 'bulk-add' ? (
          <div className="rounded-xl border border-violet-200 bg-violet-50/45 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                {bulkAddMode === 'manual'
                  ? 'বাল্ক ম্যানুয়াল সদস্য যোগ করুন'
                  : bulkStep === 1
                    ? `সদস্য নির্বাচন করুন (${toBnDigits(bulkSelectedIds.length)} নির্বাচিত)`
                    : 'পদবি নির্ধারণ করুন'}
              </h3>
              <button
                type="button"
                onClick={resetDetailPanels}
                aria-label="বন্ধ করুন"
                className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 2-Option Segmented Selector */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-white border border-violet-200/80 rounded-lg">
              <button
                type="button"
                onClick={() => setBulkAddMode('list')}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  bulkAddMode === 'list'
                    ? 'bg-violet-700 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span>সদস্য তালিকা থেকে</span>
              </button>
              <button
                type="button"
                onClick={() => setBulkAddMode('manual')}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  bulkAddMode === 'manual'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5 shrink-0" />
                <span>ম্যানুয়াল (তালিকার বাইরে)</span>
              </button>
            </div>

            {bulkAddMode === 'manual' ? (
              <form onSubmit={handleBulkManualSubmit} className="space-y-4">
                <p className="text-xs text-slate-600">
                  একসাথে একাধিক তালিকার বাইরের ব্যক্তির নাম, পদবি ও ছবি আপলোড করে এই কমিটিতে যোগ করুন। সবার জন্য একটি সাধারণ পদবি দিলে আলাদা করে না লিখলেও সেটি বসে যাবে।
                </p>

                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    সবার জন্য একই পদবি (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={bulkManualDefaultRole}
                    onChange={(e) => setBulkManualDefaultRole(e.target.value)}
                    placeholder="যেমন: সদস্য, উপদেষ্টা, কার্যনির্বাহী সদস্য (খালি রাখলে 'সদস্য' বসবে)"
                    className="w-full px-3 py-2 min-h-[38px] text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-3">
                  {bulkManualRows.map((row, idx) => {
                    const linkedMem = row.linkedMemberId
                      ? membersById.get(row.linkedMemberId)
                      : undefined;
                    const matches = findBiodataMatchesForRow(
                      row.name,
                      row.memberNo || '',
                      sortedMembers,
                    );
                    const selectCandidates = linkedMem
                      ? [linkedMem, ...matches.filter((m) => m.id !== linkedMem.id)]
                      : matches;
                    const linkedOthers = linkedMem
                      ? otherCommitteesByMemberId.get(linkedMem.id) || []
                      : [];
                    return (
                      <div
                        key={row.rowId}
                        className={`rounded-lg border bg-white p-3.5 space-y-3 ${
                          linkedMem ? 'border-emerald-300 bg-emerald-50/20' : 'border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-700 tabular-nums">
                            সদস্য {toBnDigits(idx + 1)}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => removeBulkManualRow(row.rowId)}
                            aria-label={`সারি ${toBnDigits(idx + 1)} মুছুন`}
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                          <div className="flex items-center gap-2.5 shrink-0">
                            {row.photoUrl ? (
                              <MemberAvatar
                                memberId={linkedMem && !row.photoIsCustom ? linkedMem.id : undefined}
                                src={row.photoUrl}
                                photoVisible
                                alt={row.name || `প্রিভিউ ${idx + 1}`}
                                className="w-12 h-12 rounded-lg border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-lg bg-slate-100 border border-dashed border-slate-300 text-slate-400 flex items-center justify-center shrink-0">
                                <Camera className="w-5 h-5" />
                              </div>
                            )}
                            <input
                              ref={(el) => {
                                bulkManualFileRefs.current[row.rowId] = el;
                              }}
                              type="file"
                              accept="image/*"
                              onChange={(e) => void handleBulkManualPhotoChange(row.rowId, e)}
                              className="hidden"
                            />
                            <div className="flex flex-col gap-1 sm:hidden">
                              <button
                                type="button"
                                disabled={row.readingPhoto || busy}
                                onClick={() => bulkManualFileRefs.current[row.rowId]?.click()}
                                className="px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md cursor-pointer disabled:opacity-50"
                              >
                                {row.readingPhoto
                                  ? 'পড়া হচ্ছে...'
                                  : row.photoUrl
                                    ? 'ছবি বদলান'
                                    : 'ছবি দিন'}
                              </button>
                              {row.photoUrl ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateBulkManualRow(row.rowId, {
                                      photoUrl: '',
                                      photoIsCustom: true,
                                    })
                                  }
                                  className="px-2 py-0.5 text-[11px] font-medium text-red-600 text-left cursor-pointer"
                                >
                                  মুছুন
                                </button>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex-1 space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <input
                                type="text"
                                value={row.name}
                                onChange={(e) =>
                                  updateBulkManualRow(row.rowId, { name: e.target.value })
                                }
                                placeholder="পূর্ণ নাম *"
                                className="px-3 py-2 min-h-[38px] text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-500"
                              />
                              <input
                                type="text"
                                value={row.role}
                                onChange={(e) =>
                                  updateBulkManualRow(row.rowId, { role: e.target.value })
                                }
                                placeholder={bulkManualDefaultRole.trim() || 'পদবি (যেমন: সদস্য)'}
                                className="px-3 py-2 min-h-[38px] text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-500"
                              />
                            </div>

                            {/* Biodata Member Match Dropdown */}
                            <div className="space-y-1">
                              <select
                                value={row.linkedMemberId || ''}
                                onChange={(e) =>
                                  handleSelectBiodataForRow('manual', row.rowId, e.target.value)
                                }
                                aria-label="বায়োডাটা থেকে সদস্য সিলেক্ট করুন"
                                className={`w-full px-2.5 py-1.5 min-h-[36px] text-xs rounded-lg border focus:outline-none ${
                                  linkedMem
                                    ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950 font-medium'
                                    : 'bg-slate-50 border-slate-300 text-slate-700'
                                }`}
                              >
                                <option value="">
                                  {selectCandidates.length > 0
                                    ? `বায়োডাটা থেকে সিলেক্ট করুন (${toBnDigits(selectCandidates.length)} জন মিলেছে)`
                                    : row.name.trim().length >= 2
                                      ? 'তালিকার বাইরে (এই নামে বায়োডাটা পাওয়া যায়নি)'
                                      : 'বায়োডাটা মিলাতে আগে নাম লিখুন...'}
                                </option>
                                {selectCandidates.map((m) => {
                                  const others = otherCommitteesByMemberId.get(m.id) || [];
                                  const otherTag =
                                    others.length > 0
                                      ? ` [অন্য কমিটি: ${others[0].committeeName}]`
                                      : '';
                                  return (
                                    <option key={m.id} value={m.id}>
                                      {m.name} · {m.memberNo}
                                      {m.area ? ` · ${m.area}` : ''}
                                      {otherTag}
                                    </option>
                                  );
                                })}
                              </select>
                              {linkedMem ? (
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                                  <span className="font-semibold text-emerald-800 inline-flex items-center gap-1 tabular-nums">
                                    <UserCheck className="w-3 h-3 shrink-0" />
                                    <span>
                                      ম্যাচ: {linkedMem.memberNo} (কমিটিতে নাম থাকবে &ldquo;{row.name}&rdquo;)
                                    </span>
                                  </span>
                                  {linkedOthers.length > 0 ? (
                                    <span className="text-amber-800 inline-flex items-center gap-1">
                                      <Layers className="w-3 h-3 shrink-0" />
                                      <span>অন্য কমিটিতে: {formatOtherCommitteeSummary(linkedOthers)}</span>
                                    </span>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          </div>

                          <div className="hidden sm:flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={row.readingPhoto || busy}
                              onClick={() => bulkManualFileRefs.current[row.rowId]?.click()}
                              className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[38px] text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                            >
                              <Camera className="w-3.5 h-3.5" />
                              <span>
                                {row.readingPhoto
                                  ? 'পড়া হচ্ছে...'
                                  : row.photoUrl
                                    ? 'বদলান'
                                    : 'ছবি দিন'}
                              </span>
                            </button>
                            {row.photoUrl ? (
                              <button
                                type="button"
                                onClick={() =>
                                  updateBulkManualRow(row.rowId, {
                                    photoUrl: '',
                                    photoIsCustom: true,
                                  })
                                }
                                aria-label="ছবি মুছুন"
                                className="p-2 min-h-[38px] text-red-600 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={addBulkManualRow}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[40px] text-xs font-semibold text-emerald-700 bg-white border border-dashed border-emerald-400 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  <span>আরও একজন যোগ করুন</span>
                </button>

                {(() => {
                  const readyCount = bulkManualRows.filter((r) => r.name.trim().length > 0).length;
                  const anyReading = bulkManualRows.some((r) => r.readingPhoto);
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="submit"
                        disabled={busy || anyReading || readyCount === 0}
                        className="w-full py-2.5 min-h-[40px] text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed tabular-nums"
                      >
                        {bulkManualProgress
                          ? `${toBnDigits(bulkManualProgress.done)}/${toBnDigits(bulkManualProgress.total)} জন যোগ হচ্ছে...`
                          : busy
                            ? 'যোগ হচ্ছে...'
                            : `${toBnDigits(readyCount)} জন যোগ করুন`}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={resetDetailPanels}
                        className="w-full py-2.5 min-h-[40px] text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                      >
                        বাতিল
                      </button>
                    </div>
                  );
                })()}
              </form>
            ) : bulkStep === 1 ? (
              <>

                {/* Division & District filter for divisional committees */}
                <div className="rounded-lg border border-violet-200/80 bg-white/85 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <Filter className="w-3.5 h-3.5 text-violet-600" />
                      <span>বিভাগ ও জেলা অনুযায়ী ফিল্টার</span>
                    </span>
                    {bulkDivision || bulkDistrict ? (
                      <button
                        type="button"
                        onClick={() => {
                          setBulkDivision('');
                          setBulkDistrict('');
                        }}
                        className="text-xs font-medium text-violet-700 hover:underline cursor-pointer"
                      >
                        সব বিভাগ দেখুন
                      </button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={bulkDivision}
                      onChange={(e) => {
                        setBulkDivision(e.target.value);
                        setBulkDistrict('');
                      }}
                      aria-label="বিভাগ নির্বাচন করুন"
                      className="px-3 py-2 min-h-[38px] text-xs sm:text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-violet-500"
                    >
                      <option value="">সব বিভাগ ({toBnDigits(sortedMembers.length)} জন)</option>
                      {divisionStats.map((d) => (
                        <option key={d.name} value={d.name}>
                          {d.name} বিভাগ ({toBnDigits(d.count)} জন)
                        </option>
                      ))}
                    </select>
                    <select
                      value={bulkDistrict}
                      onChange={(e) => setBulkDistrict(e.target.value)}
                      aria-label="জেলা নির্বাচন করুন"
                      className="px-3 py-2 min-h-[38px] text-xs sm:text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-violet-500"
                    >
                      <option value="">
                        {bulkDivision ? `সব জেলা (${bulkDivision})` : 'যেকোনো জেলা নির্বাচন করুন'}
                      </option>
                      {bulkDistrictStats.map((dist) => (
                        <option key={dist.name} value={dist.name}>
                          {dist.name} ({toBnDigits(dist.count)} জন)
                        </option>
                      ))}
                    </select>
                  </div>
                  {bulkDistrict || bulkDivision ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <p className="text-xs text-violet-700 inline-flex items-center gap-1 tabular-nums">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span>
                          {bulkDivision ? `${bulkDivision}` : ''}
                          {bulkDivision && bulkDistrict ? ' · ' : ''}
                          {bulkDistrict ? `${bulkDistrict} জেলা` : ' বিভাগ'}:{' '}
                          {toBnDigits(bulkFilteredMembers.length)} জন সদস্য (ছবিসহ ফ্রি:{' '}
                          {toBnDigits(eligibleTargetMembersInfo.eligibleIds.length)} জন
                          {eligibleTargetMembersInfo.skippedNoPhoto > 0
                            ? `, ছবি নেই: ${toBnDigits(eligibleTargetMembersInfo.skippedNoPhoto)}`
                            : ''}
                          {eligibleTargetMembersInfo.skippedInOther > 0
                            ? `, অন্য কমিটিতে: ${toBnDigits(eligibleTargetMembersInfo.skippedInOther)}`
                            : ''}
                          )
                        </span>
                      </p>
                      {bulkDistrict ? (
                        <button
                          type="button"
                          disabled={eligibleTargetMembersInfo.eligibleIds.length === 0}
                          onClick={selectAllEligibleBulk}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed tabular-nums"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {bulkDistrict} জেলার সবাইকে সিলেক্ট (
                            {toBnDigits(eligibleTargetMembersInfo.eligibleIds.length)})
                          </span>
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {/* Search & Select-All controls for 136+ members */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={bulkSearch}
                      onChange={(e) => setBulkSearch(e.target.value)}
                      placeholder="নাম, সদস্য নং বা এলাকা দিয়ে খুঁজুন..."
                      className="w-full pl-9 pr-3 py-2 min-h-[38px] text-xs sm:text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-violet-500"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={eligibleTargetMembersInfo.eligibleIds.length === 0}
                      onClick={selectAllEligibleBulk}
                      className="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer disabled:opacity-40 tabular-nums"
                      title="যাদের ছবি আছে এবং অন্য কোনো কমিটিতে নেই শুধুমাত্র তাদের সিলেক্ট করবে"
                    >
                      ছবিসহ ফ্রি সিলেক্ট ({toBnDigits(eligibleTargetMembersInfo.eligibleIds.length)})
                    </button>
                    <button
                      type="button"
                      disabled={availableVisibleBulkIds.length === 0}
                      onClick={selectAllVisibleBulk}
                      className="px-3 py-1.5 min-h-[36px] text-xs font-medium text-violet-700 bg-white border border-violet-200 rounded-lg hover:bg-violet-50 cursor-pointer disabled:opacity-40 tabular-nums"
                    >
                      সব নির্বাচন ({toBnDigits(availableVisibleBulkIds.length)})
                    </button>
                    {bulkSelectedIds.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setBulkSelectedIds([])}
                        className="px-3 py-1.5 min-h-[36px] text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        মুছুন
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Filter by existing committee membership (single vs multi-committee selection) */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: `সবাই (${toBnDigits(bulkMembershipCounts.all)})` },
                      {
                        id: 'none',
                        label: `কোনো কমিটিতে নেই (${toBnDigits(bulkMembershipCounts.none)})`,
                      },
                      {
                        id: 'in_other',
                        label: `অন্য কমিটিতে আছে (${toBnDigits(bulkMembershipCounts.inOther)})`,
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setBulkMembershipFilter(opt.id)}
                      className={`px-2.5 py-1.5 min-h-[32px] rounded-md border text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                        bulkMembershipFilter === opt.id
                          ? opt.id === 'in_other'
                            ? 'bg-amber-600 text-white border-amber-600'
                            : opt.id === 'none'
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : 'bg-violet-700 text-white border-violet-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* Scrollable member checklist */}
                <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                  <div className="px-3.5 py-2 border-b border-slate-100 text-xs font-medium text-slate-500 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {bulkDivision
                        ? `${bulkDivision}${bulkDistrict ? ` · ${bulkDistrict}` : ' বিভাগ'} থেকে সদস্য নির্বাচন করুন:`
                        : 'সদস্য নির্বাচন করুন:'}
                    </span>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="inline-flex items-center gap-1 text-amber-700">
                        <span className="w-2 h-2 rounded-full bg-amber-500" />
                        <span>অন্য কমিটিতে আছে</span>
                      </span>
                      <span>{toBnDigits(bulkFilteredMembers.length)} জন</span>
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {bulkFilteredMembers.length === 0 ? (
                      <p className="p-6 text-center text-xs text-slate-500">
                        {bulkDivision
                          ? `${bulkDivision}${bulkDistrict ? ` · ${bulkDistrict}` : ' বিভাগে'} কোনো সদস্য পাওয়া যায়নি`
                          : 'কোনো সদস্য পাওয়া যায়নি'}
                      </p>
                    ) : (
                      bulkFilteredMembers.map((m) => {
                        const alreadyIn = assignedIdSet.has(m.id);
                        const checked = bulkSelectedIds.includes(m.id);
                        const otherCommittees = otherCommitteesByMemberId.get(m.id) || [];
                        const hasOther = otherCommittees.length > 0;
                        return (
                          <label
                            key={m.id}
                            className={`flex items-center gap-3 px-3.5 py-2.5 text-sm transition-colors ${
                              alreadyIn
                                ? 'opacity-55 bg-slate-50/60 cursor-not-allowed'
                                : checked
                                  ? 'bg-violet-50/70 border-l-2 border-l-violet-500 cursor-pointer'
                                  : hasOther
                                    ? 'bg-amber-50/35 border-l-2 border-l-amber-400 hover:bg-amber-50/70 cursor-pointer'
                                    : 'hover:bg-slate-50 cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={alreadyIn}
                              checked={checked}
                              onChange={() => toggleBulkSelect(m.id)}
                              className="w-4 h-4 accent-blue-600 rounded shrink-0"
                            />
                            <MemberAvatar
                              src={m.photoUrl}
                              photoVisible={Boolean(m.photoUrl)}
                              alt={m.name}
                              className="w-9 h-9 rounded-full border border-slate-200 bg-white shrink-0"
                            />
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="font-medium text-slate-900 truncate">{m.name}</p>
                                {!hasMemberPhoto(m) ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                                    ছবি নেই
                                  </span>
                                ) : null}
                                {hasOther ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium bg-amber-100 text-amber-800 border border-amber-200 shrink-0">
                                    <Layers className="w-3 h-3 shrink-0" />
                                    <span>
                                      {otherCommittees.length === 1
                                        ? otherCommittees[0].committeeName
                                        : `${toBnDigits(otherCommittees.length)}টি কমিটি`}
                                    </span>
                                  </span>
                                ) : null}
                              </div>
                              <p className="text-xs text-slate-500 tabular-nums truncate">
                                নং: {m.memberNo}
                                {m.area ? ` · ${m.area}` : ''}
                              </p>
                              {hasOther ? (
                                <p className="text-[11px] text-amber-800 truncate">
                                  অন্য কমিটিতে: {formatOtherCommitteeSummary(otherCommittees)}
                                </p>
                              ) : null}
                            </div>
                            {alreadyIn ? (
                              <span className="text-xs text-slate-400 shrink-0">
                                ইতিমধ্যে যুক্ত
                              </span>
                            ) : null}
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Step 1 footer */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={bulkSelectedIds.length === 0}
                    onClick={() => setBulkStep(2)}
                    className="w-full py-2.5 min-h-[40px] text-xs sm:text-sm font-semibold text-white bg-violet-600 hover:bg-violet-700 rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed tabular-nums"
                  >
                    পরবর্তী ({toBnDigits(bulkSelectedIds.length)} জন)
                  </button>
                  <button
                    type="button"
                    onClick={resetDetailPanels}
                    className="w-full py-2.5 min-h-[40px] text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                  >
                    বাতিল
                  </button>
                </div>
              </>
            ) : (
              <>
                {/* Step 2: Assign Roles */}

                {/* Radio toggle: same role vs individual role vs random unique role */}
                <div className="space-y-2">
                  <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
                    <input
                      type="radio"
                      name="bulkRoleMode"
                      checked={bulkRoleMode === 'same'}
                      onChange={() => setBulkRoleMode('same')}
                      className="w-4 h-4 accent-blue-600"
                    />
                    <span>সবাইকে একই পদে রাখুন</span>
                  </label>
                  <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
                    <input
                      type="radio"
                      name="bulkRoleMode"
                      checked={bulkRoleMode === 'individual'}
                      onChange={() => setBulkRoleMode('individual')}
                      className="w-4 h-4 accent-blue-600"
                    />
                    <span>প্রতিটি সদস্যের জন্য আলাদা পদ</span>
                  </label>
                  <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
                    <input
                      type="radio"
                      name="bulkRoleMode"
                      checked={bulkRoleMode === 'random'}
                      onChange={() => {
                        setBulkRoleMode('random');
                        handleRollRandomRoles(randomAdvisorCount, randomLockedRoles);
                      }}
                      className="w-4 h-4 accent-violet-600"
                    />
                    <span className="font-semibold text-violet-900">
                      র‍্যান্ডম পদ (এক পদ দুইবার হবে না)
                    </span>
                  </label>
                </div>

                {bulkRoleMode === 'same' ? (
                  <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
                    <label className="block text-xs font-medium text-slate-600">
                      সকল নির্বাচিত সদস্যের পদবি ({toBnDigits(bulkSelectedIds.length)} জন)
                    </label>
                    <input
                      type="text"
                      value={bulkSameRole}
                      onChange={(e) => setBulkSameRole(e.target.value)}
                      placeholder="পদবি লিখুন (যেমন: চিরকুমার নেতা, উপদেষ্টা, কার্যনির্বাহী সদস্য)"
                      className="w-full px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
                    />
                    <p className="text-xs text-slate-500">
                      খালি রাখলে ডিফল্ট পদবি হিসেবে &ldquo;সদস্য&rdquo; বসবে।
                    </p>
                  </div>
                ) : bulkRoleMode === 'random' ? (
                  <div className="space-y-3">
                    <div className="rounded-lg border border-violet-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-xs font-bold text-slate-800">
                          উপদেষ্টা সংখ্যা (ঐচ্ছিক)
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[0, 1, 2, 3, 4].map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              onClick={() => {
                                setRandomAdvisorCount(cnt);
                                handleRollRandomRoles(cnt, randomLockedRoles);
                              }}
                              className={`px-2.5 py-1 rounded-md border text-xs font-semibold cursor-pointer tabular-nums ${
                                randomAdvisorCount === cnt
                                  ? 'bg-violet-700 text-white border-violet-700'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {toBnDigits(cnt)} জন
                            </button>
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRollRandomRoles(randomAdvisorCount, randomLockedRoles)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded-lg cursor-pointer shrink-0"
                      >
                        <Shuffle className="w-3.5 h-3.5" />
                        <span>র‍্যান্ডম পদ সাজান</span>
                      </button>
                    </div>
                    <p className="text-xs text-slate-600">
                      {centralCommitteeRoles.length > 0
                        ? `প্রথমে কেন্দ্রীয় কমিটির ${toBnDigits(centralCommitteeRoles.length)}টি পদ থেকে র‍্যান্ডম পদ দেওয়া হবে; সদস্য সংখ্যা বেশি হলে বাকিদের জন্য অতিরিক্ত ${toBnDigits(COMMITTEE_ROLE_POOL_100.length)}টি পদবির তালিকা থেকে পদ আনা হবে — একই পদ কখনোই দুইবার হবে না।`
                        : `মোট ${toBnDigits(COMMITTEE_ROLE_POOL_100.length)}টি ভিন্ন পদের তালিকা থেকে কমিটির বর্তমান পদ বাদ দিয়ে র‍্যান্ডম পদ দেওয়া হবে — একই পদ কখনোই দুইবার হবে না।`}
                    </p>
                    <div className="rounded-lg border border-slate-200 bg-white max-h-72 overflow-y-auto divide-y divide-slate-100">
                      {bulkSelectedIds.map((memberId) => {
                        const m = membersById.get(memberId);
                        if (!m) return null;
                        const isLocked = Boolean((randomLockedRoles[memberId] || '').trim());
                        const assignedRole = randomAssignedRoles[memberId] || '';
                        return (
                          <div
                            key={memberId}
                            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 ${
                              isLocked ? 'bg-amber-50/50' : ''
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <MemberAvatar
                                src={m.photoUrl}
                                photoVisible={Boolean(m.photoUrl)}
                                alt={m.name}
                                className="w-9 h-9 rounded-full border border-slate-200 bg-white shrink-0"
                              />
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="text-sm font-medium text-slate-900 truncate">
                                    {m.name}
                                  </p>
                                  {isLocked ? (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                                      নির্দিষ্ট
                                    </span>
                                  ) : null}
                                </div>
                                <p className="text-xs text-slate-500 tabular-nums">
                                  সদস্য নং: {m.memberNo}
                                </p>
                                {(otherCommitteesByMemberId.get(memberId)?.length || 0) > 0 ? (
                                  <p className="text-[11px] text-amber-800 truncate inline-flex items-center gap-1 max-w-full">
                                    <Layers className="w-3 h-3 shrink-0" />
                                    <span className="truncate">
                                      অন্য কমিটিতে:{' '}
                                      {formatOtherCommitteeSummary(
                                        otherCommitteesByMemberId.get(memberId) || [],
                                      )}
                                    </span>
                                  </p>
                                ) : null}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <input
                                type="text"
                                value={isLocked ? randomLockedRoles[memberId] : assignedRole}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setRandomLockedRoles((prev) => {
                                    const next = { ...prev };
                                    if (val.trim()) next[memberId] = val;
                                    else delete next[memberId];
                                    return next;
                                  });
                                  setRandomAssignedRoles((prev) => ({
                                    ...prev,
                                    [memberId]: val,
                                  }));
                                }}
                                placeholder="পদবি লিখুন (ঐচ্ছিক)"
                                className={`w-full sm:w-52 px-3 py-1.5 min-h-[36px] text-sm bg-white border rounded-lg focus:outline-none ${
                                  isLocked
                                    ? 'border-amber-400 focus:border-amber-500'
                                    : 'border-slate-300 focus:border-violet-500'
                                }`}
                              />
                              {isLocked ? (
                                <button
                                  type="button"
                                  title="র‍্যান্ডমে ফিরিয়ে দিন"
                                  onClick={() => {
                                    const nextLocked = { ...randomLockedRoles };
                                    delete nextLocked[memberId];
                                    setRandomLockedRoles(nextLocked);
                                    handleRollRandomRoles(randomAdvisorCount, nextLocked);
                                  }}
                                  className="p-1.5 text-amber-700 bg-amber-100 hover:bg-amber-200 rounded-md cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-white max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {bulkSelectedIds.map((memberId) => {
                      const m = membersById.get(memberId);
                      if (!m) return null;
                      return (
                        <div
                          key={memberId}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <MemberAvatar
                              src={m.photoUrl}
                              photoVisible={Boolean(m.photoUrl)}
                              alt={m.name}
                              className="w-9 h-9 rounded-full border border-slate-200 bg-white shrink-0"
                            />
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-sm font-medium text-slate-900 truncate">
                                {m.name}
                              </p>
                              <p className="text-xs text-slate-500 tabular-nums">
                                সদস্য নং: {m.memberNo}
                              </p>
                              {(otherCommitteesByMemberId.get(memberId)?.length || 0) > 0 ? (
                                <p className="text-[11px] text-amber-800 truncate inline-flex items-center gap-1 max-w-full">
                                  <Layers className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    অন্য কমিটিতে:{' '}
                                    {formatOtherCommitteeSummary(
                                      otherCommitteesByMemberId.get(memberId) || [],
                                    )}
                                  </span>
                                </p>
                              ) : null}
                            </div>
                          </div>
                          <input
                            type="text"
                            value={bulkIndividualRoles[memberId] ?? ''}
                            onChange={(e) =>
                              setBulkIndividualRoles((prev) => ({
                                ...prev,
                                [memberId]: e.target.value,
                              }))
                            }
                            placeholder={bulkSameRole.trim() || 'পদবি'}
                            className="w-full sm:w-52 px-3 py-1.5 min-h-[36px] text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500 shrink-0"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Step 2 footer */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleBulkAddSubmit}
                    className="w-full py-2.5 min-h-[40px] text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50 tabular-nums"
                  >
                    {busy ? 'যোগ হচ্ছে...' : `${toBnDigits(bulkSelectedIds.length)} জন যোগ করুন`}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setBulkStep(1)}
                    className="w-full py-2.5 min-h-[40px] text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                  >
                    পূর্ববর্তী
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={resetDetailPanels}
                    className="w-full py-2.5 min-h-[40px] text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                  >
                    বাতিল
                  </button>
                </div>
              </>
            )}
          </div>
        ) : null}

        {/* Bulk Remove Action Bar */}
        {activePanel === 'bulk-remove' ? (
          <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-red-900 tabular-nums">
                বাল্ক সরান ({toBnDigits(removeSelectedIds.length)} জন নির্বাচিত)
              </p>
              <p className="text-xs text-red-700">
                নিচের তালিকা থেকে যে সদস্যদের সরাতে চান তাদের নির্বাচন করুন।
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const visibleIds = filteredAssignments.map((a) => a.memberId);
                  const allSelected =
                    visibleIds.length > 0 &&
                    visibleIds.every((id) => removeSelectedIds.includes(id));
                  if (allSelected) {
                    setRemoveSelectedIds([]);
                  } else {
                    setRemoveSelectedIds(visibleIds);
                  }
                }}
                className="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {filteredAssignments.length > 0 &&
                filteredAssignments.every((a) => removeSelectedIds.includes(a.memberId))
                  ? 'সব বাতিল'
                  : 'সব নির্বাচন'}
              </button>
              <button
                type="button"
                disabled={busy || removeSelectedIds.length === 0}
                onClick={() =>
                  setPendingConfirm({
                    title: 'কমিটি থেকে সদস্য সরান',
                    message: `আপনি কি নির্বাচিত ${toBnDigits(removeSelectedIds.length)} জন সদস্যকে কমিটি থেকে মুছে ফেলতে চান?`,
                    tone: 'danger',
                    busyLabel: 'মুছে ফেলা হচ্ছে...',
                    action: handleBulkRemoveSubmit,
                  })
                }
                className="px-3.5 py-1.5 min-h-[36px] text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer disabled:opacity-45 tabular-nums"
              >
                {busy ? 'সরানো হচ্ছে...' : `${toBnDigits(removeSelectedIds.length)} জন সরান`}
              </button>
              <button
                type="button"
                onClick={resetDetailPanels}
                className="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                বাতিল
              </button>
            </div>
          </div>
        ) : null}

        {/* Committee Members List */}
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">সদস্য তালিকা</h3>
              <span className="text-xs text-slate-500 tabular-nums">
                ({toBnDigits(filteredAssignments.length)} জন)
              </span>
            </div>
            {selectedCommittee.assignments.length >= 2 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAutoSortCommittee()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
              >
                <ListOrdered className="w-3.5 h-3.5" />
                <span>অটো সিরিয়াল করুন</span>
              </button>
            ) : null}
          </div>

          {selectedCommittee.assignments.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-10 text-center space-y-1">
              <p className="text-sm font-medium text-slate-700">
                এই কমিটিতে এখনো কোনো সদস্য নেই
              </p>
              <p className="text-xs text-slate-500">
                উপরের &ldquo;সদস্য যোগ করুন&rdquo; বা &ldquo;বাল্ক যোগ করুন&rdquo; বাটনে ক্লিক করে সদস্য যুক্ত করুন।
              </p>
            </div>
          ) : filteredAssignments.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500">
              &ldquo;{memberSearch}&rdquo; অনুযায়ী কোনো সদস্য পাওয়া যায়নি
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredAssignments.map((assignment, rowIdx) => {
                const isFilteringList = Boolean(memberSearch.trim());
                const canMoveUp = !isFilteringList && rowIdx > 0;
                const canMoveDown =
                  !isFilteringList && rowIdx < filteredAssignments.length - 1;
                const isExt = Boolean(assignment.isExternal);
                const mem = isExt ? undefined : membersById.get(assignment.memberId);
                const displayName = assignment.name?.trim() || mem?.name || 'অজানা সদস্য';
                const displayPhoto = assignment.photoUrl || mem?.photoUrl;
                const usesSnapshotPhoto = Boolean(
                  assignment.photoUrl && assignment.photoUrl !== mem?.photoUrl,
                );
                const hasCommitteeOverride = Boolean(
                  !isExt &&
                    mem &&
                    ((assignment.name && assignment.name.trim() !== mem.name) ||
                      usesSnapshotPhoto),
                );
                const isEditing = editingMemberId === assignment.memberId;
                const isRemoveChecked = removeSelectedIds.includes(assignment.memberId);
                const isBulkRemove = activePanel === 'bulk-remove';
                const previewPhotoForEdit = editingRemovePhoto ? undefined : editingPhotoUrl;
                const preloadTarget = usesSnapshotPhoto || isExt
                  ? assignment.photoUrl
                    ? {
                        id: assignment.memberId,
                        photoUrl: assignment.photoUrl,
                        photoVisible: true,
                      }
                    : null
                  : mem || null;

                return (
                  <div
                    key={assignment.memberId}
                    onClick={() => {
                      if (isBulkRemove) toggleRemoveSelect(assignment.memberId);
                    }}
                    className={`rounded-lg border px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
                      isBulkRemove
                        ? isRemoveChecked
                          ? 'border-red-400 bg-red-50/50 cursor-pointer'
                          : 'border-slate-200 bg-white hover:bg-slate-50 cursor-pointer'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {isBulkRemove ? (
                        <input
                          type="checkbox"
                          checked={isRemoveChecked}
                          onChange={() => toggleRemoveSelect(assignment.memberId)}
                          onClick={(e) => e.stopPropagation()}
                          className="w-4 h-4 accent-red-600 rounded shrink-0"
                        />
                      ) : null}

                      {isEditing ? (
                        <MemberAvatar
                          src={previewPhotoForEdit}
                          photoVisible={Boolean(previewPhotoForEdit)}
                          alt={editingName || displayName}
                          className="w-12 h-12 rounded-lg border border-slate-200 bg-white shrink-0"
                        />
                      ) : (
                        <MemberAvatar
                          memberId={assignment.memberId}
                          committeeId={usesSnapshotPhoto || isExt ? selectedCommittee.id : undefined}
                          src={displayPhoto}
                          photoVisible={Boolean(displayPhoto)}
                          alt={displayName}
                          className="w-10 h-10 rounded-full border border-slate-200 bg-white shrink-0"
                        />
                      )}

                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                autoFocus
                                value={editingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                placeholder="নাম *"
                                className="px-2.5 py-1.5 text-xs border border-blue-400 rounded-md focus:outline-none"
                              />
                              <input
                                type="text"
                                value={editingRole}
                                onChange={(e) => setEditingRole(e.target.value)}
                                placeholder="পদবি লিখুন"
                                className="px-2.5 py-1.5 text-xs border border-blue-400 rounded-md focus:outline-none"
                              />
                            </div>
                            <input
                              ref={editPhotoInputRef}
                              type="file"
                              accept="image/*"
                              onChange={handleEditPhotoChange}
                              className="hidden"
                            />
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={editingReadingPhoto || busy}
                                onClick={() => editPhotoInputRef.current?.click()}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 cursor-pointer"
                              >
                                <Camera className="w-3 h-3" />
                                <span>
                                  {editingReadingPhoto
                                    ? 'পড়া হচ্ছে...'
                                    : previewPhotoForEdit
                                      ? 'ছবি বদলান'
                                      : 'ছবি যোগ করুন'}
                                </span>
                              </button>
                              {previewPhotoForEdit ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRemovePhoto(true);
                                    setEditingPhotoUrl(undefined);
                                    setEditingPhotoChanged(false);
                                  }}
                                  className="px-2 py-1 text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 cursor-pointer"
                                >
                                  ছবি মুছুন
                                </button>
                              ) : null}
                              <button
                                type="button"
                                disabled={busy || editingReadingPhoto || !editingName.trim()}
                                onClick={() => void handleSaveExternalEdit(assignment.memberId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>সেভ</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMemberId(null);
                                  setEditingIsExternal(false);
                                  setEditingName('');
                                  setEditingRole('');
                                  setEditingPhotoUrl(undefined);
                                  setEditingPhotoChanged(false);
                                  setEditingRemovePhoto(false);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>বাতিল</span>
                              </button>
                            </div>
                            {!editingIsExternal ? (
                              <p className="text-[11px] text-slate-500">
                                এই পরিবর্তন শুধু এই কমিটিতে প্রযোজ্য হবে; মূল সদস্য প্রোফাইল অপরিবর্তিত থাকবে।
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <p className="text-sm font-semibold text-slate-900 truncate">
                                {displayName}
                              </p>
                              {isExt ? (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                                  তালিকার বাইরে
                                </span>
                              ) : mem?.memberNo ? (
                                <span className="text-xs text-slate-400 tabular-nums">
                                  {mem.memberNo}
                                </span>
                              ) : null}
                              {hasCommitteeOverride ? (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                                  কাস্টম তথ্য
                                </span>
                              ) : null}
                            </div>

                            <div className="space-y-0.5">
                              <p className="text-xs text-slate-500 truncate">{assignment.role}</p>
                              {!isExt &&
                              (otherCommitteesByMemberId.get(assignment.memberId)?.length || 0) >
                                0 ? (
                                <p className="text-[11px] text-amber-800 inline-flex items-center gap-1 max-w-full">
                                  <Layers className="w-3 h-3 text-amber-600 shrink-0" />
                                  <span className="truncate">
                                    অন্য কমিটিতেও:{' '}
                                    {formatOtherCommitteeSummary(
                                      otherCommitteesByMemberId.get(assignment.memberId) || [],
                                    )}
                                  </span>
                                </p>
                              ) : null}
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    {!isBulkRemove && !isEditing ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isFilteringList && filteredAssignments.length > 1 ? (
                          <div className="flex flex-col gap-0.5 mr-0.5">
                            <button
                              type="button"
                              disabled={!canMoveUp || busy}
                              onClick={() => void handleMoveAssignment(assignment.memberId, 'up')}
                              title="এক ধাপ উপরে নিন"
                              aria-label={`${displayName} কে উপরে নিন`}
                              className="p-0.5 text-slate-600 bg-slate-50 border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={!canMoveDown || busy}
                              onClick={() => void handleMoveAssignment(assignment.memberId, 'down')}
                              title="এক ধাপ নিচে নিন"
                              aria-label={`${displayName} কে নিচে নিন`}
                              className="p-0.5 text-slate-600 bg-slate-50 border border-slate-200 rounded hover:bg-slate-100 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        ) : null}
                        {isExt || mem ? (
                          <button
                            type="button"
                            onMouseEnter={() => preloadTarget && preloadPhotocardAssets(preloadTarget)}
                            onClick={() => setCardTargetMemberId(assignment.memberId)}
                            title="ফটোকার্ড দেখুন"
                            aria-label={`${displayName} এর ফটোকার্ড`}
                            className="p-2 text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                          >
                            <IdCard className="w-3.5 h-3.5" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMemberId(assignment.memberId);
                            setEditingRole(assignment.role);
                            setEditingIsExternal(isExt);
                            setEditingName(assignment.name?.trim() || mem?.name || '');
                            setEditingPhotoUrl(assignment.photoUrl || mem?.photoUrl);
                            setEditingPhotoChanged(false);
                            setEditingRemovePhoto(false);
                          }}
                          title="নাম, পদবি ও ছবি পরিবর্তন করুন"
                          aria-label={`${displayName} এর তথ্য পরিবর্তন`}
                          className="p-2 text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setPendingConfirm({
                              title: 'সদস্যকে কমিটি থেকে সরান',
                              message: `আপনি কি '${displayName}'-কে "${selectedCommittee.name}" কমিটি থেকে সরাতে চান?`,
                              tone: 'danger',
                              busyLabel: 'মুছে ফেলা হচ্ছে...',
                              action: async () => {
                                setBusy(true);
                                const ok = await removeCommitteeMember(
                                  selectedCommittee.id,
                                  assignment.memberId,
                                );
                                setBusy(false);
                                if (ok && !isDivisionalModerator) {
                                  showToast('সদস্য কমিটি থেকে সরানো হয়েছে', 'info');
                                }
                              },
                            })
                          }
                          aria-label={`${displayName} কে সরান`}
                          className="p-2 text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <ConfirmActionModal
          open={pendingConfirm !== null}
          title={pendingConfirm?.title || ''}
          message={pendingConfirm?.message || ''}
          tone={pendingConfirm?.tone || 'primary'}
          busyLabel={pendingConfirm?.busyLabel || 'সেভ হচ্ছে...'}
          busy={busy}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={async () => {
            if (!pendingConfirm) return;
            await pendingConfirm.action();
            setPendingConfirm(null);
          }}
        />

        {(() => {
          if (!cardTargetMemberId) return null;
          const cardAssignment = selectedCommittee.assignments.find(
            (a) => a.memberId === cardTargetMemberId,
          );
          if (!cardAssignment) return null;
          const isExt = Boolean(cardAssignment.isExternal);
          const memFromStore = isExt ? null : membersById.get(cardAssignment.memberId) || null;
          const useSnapshot = Boolean(isExt || !memFromStore);
          const cardMember: Member | null = useSnapshot
            ? {
                id: cardAssignment.memberId,
                memberNo: isExt ? 'তালিকার বাইরে' : 'স্থায়ী সদস্য',
                name: cardAssignment.name?.trim() || 'নাম নেই',
                age: 0,
                profession: cardAssignment.role || 'সদস্য',
                area: '',
                phone: '',
                email: '',
                hobbies: '',
                about: '',
                photoUrl: cardAssignment.photoUrl,
                photoVisible: Boolean(cardAssignment.photoUrl),
                joinedAt: '',
              }
            : memFromStore
              ? {
                  ...memFromStore,
                  name: cardAssignment.name?.trim() || memFromStore.name,
                  photoUrl: cardAssignment.photoUrl || memFromStore.photoUrl,
                  photoVisible: Boolean(cardAssignment.photoUrl || memFromStore.photoUrl),
                }
              : null;
          if (!cardMember) return null;
          return (
            <Suspense fallback={null}>
              <DigitalIdCardModal
                member={cardMember}
                initialCommitteeId={selectedCommittee.id}
                isExternal={useSnapshot}
                onClose={() => setCardTargetMemberId(null)}
              />
            </Suspense>
          );
        })()}

        {bulkPhotocardOpen ? (
          <Suspense fallback={null}>
            <BulkCommitteePhotocardModal
              committee={selectedCommittee}
              membersById={membersById}
              logoUrl={state.settings.logoUrl}
              facebookUrl={state.settings.facebookUrl}
              onClose={() => setBulkPhotocardOpen(false)}
              onDoneToast={(msg, tone) => showToast(msg, tone)}
            />
          </Suspense>
        ) : null}
      </div>
    );
  }

  // --- COMMITTEE LIST VIEW ---
  return (
    <div className="space-y-5">
      {renderApprovalQueuePanel()}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {isDivisionalModerator ? `${currentDivision} বিভাগের কমিটি তালিকা` : 'কমিটি তালিকা'}
          </h2>
          <p className="text-xs text-slate-500 tabular-nums">
            মোট {toBnDigits(visibleCommittees.length)} টি কমিটি · সদস্য দেখতে যেকোনো কমিটিতে ক্লিক করুন
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreateFormOpen((prev) => {
              const next = !prev;
              if (next && isDivisionalModerator && currentDivision) {
                setNewDivision(currentDivision);
                if (!newName.trim()) {
                  setNewName(`${currentDivision} বিভাগীয় কমিটি`);
                }
                if (!newDesc.trim()) {
                  setNewDesc(`${currentDivision} বিভাগের সদস্যদের নিয়ে গঠিত বিভাগীয় কমিটি`);
                }
              }
              return next;
            });
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>নতুন কমিটি</span>
        </button>
      </div>

      {createFormOpen ? (
        <form
          onSubmit={handleCreateCommittee}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">নতুন কমিটি তৈরি করুন</h3>
            <button
              type="button"
              onClick={() => setCreateFormOpen(false)}
              aria-label="বন্ধ করুন"
              className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <select
              value={isDivisionalModerator && currentDivision ? currentDivision : newDivision}
              disabled={isDivisionalModerator}
              onChange={(e) => {
                const selectedDiv = e.target.value;
                const prevAutoName = newDivision ? `${newDivision} বিভাগীয় কমিটি` : '';
                const prevAutoDesc = newDivision
                  ? `${newDivision} বিভাগের সদস্যদের নিয়ে গঠিত বিভাগীয় কমিটি`
                  : '';
                setNewDivision(selectedDiv);
                if (selectedDiv) {
                  if (!newName.trim() || newName.trim() === prevAutoName) {
                    setNewName(`${selectedDiv} বিভাগীয় কমিটি`);
                  }
                  if (!newDesc.trim() || newDesc.trim() === prevAutoDesc) {
                    setNewDesc(`${selectedDiv} বিভাগের সদস্যদের নিয়ে গঠিত বিভাগীয় কমিটি`);
                  }
                } else {
                  if (newName.trim() === prevAutoName) setNewName('');
                  if (newDesc.trim() === prevAutoDesc) setNewDesc('');
                }
              }}
              aria-label="কমিটির ধরন বা বিভাগ নির্বাচন"
              className="sm:col-span-2 px-3 py-2 min-h-[42px] text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-emerald-500 disabled:opacity-70"
            >
              {isDivisionalModerator && currentDivision ? (
                <option value={currentDivision}>{currentDivision} বিভাগীয় কমিটি</option>
              ) : (
                <>
                  <option value="">সাধারণ / কেন্দ্রীয় কমিটি (বিভাগ নির্ধারিত নয়)</option>
                  {divisionStats.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name} বিভাগীয় কমিটি ({toBnDigits(d.count)} জন সদস্য)
                    </option>
                  ))}
                </>
              )}
            </select>
            <input
              type="text"
              required
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="কমিটির নাম * (যেমন: কেন্দ্রীয় কমিটি, রংপুর বিভাগীয় কমিটি)"
              className="px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              value={newTerm}
              onChange={(e) => setNewTerm(e.target.value)}
              placeholder="মেয়াদ (যেমন: ২০২৫–২০২৭)"
              className="px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
            />
            <textarea
              rows={2}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="সংক্ষিপ্ত বর্ণনা (ঐচ্ছিক)"
              className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateFormOpen(false)}
              className="px-4 py-2 min-h-[38px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              বাতিল
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 min-h-[38px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {busy ? 'তৈরি হচ্ছে...' : 'কমিটি যোগ করুন'}
            </button>
          </div>
        </form>
      ) : null}

      {visibleCommittees.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700">
            {isDivisionalModerator
              ? `${currentDivision} বিভাগে এখনো কোনো কমিটি নেই`
              : 'কোনো কমিটি তৈরি করা হয়নি'}
          </p>
          <p className="text-xs text-slate-500">
            উপরের &ldquo;+ নতুন কমিটি&rdquo; বাটনে ক্লিক করে প্রথম কমিটি তৈরি করুন।
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleCommittees.map((com) => {
            const confirming = confirmDeleteId === com.id;
            return (
              <div
                key={com.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (!confirming) openCommittee(com.id);
                }}
                onKeyDown={(e) => {
                  if (!confirming && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    openCommittee(com.id);
                  }
                }}
                className="group rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-xs hover:border-blue-300 transition-colors cursor-pointer flex items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900 group-hover:text-blue-700 transition-colors truncate">
                      {com.name}
                    </h3>
                    <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <p className="text-xs text-slate-500 tabular-nums truncate">
                    {toBnDigits(com.assignments.length)} জন সদস্য
                    {com.term ? ` · মেয়াদ ${com.term}` : ''}
                  </p>
                </div>

                <div
                  className="flex items-center gap-1.5 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setPendingConfirm({
                        title: 'কমিটি মুছে ফেলুন',
                        message: `আপনি কি "${com.name}" কমিটি স্থায়ীভাবে মুছে ফেলতে চান?`,
                        tone: 'danger',
                        busyLabel: 'মুছে ফেলা হচ্ছে...',
                        action: () => handleDeleteCommittee(com.id),
                      })
                    }
                    aria-label={`${com.name} মুছুন`}
                    className="p-2.5 text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmActionModal
        open={pendingConfirm !== null}
        title={pendingConfirm?.title || ''}
        message={pendingConfirm?.message || ''}
        tone={pendingConfirm?.tone || 'primary'}
        busyLabel={pendingConfirm?.busyLabel || 'সেভ হচ্ছে...'}
        busy={busy}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={async () => {
          if (!pendingConfirm) return;
          await pendingConfirm.action();
          setPendingConfirm(null);
        }}
      />
    </div>
  );
}
