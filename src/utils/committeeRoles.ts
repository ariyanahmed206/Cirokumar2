import { Committee, CommitteeAssignment, Member } from '../types';
import { toBnDigits } from './bengali';

/**
 * 100 unique, ranked Bengali committee roles.
 * Hierarchy:
 *   1. উপদেষ্টা (10 roles)
 *   2. সভাপতি (1)
 *   3. সিনিয়র সহ-সভাপতি (1)
 *   4. সহ-সভাপতি (2: ১ম সহ-সভাপতি, ২য় সহ-সভাপতি)
 *   5. সাধারণ সম্পাদক (1)
 *   6. সিনিয়র সহ-সাধারণ সম্পাদক (1)
 *   7. সহ-সাধারণ সম্পাদক (2: ১ম সহ-সাধারণ সম্পাদক, ২য় সহ-সাধারণ সম্পাদক)
 *   8. অন্যান্য সম্পাদক ও সদস্য (82 unique roles)
 * Total = 100 unique roles (zero duplicate role strings).
 */
export const COMMITTEE_ADVISOR_ROLES: readonly string[] = [
  'স্বাস্থ্য বিষয়ক উপদেষ্টা',
  'প্রধান উপদেষ্টা',
  'সিনিয়র উপদেষ্টা',
  'আইন বিষয়ক উপদেষ্টা',
  'শিক্ষা উপদেষ্টা',
  'সাংস্কৃতিক উপদেষ্টা',
  'অর্থনৈতিক উপদেষ্টা',
  'ক্রীড়া উপদেষ্টা',
  'সমাজকল্যাণ উপদেষ্টা',
  'উপদেষ্টা',
];

