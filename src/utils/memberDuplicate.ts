import { DuplicateMemberMatch, Member } from '../types';

const BN_TO_ASCII: Record<string, string> = {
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

export function toAsciiDigits(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  return String(raw).replace(/[০-৯]/g, (d) => BN_TO_ASCII[d] || d);
}

export function normalizeMemberNoInput(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const cleaned = toAsciiDigits(raw).trim().replace(/\s+/g, '').toUpperCase();
  if (!cleaned) return '';
  if (/^\d{1,6}$/.test(cleaned)) {
    return `CKS-${cleaned}`;
  }
  if (/^CKS\d{1,6}$/.test(cleaned)) {
    return `CKS-${cleaned.slice(3)}`;
  }
  return cleaned;
}

export function isValidMemberNoFormat(memberNo: string): boolean {
  return /^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(memberNo);
}

export function findAvailableGapMemberNos(members: Member[], limit = 12): string[] {
  const used = new Set<number>();
  let minAbove100 = Number.POSITIVE_INFINITY;
  let maxNum = 0;

  for (const m of members) {
    const match = toAsciiDigits(m.memberNo || '').match(/(\d+)/);
    if (!match) continue;
    const n = Number(match[1]);
    if (!Number.isInteger(n) || n <= 0) continue;
    used.add(n);
    if (n >= 101 && n < minAbove100) minAbove100 = n;
    if (n > maxNum) maxNum = n;
  }

  if (used.size === 0 || maxNum <= 101) return [];
  const start = Number.isFinite(minAbove100) ? Math.min(101, minAbove100) : 101;
  const gaps: string[] = [];
  for (let n = start; n < maxNum; n += 1) {
    if (!used.has(n)) {
      gaps.push(`CKS-${n}`);
      if (gaps.length >= limit) break;
    }
  }
  return gaps;
}

export function normalizePhoneForMatch(raw: unknown): string {
  const digits = toAsciiDigits(raw).replace(/\D/g, '');
  if (!digits) return '';
  let normalized = digits;
  if (normalized.startsWith('880') && normalized.length >= 13) {
    normalized = `0${normalized.slice(3)}`;
  } else if (normalized.startsWith('88') && normalized.length >= 12) {
    normalized = normalized.slice(2);
  }
  if (normalized.length === 10 && normalized.startsWith('1')) {
    normalized = `0${normalized}`;
  }
  return normalized;
}

export function normalizeEmailForMatch(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

export function normalizeNameForMatch(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^মো[.:ঃ]?\s+/i, 'মোঃ ')
    .replace(/[.:]+/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normalizeTextForMatch(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export interface DuplicateCandidateInput {
  name?: string;
  age?: number | string;
  profession?: string;
  area?: string;
  bloodGroup?: string;
  education?: string;
  phone?: string;
  email?: string;
  hobbies?: string;
}

export function findDuplicateMemberInList(
  members: Member[],
  candidate: DuplicateCandidateInput,
): DuplicateMemberMatch | null {
  const candPhone = normalizePhoneForMatch(candidate.phone);
  const candEmail = normalizeEmailForMatch(candidate.email);
  const candName = normalizeNameForMatch(candidate.name);
  const candArea = normalizeTextForMatch(candidate.area);
  const candProf = normalizeTextForMatch(candidate.profession);
  const candEdu = normalizeTextForMatch(candidate.education);
  const candHobbies = normalizeTextForMatch(candidate.hobbies);
  const candBlood = typeof candidate.bloodGroup === 'string' ? candidate.bloodGroup.trim().toUpperCase() : '';
  const candAgeNum = Number(toAsciiDigits(candidate.age ?? ''));
  const hasCandAge = Number.isInteger(candAgeNum) && candAgeNum >= 16 && candAgeNum <= 100;

  let best: DuplicateMemberMatch | null = null;
  let bestScore = 0;

  for (const m of members) {
    const mPhone = normalizePhoneForMatch(m.phone);
    const mEmail = normalizeEmailForMatch(m.email);
    const mName = normalizeNameForMatch(m.name);
    const mArea = normalizeTextForMatch(m.area);
    const mProf = normalizeTextForMatch(m.profession);
    const mEdu = normalizeTextForMatch(m.education);
    const mHobbies = normalizeTextForMatch(m.hobbies);
    const mBlood = typeof m.bloodGroup === 'string' ? m.bloodGroup.trim().toUpperCase() : '';

    const matchedFields: string[] = [];
    let strongMatch = false;
    let score = 0;

    const phoneMatches =
      candPhone.length >= 7 &&
      mPhone.length >= 7 &&
      (candPhone === mPhone ||
        (candPhone.length >= 10 && mPhone.length >= 10 && candPhone.slice(-10) === mPhone.slice(-10)));
    if (phoneMatches) {
      matchedFields.push('ফোন নম্বর');
      strongMatch = true;
      score += 10;
    }

    if (candEmail && mEmail && candEmail === mEmail) {
      matchedFields.push('ইমেইল');
      strongMatch = true;
      score += 10;
    }

    if (candName && mName && candName === mName) {
      matchedFields.push('নাম');
      strongMatch = true;
      score += 8;
    }

    const areaMatches = Boolean(candArea && mArea && candArea === mArea);
    const profMatches = Boolean(candProf && mProf && candProf === mProf);
    const ageMatches = Boolean(hasCandAge && m.age === candAgeNum);
    const eduMatches = Boolean(candEdu && mEdu && candEdu === mEdu);
    const hobbyMatches = Boolean(candHobbies && mHobbies && candHobbies === mHobbies);
    const bloodMatches = Boolean(candBlood && mBlood && candBlood === mBlood);

    // Block when multiple profile details together indicate the same person even if name had small spelling tweaks
    if (!strongMatch && areaMatches && profMatches && ageMatches && (eduMatches || hobbyMatches || bloodMatches)) {
      strongMatch = true;
      score += 6;
    }

    if (!strongMatch) continue;

    if (areaMatches) {
      matchedFields.push('এলাকা');
      score += 2;
    }
    if (ageMatches) {
      matchedFields.push('বয়স');
      score += 1;
    }
    if (profMatches) {
      matchedFields.push('পেশা');
      score += 1;
    }
    if (eduMatches) {
      matchedFields.push('শিক্ষাগত যোগ্যতা');
      score += 1;
    }
    if (bloodMatches) {
      matchedFields.push('রক্তের গ্রুপ');
      score += 1;
    }
    if (hobbyMatches) {
      matchedFields.push('শখ');
      score += 1;
    }

    if (score > bestScore) {
      bestScore = score;
      best = {
        id: m.id,
        memberNo: m.memberNo,
        name: m.name,
        area: m.area,
        age: m.age,
        profession: m.profession,
        phone: m.phone || undefined,
        email: m.email || undefined,
        photoUrl: m.photoVisible !== false ? m.photoUrl : undefined,
        photoVisible: m.photoVisible !== false,
        joinedAt: m.joinedAt,
        matchedFields,
      };
    }
  }

  return best;
}

export interface DuplicateMemberGroup {
  id: string;
  matchedFields: string[];
  members: Member[];
}

/**
 * Groups potentially duplicate members for admin review (does not block registration).
 * Uses Union-Find so transitive matches (A~B, B~C) appear in one clean group.
 */
export function findDuplicateMemberGroups(members: Member[]): DuplicateMemberGroup[] {
  const n = members.length;
  if (n < 2) return [];

  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    let cur = x;
    while (parent[cur] !== root) {
      const next = parent[cur];
      parent[cur] = root;
      cur = next;
    }
    return root;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  // Pre-normalize each member once for O(n^2) fast comparison
  const norm = members.map((m) => ({
    phone: normalizePhoneForMatch(m.phone),
    email: normalizeEmailForMatch(m.email),
    name: normalizeNameForMatch(m.name),
    area: normalizeTextForMatch(m.area),
    prof: normalizeTextForMatch(m.profession),
    edu: normalizeTextForMatch(m.education),
    hobbies: normalizeTextForMatch(m.hobbies),
    blood: typeof m.bloodGroup === 'string' ? m.bloodGroup.trim().toUpperCase() : '',
    age: Number(toAsciiDigits(m.age ?? '')),
  }));

  const pairReasons = new Map<string, Set<string>>();
  const recordReason = (ra: number, rb: number, field: string) => {
    const root = find(ra);
    if (root !== find(rb)) {
      union(ra, rb);
    }
    const mergedRoot = find(ra);
    const key = `${Math.min(ra, rb)}:${Math.max(ra, rb)}`;
    let set = pairReasons.get(key);
    if (!set) {
      set = new Set<string>();
      pairReasons.set(key, set);
    }
    set.add(field);
    void mergedRoot;
  };

  for (let i = 0; i < n; i += 1) {
    const a = norm[i];
    for (let j = i + 1; j < n; j += 1) {
      const b = norm[j];
      const fields: string[] = [];
      let strong = false;

      const phoneMatch =
        a.phone.length >= 7 &&
        b.phone.length >= 7 &&
        (a.phone === b.phone ||
          (a.phone.length >= 10 && b.phone.length >= 10 && a.phone.slice(-10) === b.phone.slice(-10)));
      if (phoneMatch) {
        fields.push('ফোন নম্বর');
        strong = true;
      }

      if (a.email && b.email && a.email === b.email) {
        fields.push('ইমেইল');
        strong = true;
      }

      if (a.name && b.name && a.name === b.name) {
        fields.push('নাম');
        strong = true;
      }

      const areaMatch = Boolean(a.area && b.area && a.area === b.area);
      const profMatch = Boolean(a.prof && b.prof && a.prof === b.prof);
      const ageMatch =
        Number.isInteger(a.age) && a.age >= 16 && a.age <= 100 && a.age === b.age;
      const eduMatch = Boolean(a.edu && b.edu && a.edu === b.edu);
      const hobbyMatch = Boolean(a.hobbies && b.hobbies && a.hobbies === b.hobbies);
      const bloodMatch = Boolean(a.blood && b.blood && a.blood === b.blood);

      if (!strong && areaMatch && profMatch && ageMatch && (eduMatch || hobbyMatch || bloodMatch)) {
        strong = true;
      }

      if (!strong) continue;

      if (areaMatch) fields.push('এলাকা');
      if (ageMatch) fields.push('বয়স');
      if (profMatch) fields.push('পেশা');
      if (eduMatch) fields.push('শিক্ষাগত যোগ্যতা');
      if (bloodMatch) fields.push('রক্তের গ্রুপ');
      if (hobbyMatch) fields.push('শখ');

      for (const f of fields) {
        recordReason(i, j, f);
      }
    }
  }

  const components = new Map<number, number[]>();
  for (let i = 0; i < n; i += 1) {
    const r = find(i);
    const list = components.get(r) || [];
    list.push(i);
    components.set(r, list);
  }

  const groups: DuplicateMemberGroup[] = [];
  for (const [root, indices] of components.entries()) {
    if (indices.length < 2) continue;
    const fieldSet = new Set<string>();
    for (const [key, set] of pairReasons.entries()) {
      const [is] = key.split(':');
      if (find(Number(is)) === root) {
        for (const f of set) fieldSet.add(f);
      }
    }
    const groupMembers = indices
      .map((idx) => members[idx])
      .sort((x, y) => {
        const dx = x.joinedAt || '';
        const dy = y.joinedAt || '';
        if (dx !== dy) return dx.localeCompare(dy);
        return x.memberNo.localeCompare(y.memberNo);
      });
    const id = groupMembers
      .map((m) => m.id)
      .sort()
      .join('__');
    groups.push({
      id,
      matchedFields: Array.from(fieldSet),
      members: groupMembers,
    });
  }

  groups.sort((a, b) => {
    if (b.members.length !== a.members.length) return b.members.length - a.members.length;
    const newestA = a.members[a.members.length - 1]?.joinedAt || '';
    const newestB = b.members[b.members.length - 1]?.joinedAt || '';
    return newestB.localeCompare(newestA);
  });

  return groups;
}

