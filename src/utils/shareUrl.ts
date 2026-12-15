export const OFFICIAL_SHARE_ORIGIN = 'https://cirokumar.vercel.app';
export const OFFICIAL_SHARE_BASE = `${OFFICIAL_SHARE_ORIGIN}/Share`;

/**
 * Builds the canonical short share URL under https://cirokumar.vercel.app/Share/...
 * Examples:
 * - buildShareUrl('/member/mem_1') -> 'https://cirokumar.vercel.app/Share/member/mem_1'
 * - buildShareUrl('/constitution') -> 'https://cirokumar.vercel.app/Share/constitution'
 * - buildShareUrl('/') -> 'https://cirokumar.vercel.app/Share/'
 */
export function buildShareUrl(path: string, search = ''): string {
  let clean = (path || '/').trim();
  if (!clean.startsWith('/')) {
    clean = `/${clean}`;
  }
  if (/^\/share$/i.test(clean)) {
    clean = '/';
  } else if (/^\/share\//i.test(clean)) {
    clean = clean.slice('/share'.length) || '/';
  }
  if (clean.length > 1 && clean.endsWith('/')) {
    clean = clean.slice(0, -1);
  }
  const cleanSearch = search && search.startsWith('?') ? search : '';
  if (clean === '/') {
    return `${OFFICIAL_SHARE_BASE}/${cleanSearch}`;
  }
  return `${OFFICIAL_SHARE_BASE}${clean}${cleanSearch}`;
}

/**
 * Builds the public write-letter ("চিঠি লিখুন") URL for a member:
 * - Without username: https://cirokumar.vercel.app/letter/mem_1
 * - With username:    https://cirokumar.vercel.app/letter/<username>
 */
export function buildMemberLetterUrl(member: { id: string; username?: string }): string {
  const slug = (member.username || member.id).trim();
  return `${OFFICIAL_SHARE_ORIGIN}/letter/${encodeURIComponent(slug)}`;
}