export const COMMITTEE_EXECUTIVE_ROLES: readonly string[] = [
  'সভাপতি',
  'সিনিয়র সহ-সভাপতি',
  '১ম সহ-সভাপতি',
  '২য় সহ-সভাপতি',
  'সাধারণ সম্পাদক',
  'সিনিয়র সহ-সাধারণ সম্পাদক',
  '১ম সহ-সাধারণ সম্পাদক',
  '২য় সহ-সাধারণ সম্পাদক',
  'সাংগঠনিক সম্পাদক',
  'সিনিয়র সহ-সাংগঠনিক সম্পাদক',
  '১ম সহ-সাংগঠনিক সম্পাদক',
  '২য় সহ-সাংগঠনিক সম্পাদক',
  'অর্থ সম্পাদক',
  'সহ-অর্থ সম্পাদক',
  'দপ্তর সম্পাদক',
  'সহ-দপ্তর সম্পাদক',
  'মিডিয়া ও প্রচার সম্পাদক',
  'প্রচার সম্পাদক',
  'সহ-প্রচার সম্পাদক',
  'প্রকাশনা সম্পাদক',
  'সহ-প্রকাশনা সম্পাদক',
  'তথ্য ও প্রযুক্তি সম্পাদক',
  'সহ-তথ্য ও প্রযুক্তি সম্পাদক',
  'আইন বিষয়ক সম্পাদক',
  'সহ-আইন বিষয়ক সম্পাদক',
  'নারী বিরোধী সম্পাদক',
  'সহ-নারী বিরোধী সম্পাদক',
  'স্বাস্থ্য বিষয়ক সম্পাদক',
  'সহ-স্বাস্থ্য বিষয়ক সম্পাদক',
  'আন্তর্জাতিক বিষয়ক সম্পাদক',
  'সহ-আন্তর্জাতিক বিষয়ক সম্পাদক',
  'শিক্ষা ও সাহিত্য সম্পাদক',
  'শিক্ষা বিষয়ক সম্পাদক',
  'সাহিত্য সম্পাদক',
  'সাংস্কৃতিক সম্পাদক',
  'সহ-সাংস্কৃতিক সম্পাদক',
  'ক্রীড়া সম্পাদক',
  'সহ-ক্রীড়া সম্পাদক',
  'সমাজকল্যাণ সম্পাদক',
  'সহ-সমাজকল্যাণ সম্পাদক',
  'ত্রাণ ও দুর্যোগ সম্পাদক',
  'সহ-ত্রাণ ও দুর্যোগ সম্পাদক',
  'ধর্ম বিষয়ক সম্পাদক',
  'সহ-ধর্ম বিষয়ক সম্পাদক',
  'পরিবেশ ও বন সম্পাদক',
  'সহ-পরিবেশ ও বন সম্পাদক',
  'মানবাধিকার সম্পাদক',
  'সহ-মানবাধিকার সম্পাদক',
  'ছাত্র বিষয়ক সম্পাদক',
  'সহ-ছাত্র বিষয়ক সম্পাদক',
  'যুব বিষয়ক সম্পাদক',
  'সহ-যুব বিষয়ক সম্পাদক',
  'শ্রম বিষয়ক সম্পাদক',
  'বিজ্ঞান ও গবেষণা সম্পাদক',
  'পরিকল্পনা সম্পাদক',
  'উন্নয়ন সম্পাদক',
  'আপ্যায়ন সম্পাদক',
  'সহ-আপ্যায়ন সম্পাদক',
  'জনসংযোগ সম্পাদক',
  'সহ-জনসংযোগ সম্পাদক',
  'নিরাপত্তা সম্পাদক',
  'শৃঙ্খলা সম্পাদক',
  'পাঠাগার সম্পাদক',
  'সমবায় সম্পাদক',
  'সমন্বয়কারী',
  'সহ-সমন্বয়কারী',
  'মিডিয়া সমন্বয়কারী',
  'যোগাযোগ সম্পাদক',
  'সহ-যোগাযোগ সম্পাদক',
  'কার্যনির্বাহী সদস্য (১)',
  'কার্যনির্বাহী সদস্য (২)',
  'কার্যনির্বাহী সদস্য (৩)',
  'কার্যনির্বাহী সদস্য (৪)',
  'কার্যনির্বাহী সদস্য (৫)',
  'কার্যনির্বাহী সদস্য (৬)',
  'কার্যনির্বাহী সদস্য (৭)',
  'কার্যনির্বাহী সদস্য (৮)',
  'কার্যনির্বাহী সদস্য (৯)',
  'কার্যনির্বাহী সদস্য (১০)',
  'কার্যনির্বাহী সদস্য (১১)',
  'কার্যনির্বাহী সদস্য (১২)',
  'কার্যনির্বাহী সদস্য (১৩)',
  'কার্যনির্বাহী সদস্য (১৪)',
  'কার্যনির্বাহী সদস্য (১৫)',
  'কার্যনির্বাহী সদস্য (১৬)',
  'কার্যনির্বাহী সদস্য (১৭)',
  'কার্যনির্বাহী সদস্য (১৮)',
  'কার্যনির্বাহী সদস্য (১৯)',
  'কার্যনির্বাহী সদস্য (২০)',
  'কার্যনির্বাহী সদস্য (২১)',
];

export const COMMITTEE_ROLE_POOL_100: readonly string[] = [
  ...COMMITTEE_ADVISOR_ROLES,
  ...COMMITTEE_EXECUTIVE_ROLES,
];

/**
 * Normalizes Bengali/English variations so duplicate checks catch both
 * 'বিষয়ক' vs 'বিষয়ক', 'সিনিয়র' vs 'সিনিয়র', '১ম' vs '1st', whitespace, etc.
 */
