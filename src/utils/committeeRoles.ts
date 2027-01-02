import { Committee, CommitteeAssignment, Member } from '../types';
import { toBnDigits } from './bengali';

/**
 * Extended master pool of unique Bengali committee roles compiled from the
 * official 12-department Central Committee list (120 roles) plus additional
 * sample roles provided by the organization.
 *
 * When assigning random roles:
 *   Tier 1: Roles actually present in the live Central Committee (কেন্দ্রীয় কমিটি)
 *   Tier 2: Overflow unique roles from this extended master pool (only used when
 *           the target committee needs more members than the Central Committee has roles)
 *   Tier 3: Numbered fallback ("উপদেষ্টা (১)..." / "কার্যনির্বাহী সদস্য (১)...")
 */
export const COMMITTEE_ADVISOR_ROLES: readonly string[] = [
  'প্রধান উপদেষ্টা',
  'সিনিয়র উপদেষ্টা',
  'স্বাস্থ্য বিষয়ক উপদেষ্টা',
  'নারী বিষয়ক উপদেষ্টা',
  'সাংগঠনিক উপদেষ্টা',
  'আইন বিষয়ক উপদেষ্টা',
  'আন্তর্জাতিক বিষয়ক উপদেষ্টা',
  'সমাজকল্যাণ বিষয়ক উপদেষ্টা',
  'বিশেষ উপদেষ্টা',
  'উপদেষ্টা',
];

export const COMMITTEE_EXECUTIVE_ROLES: readonly string[] = [
  // সভাপতি ও নেতৃত্ব
  'প্রতিষ্ঠাতা সভাপতি',
  'সভাপতি',
  'নির্বাহী সভাপতি',
  'কার্যকরী সভাপতি',
  'সিনিয়র সহ-সভাপতি',
  'সহ-সভাপতি',
  'সাধারণ সম্পাদক',
  'সিনিয়র সহ-সাধারণ সম্পাদক',
  'যুগ্ম সাধারণ সম্পাদক',
  'সহ-সাধারণ সম্পাদক',

  // সাংগঠনিক বিভাগ
  'প্রধান সমন্বয়ক',
  'সাংগঠনিক সম্পাদক',
  'সিনিয়র সহ-সাংগঠনিক সম্পাদক',
  'সহ-সাংগঠনিক সম্পাদক',
  'সাংগঠনিক সমন্বয়ক',
  'সহ-সাংগঠনিক সমন্বয়ক',
  'বিভাগীয় সমন্বয়ক',
  'জেলা সমন্বয়ক',
  'উপজেলা সমন্বয়ক',
  'সদস্য সংগ্রহ সম্পাদক',
  'সহ-সদস্য সংগ্রহ সম্পাদক',
  'সদস্য কল্যাণ সম্পাদক',
  'সদস্য অধিকার সম্পাদক',
  'সদস্য অভিযোগ নিষ্পত্তি সম্পাদক',

  // প্রশাসনিক ও দাপ্তরিক বিভাগ
  'দপ্তর সম্পাদক',
  'সহ-দপ্তর সম্পাদক',
  'প্রশাসনিক সম্পাদক',
  'সহ-প্রশাসনিক সম্পাদক',
  'পরিকল্পনা সম্পাদক',
  'বাস্তবায়ন সম্পাদক',
  'নথি ও সংরক্ষণ সম্পাদক',
  'কার্যবিবরণী সম্পাদক',
  'সমন্বয় ও যোগাযোগ সম্পাদক',

  // অর্থ ও হিসাব বিভাগ
  'অর্থ সম্পাদক',
  'সহ-অর্থ সম্পাদক',
  'হিসাবরক্ষণ সম্পাদক',
  'সহ-হিসাবরক্ষণ সম্পাদক',
  'নিরীক্ষা সম্পাদক',
  'তহবিল সংগ্রহ সম্পাদক',
  'বাজেট ও অর্থ পরিকল্পনা সম্পাদক',

  // আইন, শৃঙ্খলা ও নিরাপত্তা বিভাগ
  'আইন বিষয়ক সম্পাদক',
  'সহ-আইন বিষয়ক সম্পাদক',
  'শৃঙ্খলা ও নিরাপত্তা বিষয়ক সম্পাদক',
  'সহ-শৃঙ্খলা সম্পাদক',
  'বিরোধ নিষ্পত্তি সম্পাদক',
  'তদন্ত বিষয়ক সম্পাদক',
  'নৈতিকতা ও আচরণবিধি সম্পাদক',
  'মানবাধিকার সম্পাদক',

  // প্রচার, মিডিয়া ও প্রযুক্তি বিভাগ
  'মিডিয়া ও প্রচার সম্পাদক',
  'সহ-মিডিয়া ও প্রচার সম্পাদক',
  'প্রচার সম্পাদক',
  'সহ-প্রচার সম্পাদক',
  'গণমাধ্যম সম্পাদক',
  'সহ-গণমাধ্যম সম্পাদক',
  'জনসংযোগ সম্পাদক',
  'তথ্য ও প্রযুক্তি সম্পাদক',
  'সহ-তথ্য ও প্রযুক্তি সম্পাদক',
  'গোপন তথ্য বিষয়ক সম্পাদক',
  'সামাজিক যোগাযোগমাধ্যম সম্পাদক',
  'ফেসবুক পেজ সম্পাদক',
  'ওয়েবসাইট ব্যবস্থাপনা সম্পাদক',
  'ডিজিটাল কনটেন্ট সম্পাদক',
  'ফটোগ্রাফি সম্পাদক',
  'ভিডিও সম্পাদক',
  'ডিজিটাল আর্কাইভ সম্পাদক',

  // শিক্ষা, সাহিত্য ও সংস্কৃতি বিভাগ
  'শিক্ষা বিষয়ক সম্পাদক',
  'সহ-শিক্ষা বিষয়ক সম্পাদক',
  'সাহিত্য বিষয়ক সম্পাদক',
  'সহ-সাহিত্য সম্পাদক',
  'শিশু ও সাহিত্য বিষয়ক সম্পাদক',
  'সাংস্কৃতিক সম্পাদক',
  'সহ-সাংস্কৃতিক সম্পাদক',
  'ক্রীড়া সম্পাদক',
  'সহ-ক্রীড়া সম্পাদক',
  'বিনোদন সম্পাদক',
  'অনুষ্ঠান সম্পাদক',
  'সহ-অনুষ্ঠান সম্পাদক',
  'আড্ডা ও বিনোদন সম্পাদক',
  'পিকনিক ও মিলনমেলা সম্পাদক',
  'ভ্রমণ বিষয়ক সম্পাদক',
  'উৎসব উদযাপন সম্পাদক',

  // সমাজকল্যাণ ও স্বাস্থ্য বিভাগ
  'সমাজকল্যাণ সম্পাদক',
  'সহ-সমাজকল্যাণ সম্পাদক',
  'ত্রাণ ও দুর্যোগ ব্যবস্থাপনা সম্পাদক',
  'ত্রাণ ও সমাজকল্যাণ সম্পাদক',
  'দুর্যোগ ব্যবস্থাপনা সম্পাদক',
  'স্বাস্থ্য বিষয়ক সম্পাদক',
  'সহ-স্বাস্থ্য বিষয়ক সম্পাদক',
  'রক্তদান সম্পাদক',
  'পরিবেশ বিষয়ক সম্পাদক',
  'নেশা বিরোধী সম্পাদক',
  'মানসিক স্বাস্থ্য ও কাউন্সেলিং সম্পাদক',
  'যুব উন্নয়ন সম্পাদক',
  'প্রবীণ সদস্য কল্যাণ সম্পাদক',

  // বিশেষ বিষয়ক বিভাগ
  'নারী বিষয়ক সম্পাদক',
  'নারী বিরোধী সম্পাদক',
  'নারী ও শিশু কল্যাণ সম্পাদক',
  'নারী অধিকার ও সচেতনতা সম্পাদক',
  'প্রেম বিরোধী সম্পাদক',
  'বিবাহবিষয়ক সচেতনতা সম্পাদক',
  'অবিবাহিত জীবনবিষয়ক গবেষণা সম্পাদক',
  'বন্ধুত্ব ও সম্পর্ক উন্নয়ন সম্পাদক',
  'প্রবাসী সদস্য কল্যাণ সম্পাদক',
  'ব্যবসা উন্নয়ন সম্পাদক',
  'উদ্যোক্তা উন্নয়ন সম্পাদক',
  'চাকরি ও কর্মসংস্থান সম্পাদক',
  'পেশাজীবী সমন্বয় সম্পাদক',
  'প্রশিক্ষণ ও দক্ষতা উন্নয়ন সম্পাদক',

  // আন্তর্জাতিক বিভাগ
  'আন্তর্জাতিক বিষয়ক সম্পাদক',
  'সহ-আন্তর্জাতিক বিষয়ক সম্পাদক',
  'আন্তর্জাতিক যোগাযোগ সম্পাদক',
  'প্রবাসী সমন্বয়ক',
  'আন্তর্জাতিক সদস্য কল্যাণ সম্পাদক',

  // অন্যান্য পদ
  'বিশেষ দায়িত্বপ্রাপ্ত সম্পাদক',
  'বিশেষ সহকারী সম্পাদক',
  'সহকারী সমন্বয়ক',
  'সাংগঠনিক প্রতিনিধি',
  'কার্যনির্বাহী সদস্য',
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
 *   উপদেষ্টা (নাহিদ ভাই আগে) -> প্রতিষ্ঠাতা সভাপতি / সভাপতি -> নির্বাহী/কার্যকরী সভাপতি
 *   -> সিনিয়র সহ-সভাপতি -> সহ-সভাপতি
 *   -> সাধারণ সম্পাদক -> সিনিয়র সহ-সাধারণ সম্পাদক -> যুগ্ম সাধারণ সম্পাদক -> সহ-সাধারণ সম্পাদক
 *   -> সাংগঠনিক -> প্রশাসনিক/দাপ্তরিক -> অর্থ -> আইন/শৃঙ্খলা -> প্রচার/মিডিয়া/প্রযুক্তি
 *   -> শিক্ষা/সাহিত্য/সংস্কৃতি/ক্রীড়া/বিনোদন -> সমাজকল্যাণ/স্বাস্থ্য -> বিশেষ বিষয়ক
 *   -> আন্তর্জাতিক -> অন্যান্য -> কার্যনির্বাহী সদস্য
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
    if (r.includes('নারী')) return 14;
    if (r.includes('সাংগঠনিক')) return 15;
    if (r.includes('আইন')) return 16;
    if (r.includes('আন্তর্জাতিক')) return 17;
    if (r.includes('সমাজকল্যাণ')) return 18;
    if (r.includes('শিক্ষা')) return 19;
    if (r.includes('সাংস্কৃতিক')) return 20;
    if (r.includes('অর্থ')) return 21;
    if (r.includes('ক্রীড়া') || r.includes('ক্রীড়া')) return 22;
    if (r.includes('বিশেষ')) return 23;
    return 25;
  }

  // 2. President & Executive leadership
  if (r.includes('প্রতিষ্ঠাতা সভাপতি')) return 95;
  if (
    r === 'সভাপতি' ||
    (r.includes('সভাপতি') &&
      !r.includes('সহ') &&
      !r.includes('উপ') &&
      !r.includes('নির্বাহী') &&
      !r.includes('কার্যকরী'))
  ) {
    return 100;
  }
  if (r.includes('নির্বাহী সভাপতি')) return 103;
  if (r.includes('কার্যকরী সভাপতি')) return 105;

  // 3. Senior Vice President
  if (r.includes('সিনিয়র সহ-সভাপতি') || r.includes('সিনিয়র সহ সভাপতি')) {
    return 110;
  }

  // 4. Vice President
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

  // 6. Senior Joint / Senior Assistant General Secretary
  if (
    r.includes('সিনিয়র সহ-সাধারণ') ||
    r.includes('সিনিয়র সহ সাধারণ') ||
    r.includes('সিনিয়র যুগ্ম সাধারণ') ||
    r.includes('সিনিয়র যুগ্ম সম্পাদক')
  ) {
    return 140;
  }

  // 7. Joint General Secretary & Assistant General Secretary
  if (r.includes('যুগ্ম সাধারণ সম্পাদক') || r.includes('যুগ্ম সম্পাদক')) {
    if (r.includes('১') || r.includes('1')) return 145;
    if (r.includes('২') || r.includes('2')) return 146;
    return 147;
  }
  if (r.includes('সহ-সাধারণ সম্পাদক') || r.includes('সহ সাধারণ সম্পাদক')) {
    if (r.includes('১') || r.includes('1')) return 150;
    if (r.includes('২') || r.includes('2')) return 151;
    return 152;
  }

  // 8. Organizational department
  if (r.includes('প্রধান সমন্বয়ক') || r.includes('প্রধান সমন্বয়ক')) return 158;
  if (r.includes('সাংগঠনিক সম্পাদক') || r.includes('সাংগঠনিক')) {
    if (r.includes('প্রতিনিধি')) return 485;
    if (r.includes('সমন্বয়ক') || r.includes('সমন্বয়ক')) return r.includes('সহ') ? 176 : 174;
    if (r.includes('সিনিয়র') || r.includes('সিনিয়র')) return 165;
    if (r.includes('সহ')) return r.includes('১') ? 170 : r.includes('২') ? 171 : 172;
    return 160;
  }
  if (r.includes('বিভাগীয় সমন্বয়ক') || r.includes('বিভাগীয় সমন্বয়ক')) return 177;
  if (r.includes('জেলা সমন্বয়ক') || r.includes('জেলা সমন্বয়ক')) return 178;
  if (r.includes('উপজেলা সমন্বয়ক') || r.includes('উপজেলা সমন্বয়ক')) return 179;
  if (r.includes('সদস্য সংগ্রহ')) return r.includes('সহ') ? 182 : 181;
  if (r.includes('সদস্য কল্যাণ') && !r.includes('প্রবীণ') && !r.includes('প্রবাসী') && !r.includes('আন্তর্জাতিক')) {
    return 183;
  }
  if (r.includes('সদস্য অধিকার')) return 184;
  if (r.includes('সদস্য অভিযোগ')) return 185;

  // 9. Administration & Office
  if (r.includes('দপ্তর')) return r.includes('সহ') ? 193 : 190;
  if (r.includes('প্রশাসনিক')) return r.includes('সহ') ? 196 : 194;
  if (r.includes('পরিকল্পনা') && !r.includes('বাজেট')) return 197;
  if (r.includes('বাস্তবায়ন') || r.includes('বাস্তবায়ন')) return 198;
  if (r.includes('নথি ও সংরক্ষণ')) return 199;
  if (r.includes('কার্যবিবরণী')) return 200;
  if (r.includes('সমন্বয় ও যোগাযোগ') || r.includes('সমন্বয় ও যোগাযোগ')) return 201;

  // 10. Finance & Accounting
  if (r.includes('অর্থ সম্পাদক')) return r.includes('সহ') ? 212 : 210;
  if (r.includes('হিসাবরক্ষণ')) return r.includes('সহ') ? 215 : 213;
  if (r.includes('নিরীক্ষা')) return 216;
  if (r.includes('তহবিল সংগ্রহ')) return 217;
  if (r.includes('বাজেট')) return 218;

  // 11. Law, Discipline & Security
  if (r.includes('আইন')) return r.includes('সহ') ? 225 : 220;
  if (r.includes('শৃঙ্খলা') || r.includes('শঙ্খলা')) return r.includes('সহ') ? 229 : 227;
  if (r.includes('নিরাপত্তা')) return 228;
  if (r.includes('বিরোধ নিষ্পত্তি')) return 230;
  if (r.includes('তদন্ত')) return 231;
  if (r.includes('নৈতিকতা') || r.includes('আচরণবিধি')) return 232;
  if (r.includes('মানবাধিকার')) return r.includes('সহ') ? 235 : 233;

  // 12. Publicity, Media & Technology
  if (r.includes('মিডিয়া') && r.includes('প্রচার')) return r.includes('সহ') ? 242 : 240;
  if (r.includes('প্রচার')) return r.includes('সহ') ? 244 : 243;
  if (r.includes('গণমাধ্যম')) return r.includes('সহ') ? 246 : 245;
  if (r.includes('জনসংযোগ')) return r.includes('সহ') ? 248 : 247;
  if (r.includes('গোপন তথ্য')) return 249;
  if (r.includes('তথ্য') || r.includes('প্রযুক্তি')) return r.includes('সহ') ? 252 : 250;
  if (r.includes('সামাজিক যোগাযোগ')) return 253;
  if (r.includes('ফেসবুক')) return 254;
  if (r.includes('ওয়েবসাইট') || r.includes('ওয়েবসাইট')) return 255;
  if (r.includes('ডিজিটাল কনটেন্ট')) return 256;
  if (r.includes('ফটোগ্রাফি')) return 257;
  if (r.includes('ভিডিও')) return 258;
  if (r.includes('ডিজিটাল আর্কাইভ')) return 259;

  // 13. Education, Literature & Culture
  if (r.includes('শিক্ষা')) return r.includes('সহ') ? 265 : 262;
  if (r.includes('শিশু ও সাহিত্য')) return 268;
  if (r.includes('সাহিত্য')) return r.includes('সহ') ? 269 : 266;
  if (r.includes('সাংস্কৃতিক')) return r.includes('সহ') ? 273 : 270;
  if (r.includes('ক্রীড়া') || r.includes('ক্রীড়া')) return r.includes('সহ') ? 276 : 274;
  if (r.includes('আড্ডা ও বিনোদন')) return 279;
  if (r.includes('বিনোদন')) return 277;
  if (r.includes('অনুষ্ঠান')) return r.includes('সহ') ? 281 : 280;
  if (r.includes('পিকনিক') || r.includes('মিলনমেলা')) return 282;
  if (r.includes('ভ্রমণ') || r.includes('ভ্রমন')) return 283;
  if (r.includes('উৎসব')) return 284;

  // 14. Social Welfare & Health
  if (r.includes('সমাজকল্যাণ') && r.includes('ত্রাণ')) return 293;
  if (r.includes('সমাজকল্যাণ')) return r.includes('সহ') ? 292 : 290;
  if (r.includes('ত্রাণ') || r.includes('দুর্যোগ')) return r.includes('সহ') ? 296 : 294;
  if (r.includes('স্বাস্থ্য')) return r.includes('সহ') ? 302 : 300;
  if (r.includes('রক্তদান')) return 303;
  if (r.includes('পরিবেশ')) return r.includes('সহ') ? 306 : 304;
  if (r.includes('নেশা বিরোধী')) return 308;
  if (r.includes('মানসিক স্বাস্থ্য') || r.includes('কাউন্সেলিং')) return 310;
  if (r.includes('যুব উন্নয়ন') || r.includes('যুব উন্নয়ন') || r.includes('যুব')) return 312;
  if (r.includes('প্রবীণ')) return 314;

  // 15. Special Thematic Roles
  if (r.includes('নারী বিষয়ক') || r.includes('নারী বিষয়ক')) return 320;
  if (r.includes('নারী ও শিশু')) return 322;
  if (r.includes('নারী অধিকার')) return 324;
  if (r.includes('নারী বিরোধী')) return r.includes('সহ') ? 328 : 326;
  if (r.includes('প্রেম বিরোধী')) return 330;
  if (r.includes('বিবাহবিষয়ক') || r.includes('বিবাহ বিষয়ক')) return 332;
  if (r.includes('অবিবাহিত জীবন')) return 334;
  if (r.includes('বন্ধুত্ব ও সম্পর্ক')) return 336;
  if (r.includes('প্রবাসী সদস্য কল্যাণ')) return 338;
  if (r.includes('ব্যবসা উন্নয়ন') || r.includes('ব্যবসা উন্নয়ন')) return 340;
  if (r.includes('উদ্যোক্তা')) return 342;
  if (r.includes('চাকরি') || r.includes('কর্মসংস্থান')) return 344;
  if (r.includes('পেশাজীবী')) return 346;
  if (r.includes('প্রশিক্ষণ') || r.includes('দক্ষতা')) return 348;

  // 16. International
  if (r.includes('আন্তর্জাতিক বিষয়ক') || r.includes('আন্তর্জাতিক বিষয়ক')) {
    return r.includes('সহ') ? 362 : 360;
  }
  if (r.includes('আন্তর্জাতিক যোগাযোগ')) return 364;
  if (r.includes('প্রবাসী সমন্বয়ক') || r.includes('প্রবাসী সমন্বয়ক')) return 366;
  if (r.includes('আন্তর্জাতিক সদস্য কল্যাণ')) return 368;

  // 17. Other special/misc
  if (r.includes('বিশেষ দায়িত্বপ্রাপ্ত') || r.includes('বিশেষ দায়িত্বপ্রাপ্ত')) return 430;
  if (r.includes('বিশেষ সহকারী')) return 435;
  if (r.includes('সহকারী সমন্বয়ক') || r.includes('সহকারী সমন্বয়ক')) return 440;
  if (r.includes('সমন্বয়কারী') || r.includes('সমন্বয়কারী')) {
    return r.includes('সহ') ? 444 : 442;
  }

  // Other secretary roles
  if (r.includes('সম্পাদক')) {
    return r.includes('সহ') ? 460 : 450;
  }

  // Executive members
  if (r.includes('কার্যনির্বাহী')) {
    const m = r.match(/[০-৯0-9]+/);
    const num = m
      ? Number(m[0].replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))))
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
 * Finds the actual Central Committee (কেন্দ্রীয় কমিটি) from the store's committees list.
 */