export function normalizeRoleKey(role: string): string {
  return (role || '')
    .normalize('NFC')
    .replace(/\u09AF\u09BC/g, '\u09DF')
    .replace(/\u09A1\u09BC/g, '\u09DC')
    .replace(/\u09A2\u09BC/g, '\u09DD')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Deterministic authority rank for automatic committee ordering:
 *   উপদেষ্টা (নাহিদ ভাই আগে) -> সভাপতি -> সিনিয়র সহ-সভাপতি -> সহ-সভাপতি
 *   -> সাধারণ সম্পাদক -> সিনিয়র সহ-সাধারণ সম্পাদক / যুগ্ম সাধারণ সম্পাদক -> সহ-সাধারণ সম্পাদক
 *   -> সাংগঠনিক -> অর্থ -> দপ্তর -> প্রচার -> অন্যান্য সম্পাদক -> সহ-সম্পাদক -> কার্যনির্বাহী সদস্য
 */
export function getCommitteeRoleRank(role: string, nameHint = ''): number {
  const r = normalizeRoleKey(role);
  const n = normalizeRoleKey(nameHint);

  // 1. Advisors first (Nahid bhai prioritized within advisors as requested previously)
  if (r.includes('উপদেষ্টা') || r.includes('advisor')) {
    if (n.includes('নাহিদ') || n.includes('nahid')) return 10;
    if (r.includes('প্রধান')) return 11;
    if (r.includes('সিনিয়র') || r.includes('সিনিয়র')) return 12;
    if (r.includes('স্বাস্থ্য')) return 13;
    if (r.includes('আইন')) return 14;
    if (r.includes('শিক্ষা')) return 15;
    if (r.includes('সাংস্কৃতিক')) return 16;
    if (r.includes('অর্থ')) return 17;
    if (r.includes('ক্রীড়া') || r.includes('ক্রীড়া')) return 18;
    if (r.includes('সমাজকল্যাণ')) return 19;
    return 25;
  }

  // 2. President
  if (
    r === 'সভাপতি' ||
    (r.includes('সভাপতি') && !r.includes('সহ') && !r.includes('উপ'))
  ) {
    return 100;
  }

  // 3. Senior Vice President (max 1)
  if (r.includes('সিনিয়র সহ-সভাপতি') || r.includes('সিনিয়র সহ সভাপতি')) {
    return 110;
  }

  // 4. Vice President (max 2)
  if (r.includes('সহ-সভাপতি') || r.includes('সহ সভাপতি') || r.includes('উপ-সভাপতি')) {
    if (r.includes('১') || r.includes('1')) return 120;
    if (r.includes('২') || r.includes('2')) return 121;
    return 122;
  }

  // 5. General Secretary
  if (
    r === 'সাধারণ সম্পাদক' ||
    (r.includes('সাধারণ সম্পাদক') && !r.includes('সহ') && !r.includes('যুগ্ম'))
  ) {
    return 130;
  }

  // 6. Senior Joint / Senior Assistant General Secretary (max 1)
  if (
    r.includes('সিনিয়র সহ-সাধারণ') ||
    r.includes('সিনিয়র সহ সাধারণ') ||
    r.includes('সিনিয়র যুগ্ম সাধারণ') ||
    r.includes('সিনিয়র যুগ্ম সম্পাদক')
  ) {
    return 140;
  }

  // 7. Assistant / Joint General Secretary (max 2)
  if (
    r.includes('সহ-সাধারণ সম্পাদক') ||
    r.includes('সহ সাধারণ সম্পাদক') ||
    r.includes('যুগ্ম সাধারণ সম্পাদক') ||
    r.includes('যুগ্ম সম্পাদক')
  ) {
    if (r.includes('১') || r.includes('1')) return 150;
    if (r.includes('২') || r.includes('2')) return 151;
    return 152;
  }

  // 8. Organizational Secretary
  if (r.includes('সাংগঠনিক')) {
    if (r.includes('সিনিয়র')) return 165;
    if (r.includes('সহ')) return r.includes('১') ? 170 : r.includes('২') ? 171 : 172;
    return 160;
  }

  // 9. Finance Secretary
  if (r.includes('অর্থ')) {
    return r.includes('সহ') ? 185 : 180;
  }

  // 10. Office Secretary
  if (r.includes('দপ্তর')) {
    return r.includes('সহ') ? 195 : 190;
  }

  // 11. Publicity & Media
  if (r.includes('মিডিয়া') && r.includes('প্রচার')) return 200;
  if (r.includes('প্রচার')) return r.includes('সহ') ? 208 : 204;
  if (r.includes('প্রকাশনা')) return r.includes('সহ') ? 215 : 212;

  // 12. Major thematic secretaries
  if (r.includes('আইন')) return r.includes('সহ') ? 225 : 220;
  if (r.includes('নারী বিরোধী')) return r.includes('সহ') ? 232 : 228;
  if (r.includes('আন্তর্জাতিক')) return r.includes('সহ') ? 240 : 236;
  if (r.includes('স্বাস্থ্য')) return r.includes('সহ') ? 248 : 244;
  if (r.includes('তথ্য') || r.includes('প্রযুক্তি')) return r.includes('সহ') ? 256 : 252;
  if (r.includes('শিক্ষা') || r.includes('সাহিত্য')) return r.includes('সহ') ? 265 : 260;
  if (r.includes('সাংস্কৃতিক')) return r.includes('সহ') ? 275 : 270;
  if (r.includes('ক্রীড়া') || r.includes('ক্রীড়া')) return r.includes('সহ') ? 285 : 280;
  if (r.includes('সমাজকল্যাণ')) return r.includes('সহ') ? 295 : 290;
  if (r.includes('ত্রাণ') || r.includes('দুর্যোগ')) return r.includes('সহ') ? 305 : 300;
  if (r.includes('ধর্ম')) return r.includes('সহ') ? 315 : 310;
  if (r.includes('পরিবেশ')) return r.includes('সহ') ? 325 : 320;
  if (r.includes('মানবাধিকার')) return r.includes('সহ') ? 335 : 330;
  if (r.includes('ছাত্র')) return r.includes('সহ') ? 345 : 340;
  if (r.includes('যুব')) return r.includes('সহ') ? 355 : 350;
  if (r.includes('শ্রম')) return 360;
  if (r.includes('বিজ্ঞান') || r.includes('গবেষণা')) return 365;
  if (r.includes('পরিকল্পনা')) return 370;
  if (r.includes('উন্নয়ন') || r.includes('উন্নয়ন')) return 375;
  if (r.includes('আপ্যায়ন') || r.includes('আপ্যায়ন')) return r.includes('সহ') ? 385 : 380;
  if (r.includes('জনসংযোগ')) return r.includes('সহ') ? 395 : 390;
  if (r.includes('নিরাপত্তা')) return 400;
  if (r.includes('শৃঙ্খলা')) return 405;
  if (r.includes('পাঠাগার')) return 410;
  if (r.includes('সমবায়') || r.includes('সমবায়')) return 415;
  if (r.includes('যোগাযোগ')) return r.includes('সহ') ? 425 : 420;
  if (r.includes('সমন্বয়কারী') || r.includes('সমন্বয়কারী')) {
    return r.includes('সহ') ? 435 : 430;
  }

  // Other secretary roles
  if (r.includes('সম্পাদক')) {
    return r.includes('সহ') ? 460 : 445;
  }

  // Executive members
  if (r.includes('কার্যনির্বাহী')) {
    const m = r.match(/[০-৯0-9]+/);
    const num = m
      ? Number(
          m[0].replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))),
        )
      : 999;
    return 500 + (Number.isFinite(num) ? Math.min(num, 99) : 99);
  }

  return 700;
}

export function sortCommitteeAssignmentsByRank(
  assignments: CommitteeAssignment[],
  membersById?: Map<string, Member>,
): CommitteeAssignment[] {
  return assignments
    .map((assignment, originalIdx) => {
      const m = assignment.isExternal ? undefined : membersById?.get(assignment.memberId);
      const name = assignment.name?.trim() || m?.name || '';
      return { assignment, originalIdx, rank: getCommitteeRoleRank(assignment.role || '', name) };
    })
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.originalIdx - b.originalIdx;
    })
    .map((entry) => entry.assignment);
}

/**
 * Generates strictly unique roles from the 100-role pool, excluding EVERY role
 * already present in the committee AND preserving locked/pinned overrides.
 */
export function generateUniqueCommitteeRoles(
  memberIds: string[],
  advisorCount: number,
  lockedRoles: Record<string, string>,
  existingCommitteeRoles: Iterable<string> = [],
): Record<string, string> {
  const shuffle = <T,>(list: T[]): T[] => {
    const arr = [...list];
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  const usedRoles = new Set<string>();
  for (const r of existingCommitteeRoles) {
    const key = normalizeRoleKey(r);
    if (key) usedRoles.add(key);
  }

  const result: Record<string, string> = {};
  let lockedAdvisorCount = 0;

  // 1. Preserve manually pinned/locked roles
  for (const id of memberIds) {
    const pinned = (lockedRoles[id] || '').trim();
    if (pinned) {
      result[id] = pinned;
      usedRoles.add(normalizeRoleKey(pinned));
      if (pinned.includes('উপদেষ্টা')) {
        lockedAdvisorCount += 1;
      }
    }
  }

  // 2. Remaining unassigned members shuffled
  const unassigned = shuffle(memberIds.filter((id) => !result[id]));

  // 3. Advisor slots (unique from advisor pool, never repeating existing)
  const remainingAdvisorSlots = Math.max(
    0,
    Math.min(advisorCount - lockedAdvisorCount, unassigned.length),
  );
  const availAdvisors = shuffle(
    COMMITTEE_ADVISOR_ROLES.filter((r) => !usedRoles.has(normalizeRoleKey(r))),
  );
  let fallbackAdvisorIdx = 1;
  for (let i = 0; i < remainingAdvisorSlots; i += 1) {
    const id = unassigned.shift()!;
    let role = availAdvisors.shift();
    if (!role) {
      while (usedRoles.has(normalizeRoleKey(`উপদেষ্টা (${toBnDigits(fallbackAdvisorIdx)})`))) {
        fallbackAdvisorIdx += 1;
      }
      role = `উপদেষ্টা (${toBnDigits(fallbackAdvisorIdx)})`;
      fallbackAdvisorIdx += 1;
    }
    result[id] = role;
    usedRoles.add(normalizeRoleKey(role));
  }

  // 4. Main executive roles — prefer strictly unused roles in exact pool (never duplicating existing committee roles!)
  const availMain = shuffle(
    COMMITTEE_EXECUTIVE_ROLES.filter((r) => !usedRoles.has(normalizeRoleKey(r))),
  );
  let fallbackMemberIdx = 1;
  for (const id of unassigned) {
    let role = availMain.shift();
    if (!role) {
      while (
        usedRoles.has(normalizeRoleKey(`কার্যনির্বাহী সদস্য (${toBnDigits(fallbackMemberIdx)})`))
      ) {
        fallbackMemberIdx += 1;
      }
      role = `কার্যনির্বাহী সদস্য (${toBnDigits(fallbackMemberIdx)})`;
      fallbackMemberIdx += 1;
    }
    result[id] = role;
    usedRoles.add(normalizeRoleKey(role));
  }

  return result;
}

export const DIVISION_FOLDER_ORDER: readonly string[] = [
  'ঢাকা বিভাগ',
  'চট্টগ্রাম বিভাগ',
  'সিলেট বিভাগ',
  'রাজশাহী বিভাগ',
  'খুলনা বিভাগ',
  'বরিশাল বিভাগ',
  'রংপুর বিভাগ',
  'ময়মনসিংহ বিভাগ',
];

const DIVISION_MATCHERS: Array<{ label: string; keywords: string[] }> = [
  {
    label: 'সিলেট বিভাগ',
    keywords: ['সিলেট', 'মৌলভীবাজার', 'হবিগঞ্জ', 'সুনামগঞ্জ', 'sylhet', 'moulvibazar', 'habiganj', 'sunamganj'],
  },
  {
    label: 'ময়মনসিংহ বিভাগ',
    keywords: ['ময়মনসিংহ', 'ময়মনসিংহ', 'জামালপুর', 'নেত্রকোণা', 'নেত্রকোনা', 'শেরপুর', 'mymensingh', 'jamalpur', 'netrokona', 'sherpur'],
  },
  {
    label: 'ঢাকা বিভাগ',
    keywords: ['ঢাকা', 'গাজীপুর', 'নারায়ণগঞ্জ', 'নারায়ণগঞ্জ', 'টাঙ্গাইল', 'ফরিদপুর', 'গোপালগঞ্জ', 'মাদারীপুর', 'শরীয়তপুর', 'রাজবাড়ী', 'কিশোরগঞ্জ', 'মানিকগঞ্জ', 'মুন্সীগঞ্জ', 'নরসিংদী', 'dhaka', 'gazipur', 'tangail', 'faridpur', 'narayanganj'],
  },
  {
    label: 'চট্টগ্রাম বিভাগ',
    keywords: ['চট্টগ্রাম', 'কক্সবাজার', 'কুমিল্লা', 'ফেনী', 'নোয়াখালী', 'নোয়াখালী', 'লক্ষ্মীপুর', 'চাঁদপুর', 'ব্রাহ্মণবাড়িয়া', 'বান্দরবান', 'রাঙ্গামাটি', 'খাগড়াছড়ি', 'chattogram', 'chittagong', 'cumilla', 'comilla', 'coxsbazar', 'feni', 'noakhali'],
  },
  {
    label: 'রাজশাহী বিভাগ',
    keywords: ['রাজশাহী', 'বগুড়া', 'বগুড়া', 'পাবনা', 'সিরাজগঞ্জ', 'নাটোর', 'নওগাঁ', 'চাঁপাইনবাবগঞ্জ', 'জয়পুরহাট', 'rajshahi', 'bogura', 'bogra', 'pabna', 'sirajganj', 'natore', 'naogaon'],
  },
  {
    label: 'খুলনা বিভাগ',
    keywords: ['খুলনা', 'যশোর', 'সাতক্ষীরা', 'বাগেরহাট', 'নড়াইল', 'মাগুরা', 'ঝিনাইদহ', 'কুষ্টিয়া', 'কুষ্টিয়া', 'চুয়াডাঙ্গা', 'মেহেরপুর', 'khulna', 'jashore', 'jessore', 'satkhira', 'kushtia'],
  },
  {
    label: 'বরিশাল বিভাগ',
    keywords: ['বরিশাল', 'পটুয়াখালী', 'পটুয়াখালী', 'ভোলা', 'পিরোজপুর', 'বরগুনা', 'ঝালকাঠি', 'barishal', 'barisal', 'patuakhali', 'bhola', 'pirojpur'],
  },
  {
    label: 'রংপুর বিভাগ',
    keywords: ['রংপুর', 'দিনাজপুর', 'গাইবান্ধা', 'কুড়িগ্রাম', 'লালমনিরহাট', 'নীলফামারী', 'পঞ্চগড়', 'ঠাকুরগাঁও', 'rangpur', 'dinajpur', 'gaibandha', 'kurigram', 'thakurgaon'],
  },
];

export function isTopLevelCommittee(committee: Pick<Committee, 'id' | 'name'>): boolean {
  const name = normalizeRoleKey(committee.name);
  if (committee.id === 'com_mxdaege0_8f0b47ae' || committee.id === 'com_mxdfuy4i_464a78d3') {
    return true;
  }
  return (
    name.includes('আদর্শ নেতা') ||
    name.includes('কেন্দ্রীয় কমিটি') ||
    name.includes('কেন্দ্রীয় কমিটি')
  );
}

export function getDivisionFolderForCommittee(
  committee: Pick<Committee, 'id' | 'name'>,
): string | null {
  if (isTopLevelCommittee(committee)) return null;
  const normalized = normalizeRoleKey(committee.name);
  for (const entry of DIVISION_MATCHERS) {
    if (entry.keywords.some((kw) => normalized.includes(normalizeRoleKey(kw)))) {
      return entry.label;
    }
  }
  return 'অন্যান্য শাখা ও কমিটি';
}