export function findCentralCommittee(committees: Committee[]): Committee | null {
  const byId = committees.find((c) => c.id === 'com_mxdfuy4i_464a78d3');
  if (byId) return byId;
  return (
    committees.find((c) => {
      const name = normalizeRoleKey(c.name);
      return name.includes('কেন্দ্রীয় কমিটি') || name.includes('কেন্দ্রীয় কমিটি');
    }) || null
  );
}

/**
 * Returns deduplicated role titles from a committee (preserving first seen casing/spelling).
 */
export function extractUniqueCommitteeRoles(committee: Committee | null | undefined): string[] {
  if (!committee?.assignments?.length) return [];
  const seen = new Set<string>();
  const roles: string[] = [];
  for (const a of committee.assignments) {
    const clean = (a.role || '').trim();
    if (!clean) continue;
    const key = normalizeRoleKey(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    roles.push(clean);
  }
  return roles;
}

/**
 * Generates strictly unique roles:
 *   1. Preserves locked/pinned overrides.
 *   2. Draws FIRST from the actual Central Committee's roles (excluding already-used roles in this committee).
 *   3. If there are MORE members than remaining Central Committee roles, seamlessly pulls
 *      the extra unique roles from the extended 12-department master list.
 *   4. Only if all Central + Extended roles are exhausted does it fall back to numbered roles.
 */
export function generateUniqueCommitteeRoles(
  memberIds: string[],
  advisorCount: number,
  lockedRoles: Record<string, string>,
  existingCommitteeRoles: Iterable<string> = [],
  centralCommitteeRoles: Iterable<string> = [],
): Record<string, string> {
  const shuffle = <T,>(list: T[]): T[] => {
    const arr = [...list];
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  const uniqueList = (source: Iterable<string>): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of source) {
      const clean = (raw || '').trim();
      if (!clean) continue;
      const key = normalizeRoleKey(clean);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
    }
    return out;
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

  // Partition Tier 1 (actual Central Committee roles) vs Tier 2 (extended master list)
  const centralUnique = uniqueList(centralCommitteeRoles);
  const centralKeySet = new Set(centralUnique.map((r) => normalizeRoleKey(r)));

  const tier1Advisors = shuffle(
    centralUnique.filter(
      (r) => r.includes('উপদেষ্টা') && !usedRoles.has(normalizeRoleKey(r)),
    ),
  );
  const tier2Advisors = shuffle(
    COMMITTEE_ADVISOR_ROLES.filter((r) => {
      const key = normalizeRoleKey(r);
      return !usedRoles.has(key) && !centralKeySet.has(key);
    }),
  );

  // 3. Assign advisor slots: Central Committee advisors first, then extended master advisors
  const remainingAdvisorSlots = Math.max(
    0,
    Math.min(advisorCount - lockedAdvisorCount, unassigned.length),
  );
  let fallbackAdvisorIdx = 1;
  for (let i = 0; i < remainingAdvisorSlots; i += 1) {
    const id = unassigned.shift()!;
    let role = tier1Advisors.shift();
    if (!role) {
      // Skip any role claimed during this pass
      while (tier2Advisors.length > 0 && usedRoles.has(normalizeRoleKey(tier2Advisors[0]))) {
        tier2Advisors.shift();
      }
      role = tier2Advisors.shift();
    }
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

  // 4. Assign main executive roles: Central Committee FIRST, overflow from extended master pool
  const tier1Main = shuffle(
    centralUnique.filter(
      (r) => !r.includes('উপদেষ্টা') && !usedRoles.has(normalizeRoleKey(r)),
    ),
  );
  const tier2Main = shuffle(
    COMMITTEE_EXECUTIVE_ROLES.filter((r) => {
      const key = normalizeRoleKey(r);
      return !usedRoles.has(key) && !centralKeySet.has(key);
    }),
  );

  let fallbackMemberIdx = 1;
  for (const id of unassigned) {
    while (tier1Main.length > 0 && usedRoles.has(normalizeRoleKey(tier1Main[0]))) {
      tier1Main.shift();
    }
    let role = tier1Main.shift();
    if (!role) {
      while (tier2Main.length > 0 && usedRoles.has(normalizeRoleKey(tier2Main[0]))) {
        tier2Main.shift();
      }
      role = tier2Main.shift();
    }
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
