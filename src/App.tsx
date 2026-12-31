import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { StoreProvider } from './context/StoreContext';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import {
  NETWORK_FAST_EVENT,
  getNetworkQuality,
  recordNetworkObservation,
} from './utils/networkAdaptive';

declare const __APP_BUILD_ID__: string;

function isStaleChunkDeployError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    /chunkloaderror|loading chunk|failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module/i.test(
      msg,
    ) ||
    (err instanceof Error && err.name === 'ChunkLoadError')
  );
}

async function importWithRetry<T>(loader: () => Promise<T>): Promise<T> {
  const delays = [450, 1200, 2400];
  let lastErr: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const mod = await loader();
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
      recordNetworkObservation(elapsed, true);
      return mod;
    } catch (err) {
      lastErr = err;
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
      recordNetworkObservation(elapsed, false);
      if (attempt < delays.length) {
        await new Promise((r) => setTimeout(r, delays[attempt]));
      }
    }
  }

  // Only clear SW precache and reload if an actual stale deploy hash error occurred while online
  if (
    isStaleChunkDeployError(lastErr) &&
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    navigator.onLine !== false
  ) {
    try {
      const guardKey = 'cksb_chunk_reload_at';
      const lastAt = Number(sessionStorage.getItem(guardKey) || 0);
      if (Date.now() - lastAt > 20_000) {
        // Confirm server actually has a new build before wiping cached chunks on slow networks
        let hasNewBuild = false;
        try {
          const verRes = await fetch(`/api/app-version?t=${Date.now()}`, { cache: 'no-store' });
          if (verRes.ok) {
            const data = (await verRes.json().catch(() => null)) as { buildId?: string } | null;
            const localBuildId = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : 'dev';
            if (
              data?.buildId &&
              data.buildId !== 'dev' &&
              localBuildId !== 'dev' &&
              data.buildId !== localBuildId
            ) {
              hasNewBuild = true;
            }
          }
        } catch {
          hasNewBuild = false;
        }
        if (hasNewBuild) {
          sessionStorage.setItem(guardKey, String(Date.now()));
          if (typeof caches !== 'undefined') {
            const keys = await caches.keys().catch(() => []);
            await Promise.all(
              keys
                .filter(
                  (k) =>
                    k !== 'cksb-fonts-v1' &&
                    k !== 'cksb-media-cache-v3' &&
                    k !== 'cksb-public-api-v1' &&
                    !k.startsWith('google-fonts-'),
                )
                .map((k) => caches.delete(k).catch(() => false)),
            );
          }
          window.location.reload();
          return await new Promise<T>(() => {});
        }
      }
    } catch {
      // ignore storage/cache errors
    }
  }
  throw lastErr;
}

function lazyNamed<T extends ComponentType<any>>(
  loader: () => Promise<Record<string, unknown>>,
  exportName: string,
): ComponentType<React.ComponentProps<T>> {
  const makeLazy = () =>
    lazy(() =>
      importWithRetry(loader)
        .then((mod) => ({
          default: mod[exportName] as T,
        }))
        .catch((err) => {
          // Reset LazyComp so retrying or revisiting fetches fresh instead of re-throwing cached rejection
          LazyComp = makeLazy();
          throw err;
        }),
    );

  let LazyComp = makeLazy();

  return function RetryableLazyRoute(props: React.ComponentProps<T>) {
    return <LazyComp {...props} />;
  };
}

const loadMembersPage = () => import('./pages/MembersPage');
const loadMemberDetailPage = () => import('./pages/MemberDetailPage');
const loadBiodataPage = () => import('./pages/BiodataPage');
const loadCommitteesPage = () => import('./pages/CommitteesPage');
const loadEventsPage = () => import('./pages/EventsPage');
const loadNoticesPage = () => import('./pages/NoticesPage');
const loadNewsPage = () => import('./pages/NewsPage');
const loadNotificationsPage = () => import('./pages/NotificationsPage');
const loadPollsPage = () => import('./pages/PollsPage');
const loadDonatePage = () => import('./pages/DonatePage');
const loadContactPage = () => import('./pages/ContactPage');
const loadBloodSearchPage = () => import('./pages/BloodSearchPage');
const loadConstitutionPage = () => import('./pages/ConstitutionPage');
const loadMemberLoginPage = () => import('./pages/MemberLoginPage');
const loadLetterSharePage = () => import('./pages/LetterSharePage');
const loadWriteLetterPage = () => import('./pages/WriteLetterPage');
const loadNotFoundPage = () => import('./pages/NotFoundPage');
const loadAdminLoginPage = () => import('./pages/AdminLoginPage');
const loadAdminDashboardPage = () => import('./pages/AdminDashboardPage');
const loadMemberDashboardPage = () => import('./pages/MemberDashboardPage');
const loadReferralRankingPage = () => import('./pages/ReferralRankingPage');
const loadPhotocardPage = () => import('./pages/PhotocardPage');
const loadStudioPage = () => import('./pages/StudioPage');
const loadGuidelinesPage = () => import('./pages/GuidelinesPage');

const MembersPage = lazyNamed<typeof import('./pages/MembersPage').MembersPage>(
  loadMembersPage,
  'MembersPage',
);
const MemberDetailPage = lazyNamed<typeof import('./pages/MemberDetailPage').MemberDetailPage>(
  loadMemberDetailPage,
  'MemberDetailPage',
);
const BiodataPage = lazyNamed<typeof import('./pages/BiodataPage').BiodataPage>(
  loadBiodataPage,
  'BiodataPage',
);
const CommitteesPage = lazyNamed<typeof import('./pages/CommitteesPage').CommitteesPage>(
  loadCommitteesPage,
  'CommitteesPage',
);
const CommitteeDetailPage = lazyNamed<
  typeof import('./pages/CommitteesPage').CommitteeDetailPage
>(loadCommitteesPage, 'CommitteeDetailPage');
const EventsPage = lazyNamed<typeof import('./pages/EventsPage').EventsPage>(
  loadEventsPage,
  'EventsPage',
);
const NoticesPage = lazyNamed<typeof import('./pages/NoticesPage').NoticesPage>(
  loadNoticesPage,
  'NoticesPage',
);
const NewsPage = lazyNamed<typeof import('./pages/NewsPage').NewsPage>(loadNewsPage, 'NewsPage');
const NotificationsPage = lazyNamed<
  typeof import('./pages/NotificationsPage').NotificationsPage
>(loadNotificationsPage, 'NotificationsPage');
const PollsPage = lazyNamed<typeof import('./pages/PollsPage').PollsPage>(
  loadPollsPage,
  'PollsPage',
);
const DonatePage = lazyNamed<typeof import('./pages/DonatePage').DonatePage>(
  loadDonatePage,
  'DonatePage',
);
const ContactPage = lazyNamed<typeof import('./pages/ContactPage').ContactPage>(
  loadContactPage,
  'ContactPage',
);
const BloodSearchPage = lazyNamed<typeof import('./pages/BloodSearchPage').BloodSearchPage>(
  loadBloodSearchPage,
  'BloodSearchPage',
);
const ConstitutionPage = lazyNamed<typeof import('./pages/ConstitutionPage').ConstitutionPage>(
  loadConstitutionPage,
  'ConstitutionPage',
);
const MemberLoginPage = lazyNamed<typeof import('./pages/MemberLoginPage').MemberLoginPage>(
  loadMemberLoginPage,
  'MemberLoginPage',
);
const LetterSharePage = lazyNamed<typeof import('./pages/LetterSharePage').LetterSharePage>(
  loadLetterSharePage,
  'LetterSharePage',
);
const WriteLetterPage = lazyNamed<typeof import('./pages/WriteLetterPage').WriteLetterPage>(
  loadWriteLetterPage,
  'WriteLetterPage',
);
const NotFoundPage = lazyNamed<typeof import('./pages/NotFoundPage').NotFoundPage>(
  loadNotFoundPage,
  'NotFoundPage',
);
const AdminLoginPage = lazyNamed<typeof import('./pages/AdminLoginPage').AdminLoginPage>(
  loadAdminLoginPage,
  'AdminLoginPage',
);
const AdminDashboardPage = lazyNamed<
  typeof import('./pages/AdminDashboardPage').AdminDashboardPage
>(loadAdminDashboardPage, 'AdminDashboardPage');
const MemberDashboardPage = lazyNamed<
  typeof import('./pages/MemberDashboardPage').MemberDashboardPage
>(loadMemberDashboardPage, 'MemberDashboardPage');
const ReferralRankingPage = lazyNamed<
  typeof import('./pages/ReferralRankingPage').ReferralRankingPage
>(loadReferralRankingPage, 'ReferralRankingPage');
const PhotocardPage = lazyNamed<typeof import('./pages/PhotocardPage').PhotocardPage>(
  loadPhotocardPage,
  'PhotocardPage',
);
const StudioPage = lazyNamed<typeof import('./pages/StudioPage').StudioPage>(
  loadStudioPage,
  'StudioPage',
);
const GuidelinesPage = lazyNamed<typeof import('./pages/GuidelinesPage').GuidelinesPage>(
  loadGuidelinesPage,
  'GuidelinesPage',
);

const prefetchedPaths = new Set<string>();

export function preloadRoute(rawPath: string) {
  const path = normalizeCleanPath(rawPath).toLowerCase();
  if (path === '/' || prefetchedPaths.has(path)) return;
  prefetchedPaths.add(path);
  if (path === '/members' || path === '/member') void loadMembersPage();
  else if (path.startsWith('/member/dashboard') || path === '/dashboard') {
    void loadMemberDashboardPage();
  } else if (path.startsWith('/member/login') || path === '/login') {
    void loadMemberLoginPage();
  } else if (path.startsWith('/member/')) void loadMemberDetailPage();
  else if (path.startsWith('/letter/mltr_')) void loadLetterSharePage();
  else if (path.startsWith('/letter/')) void loadWriteLetterPage();
  else if (path === '/biodata' || path === '/register' || path === '/join') void loadBiodataPage();
  else if (
    path === '/committees' ||
    path === '/committee' ||
    path.startsWith('/committee/')
  ) {
    void loadCommitteesPage();
  } else if (path === '/events' || path === '/event' || path.startsWith('/events/')) {
    void loadEventsPage();
  } else if (path === '/notices' || path === '/notice' || path.startsWith('/notices/')) {
    void loadNoticesPage();
  } else if (path === '/news' || path.startsWith('/news/')) void loadNewsPage();
  else if (path === '/polls') void loadPollsPage();
  else if (path === '/notifications') void loadNotificationsPage();
  else if (path === '/donate') void loadDonatePage();
  else if (path === '/contact') void loadContactPage();
  else if (path === '/blood-search') void loadBloodSearchPage();
  else if (
    path === '/studio' ||
    path === '/photocard' ||
    path === '/photocard-maker' ||
    path === '/quote-poster' ||
    path === '/poster'
  ) {
    void loadStudioPage();
  }
  else if (path === '/guidelines' || path === '/guide' || path === '/guides') void loadGuidelinesPage();
  else if (path === '/constitution') void loadConstitutionPage();
  else if (
    path === '/referral-ranking' ||
    path === '/referral' ||
    path === '/ranking' ||
    path === '/invite'
  ) {
    void loadReferralRankingPage();
  } else if (path === '/admin/login') void loadAdminLoginPage();
  else if (path === '/admin') void loadAdminDashboardPage();
}

function scrollToTopInstant(blurActive = false) {
  if (typeof window === 'undefined') return;
  if (blurActive) {
    try {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement
      ) {
        active.blur();
      }
    } catch {
      // ignore blur failures
    }
  }
  try {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  } catch {
    try {
      window.scrollTo(0, 0);
    } catch {
      // ignore
    }
  }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  if (document.scrollingElement) {
    document.scrollingElement.scrollTop = 0;
  }
}

function ScrollResetOnMount({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    let cancelled = false;
    const cancel = () => {
      cancelled = true;
    };
    const onScrollKey = (e: KeyboardEvent) => {
      if (
        e.key === 'ArrowDown' ||
        e.key === 'ArrowUp' ||
        e.key === 'PageDown' ||
        e.key === 'PageUp' ||
        e.key === 'End' ||
        e.key === ' '
      ) {
        cancelled = true;
      }
    };

    const forceTop = () => {
      if (!cancelled) scrollToTopInstant();
    };

    // Initial synchronous reset before paint
    scrollToTopInstant(true);

    // Follow-up resets across lazy layout/font/image settle ticks unless user actually scrolls
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      forceTop();
      raf2 = window.requestAnimationFrame(forceTop);
    });
    const timers = [60, 160, 320, 550].map((ms) => window.setTimeout(forceTop, ms));

    window.addEventListener('wheel', cancel, { passive: true, once: true });
    window.addEventListener('touchmove', cancel, { passive: true, once: true });
    window.addEventListener('keydown', onScrollKey, { passive: true });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      timers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchmove', cancel);
      window.removeEventListener('keydown', onScrollKey);
    };
  }, []);
  return <>{children}</>;
}

function RouteLoadingFallback() {
  useLayoutEffect(() => {
    scrollToTopInstant(true);
  }, []);
  return (
    <div className="min-h-[60vh] bg-slate-50/50" aria-busy="true">
      <div className="h-1 w-full bg-slate-100 overflow-hidden">
        <div className="h-full w-2/5 bg-blue-700 animate-pulse" />
      </div>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-16 text-center space-y-3">
        <div className="w-8 h-8 border-2 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-sm font-medium text-slate-600">পৃষ্ঠা লোড হচ্ছে...</p>
      </div>
    </div>
  );
}

class RouteErrorBoundary extends Component<
  { routeKey: string; onGoHome: () => void; children: ReactNode },
  { hasError: boolean; prevKey: string; errorHint: string; retryNonce: number }
> {
  state = { hasError: false, prevKey: '', errorHint: '', retryNonce: 0 };

  static getDerivedStateFromError(error: unknown) {
    const msg = error instanceof Error ? error.message : String(error || '');
    return { hasError: true, errorHint: msg.slice(0, 140) };
  }

  static getDerivedStateFromProps(
    props: { routeKey: string },
    state: { hasError: boolean; prevKey: string },
  ) {
    if (props.routeKey !== state.prevKey) {
      return { hasError: false, prevKey: props.routeKey, errorHint: '' };
    }
    return null;
  }

  private handleInPlaceRetry = () => {
    this.setState((prev) => ({
      hasError: false,
      errorHint: '',
      retryNonce: prev.retryNonce + 1,
    }));
  };

  private handleCleanReload = async () => {
    try {
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys().catch(() => []);
        await Promise.all(
          keys
            .filter((k) => k !== 'cksb-fonts-v1')
            .map((k) => caches.delete(k).catch(() => false)),
        );
      }
    } catch {
      // ignore cache cleanup failures
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <section className="py-20">
          <div className="max-w-md mx-auto px-4 text-center space-y-4">
            <h1 className="text-xl font-bold text-slate-900">পৃষ্ঠাটি লোড করা যায়নি</h1>
            <p className="text-sm text-slate-600">
              নেটওয়ার্ক সংযোগ ধীর বা নতুন আপডেটের কারণে পৃষ্ঠাটি খুলতে সমস্যা হয়েছে।
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={this.handleInPlaceRetry}
                className="px-5 py-2.5 min-h-[42px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                আবার চেষ্টা করুন
              </button>
              <button
                type="button"
                onClick={() => void this.handleCleanReload()}
                className="px-4 py-2.5 min-h-[42px] text-sm font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                রিলোড করুন
              </button>
              <button
                type="button"
                onClick={this.props.onGoHome}
                className="px-4 py-2.5 min-h-[42px] text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                হোমে ফিরুন
              </button>
            </div>
            {this.state.errorHint ? (
              <p className="text-[11px] text-slate-400 break-words pt-1" dir="ltr">
                {this.state.errorHint}
              </p>
            ) : null}
          </div>
        </section>
      );
    }
    return <div key={this.state.retryNonce}>{this.props.children}</div>;
  }
}

function normalizeCleanPath(rawPath: string): string {
  let candidate = (rawPath || '/').trim();
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      candidate = parsed.pathname || '/';
    } catch {
      // keep raw
    }
  }
  const withoutQuery = candidate.split('?')[0].split('#')[0].trim();
  let withSlash = (withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`).replace(
    /\/{2,}/g,
    '/',
  );
  if (/^\/index\.html$/i.test(withSlash) || /^\/home$/i.test(withSlash)) {
    return '/';
  }
  if (/^\/share$/i.test(withSlash) || /^\/share\/index\.html$/i.test(withSlash)) {
    return '/';
  }
  if (/^\/share\//i.test(withSlash)) {
    withSlash = withSlash.slice('/share'.length) || '/';
  }
  if (withSlash.length > 1 && withSlash.endsWith('/')) {
    return withSlash.slice(0, -1);
  }
  return withSlash;
}

function parseHashRoute(hash: string): { path: string; search: string } | null {
  if (!hash || !hash.startsWith('#/')) return null;
  const raw = hash.slice(1);
  const qIdx = raw.indexOf('?');
  return {
    path: normalizeCleanPath(raw),
    search: qIdx >= 0 ? raw.slice(qIdx) : '',
  };
}

function resolveInitialState(): { path: string; search: string } {
  const hashParsed = parseHashRoute(window.location.hash);
  if (hashParsed) {
    window.history.replaceState(null, '', `${hashParsed.path}${hashParsed.search}`);
    return hashParsed;
  }
  const rawPathname = window.location.pathname || '/';
  const clean = normalizeCleanPath(rawPathname);
  const search = window.location.search || '';
  if (/^\/share(?:\/|$)/i.test(rawPathname) || /^\/index\.html$/i.test(rawPathname)) {
    window.history.replaceState(null, '', `${clean}${search}`);
  }
  return { path: clean, search };
}

function getTitleForPath(path: string): string {
  const brand = 'চিরকুমার সংঘ বাংলাদেশ';
  const lower = path.toLowerCase();
  if (lower === '/') return `${brand} — অফিসিয়াল পোর্টাল`;
  if (lower === '/members' || lower === '/member' || lower === '/letter') {
    return `সদস্য প্রোফাইল — ${brand}`;
  }
  if (lower === '/member/login' || lower === '/login') return `সদস্য লগইন — ${brand}`;
  if (lower === '/member/dashboard' || lower === '/dashboard') return `সদস্য ড্যাশবোর্ড — ${brand}`;
  if (lower.startsWith('/member/')) return `সদস্য প্রোফাইল — ${brand}`;
  if (lower.startsWith('/letter/mltr_')) return `চিঠি ও উত্তর — ${brand}`;
  if (lower.startsWith('/letter/')) return `চিঠি লিখুন — ${brand}`;
  if (lower === '/biodata' || lower === '/register' || lower === '/join') {
    return `বায়োডাটা জমা দিন — ${brand}`;
  }
  if (lower === '/committees' || lower === '/committee' || lower.startsWith('/committee/')) {
    return `কমিটি — ${brand}`;
  }
  if (lower === '/events' || lower === '/event' || lower.startsWith('/events/')) {
    return `ইভেন্ট ও সভা — ${brand}`;
  }
  if (lower === '/notices' || lower === '/notice' || lower.startsWith('/notices/')) {
    return `নোটিশ বোর্ড — ${brand}`;
  }
  if (lower === '/news' || lower.startsWith('/news/')) return `নিউজ — ${brand}`;
  if (lower === '/polls') return `ভোট ও মতামত — ${brand}`;
  if (lower === '/notifications') return `বিজ্ঞপ্তি — ${brand}`;
  if (lower === '/donate') return `ডোনেট ও সহযোগিতা — ${brand}`;
  if (lower === '/contact') return `যোগাযোগ — ${brand}`;
  if (lower === '/blood-search') return `জরুরি রক্ত সন্ধান — ${brand}`;
  if (lower === '/studio') return `ডিজাইন স্টুডিও — ${brand}`;
  if (lower === '/quote-poster' || lower === '/poster') return `উক্তির পোস্টার বানান — ${brand}`;
  if (lower === '/photocard' || lower === '/photocard-maker') return `ফটোকার্ড বানান — ${brand}`;
  if (lower === '/guidelines' || lower === '/guide' || lower === '/guides') {
    return `গাইডলাইন ও ভিডিও টিউটোরিয়াল — ${brand}`;
  }
  if (lower === '/constitution') return `গঠনতন্ত্র — ${brand}`;
  if (
    lower === '/referral-ranking' ||
    lower === '/referral' ||
    lower === '/ranking' ||
    lower === '/invite'
  ) {
    return `রেফারেন্স মেম্বার র‍্যাংকিং — ${brand}`;
  }
  if (lower.startsWith('/admin')) return `এডমিন প্যানেল — ${brand}`;
  return brand;
}

function AppRoutes() {
  const [initial] = useState(resolveInitialState);
  const [path, setPath] = useState<string>(initial.path);
  const [search, setSearch] = useState<string>(initial.search);
  const historyDepthRef = useRef(0);

  useEffect(() => {
    // When network is FAST in production, sequentially pre-cache all public route bundles one-by-one
    // into Workbox CacheStorage so subsequent visits on slow/offline networks open straight from cache (< 0.5s).
    // Automatically resumes when network transitions from slow -> fast.
    if (import.meta.env.DEV) return;

    let cancelled = false;
    let warming = false;
    const warmedLoaders = new Set<() => Promise<unknown>>();
    const allPublicLoaders: Array<() => Promise<unknown>> = [
      loadMembersPage,
      loadNoticesPage,
      loadEventsPage,
      loadNewsPage,
      loadMemberLoginPage,
      loadMemberDashboardPage,
      loadBiodataPage,
      loadBloodSearchPage,
      loadCommitteesPage,
      loadPollsPage,
      loadReferralRankingPage,
      loadMemberDetailPage,
      loadWriteLetterPage,
      loadLetterSharePage,
      loadNotificationsPage,
      loadDonatePage,
      loadContactPage,
      loadConstitutionPage,
      loadGuidelinesPage,
    ];

    const warmRoutesWhenFast = async () => {
      if (cancelled || warming || getNetworkQuality() !== 'fast') return;
      warming = true;
      try {
        for (const fn of allPublicLoaders) {
          if (cancelled || getNetworkQuality() !== 'fast') return;
          if (warmedLoaders.has(fn)) continue;
          const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
          try {
            await fn();
            warmedLoaders.add(fn);
            recordNetworkObservation(
              (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt,
              true,
            );
          } catch {
            return;
          }
          await new Promise((r) => window.setTimeout(r, 260));
        }
      } finally {
        warming = false;
      }
    };

    const timer = window.setTimeout(() => {
      void warmRoutesWhenFast();
    }, 1800);

    const onFastRecovery = () => {
      void warmRoutesWhenFast();
    };
    window.addEventListener(NETWORK_FAST_EVENT, onFastRecovery);
    window.addEventListener('online', onFastRecovery);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener(NETWORK_FAST_EVENT, onFastRecovery);
      window.removeEventListener('online', onFastRecovery);
    };
  }, []);

  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    scrollToTopInstant();
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (historyDepthRef.current > 0) historyDepthRef.current -= 1;
      setPath(normalizeCleanPath(window.location.pathname || '/'));
      setSearch(window.location.search || '');
      scrollToTopInstant(true);
    };
    const onHashFallback = () => {
      const parsed = parseHashRoute(window.location.hash);
      if (parsed) {
        window.history.replaceState(null, '', `${parsed.path}${parsed.search}`);
        setPath(parsed.path);
        setSearch(parsed.search);
        scrollToTopInstant(true);
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onHashFallback);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onHashFallback);
    };
  }, []);

  useEffect(() => {
    document.title = getTitleForPath(path);
  }, [path]);

  useLayoutEffect(() => {
    scrollToTopInstant(true);
  }, [path, search]);

  const navigate = useCallback((nextPath: string) => {
    let rawInput = (nextPath || '/').trim();
    if (/^https?:\/\//i.test(rawInput)) {
      try {
        const parsed = new URL(rawInput);
        if (parsed.origin === window.location.origin || /cirokumar\.vercel\.app$/i.test(parsed.hostname)) {
          rawInput = `${parsed.pathname}${parsed.search}`;
        }
      } catch {
        // ignore invalid URL
      }
    }
    const qIdx = rawInput.indexOf('?');
    const normalizedPath = normalizeCleanPath(rawInput);
    const nextSearch = qIdx >= 0 ? rawInput.slice(qIdx).split('#')[0] : '';
    const nextFullUrl = `${normalizedPath}${nextSearch}`;
    const currentFullUrl = `${normalizeCleanPath(window.location.pathname || '/')}${window.location.search || ''}`;

    if (currentFullUrl !== nextFullUrl) {
      historyDepthRef.current += 1;
      window.history.pushState(null, '', nextFullUrl);
    }
    scrollToTopInstant(true);
    setPath(normalizedPath);
    setSearch(nextSearch);
  }, []);

  const goBack = useCallback(() => {
    if (historyDepthRef.current > 0) {
      window.history.back();
      return;
    }
    try {
      if (document.referrer && new URL(document.referrer).origin === window.location.origin) {
        window.history.back();
        return;
      }
    } catch {
      // ignore invalid referrer
    }
    navigate('/');
  }, [navigate]);

  const renderPage = () => {
    const lower = path.toLowerCase();
    if (lower === '/') return <HomePage navigate={navigate} />;
    if (lower === '/members' || lower === '/member' || lower === '/letter') {
      return <MembersPage navigate={navigate} locationSearch={search} />;
    }
    if (lower === '/member/login' || lower === '/login') {
      return <MemberLoginPage navigate={navigate} />;
    }
    if (lower === '/member/dashboard' || lower === '/dashboard') {
      return <MemberDashboardPage navigate={navigate} />;
    }
    if (lower.startsWith('/member/')) {
      const id = decodeURIComponent(path.slice('/member/'.length));
      return <MemberDetailPage memberId={id} navigate={navigate} />;
    }
    if (lower.startsWith('/letter/')) {
      const id = decodeURIComponent(path.slice('/letter/'.length));
      if (id.toLowerCase().startsWith('mltr_')) {
        return <LetterSharePage letterId={id} navigate={navigate} />;
      }
      return <WriteLetterPage memberRef={id} navigate={navigate} />;
    }
    if (lower === '/biodata' || lower === '/register' || lower === '/join') {
      return <BiodataPage navigate={navigate} />;
    }
    if (lower === '/committees' || lower === '/committee') {
      return <CommitteesPage navigate={navigate} />;
    }
    if (lower.startsWith('/committee/')) {
      const id = decodeURIComponent(path.slice('/committee/'.length));
      return <CommitteeDetailPage committeeId={id} navigate={navigate} />;
    }
    if (lower === '/events' || lower === '/event') return <EventsPage navigate={navigate} />;
    if (lower.startsWith('/events/')) {
      const id = decodeURIComponent(path.slice('/events/'.length));
      return <EventsPage selectedEventId={id} navigate={navigate} />;
    }
    if (lower.startsWith('/event/')) {
      const id = decodeURIComponent(path.slice('/event/'.length));
      return <EventsPage selectedEventId={id} navigate={navigate} />;
    }
    if (lower === '/notices' || lower === '/notice') return <NoticesPage navigate={navigate} />;
    if (lower.startsWith('/notices/')) {
      const id = decodeURIComponent(path.slice('/notices/'.length));
      return <NoticesPage selectedNoticeId={id} navigate={navigate} />;
    }
    if (lower.startsWith('/notice/')) {
      const id = decodeURIComponent(path.slice('/notice/'.length));
      return <NoticesPage selectedNoticeId={id} navigate={navigate} />;
    }
    if (lower === '/news') return <NewsPage navigate={navigate} />;
    if (lower.startsWith('/news/')) {
      const id = decodeURIComponent(path.slice('/news/'.length));
      return <NewsPage selectedNewsId={id} navigate={navigate} />;
    }
    if (lower === '/polls') return <PollsPage navigate={navigate} />;
    if (lower === '/notifications') return <NotificationsPage navigate={navigate} />;
    if (lower === '/donate') return <DonatePage />;
    if (lower === '/contact') return <ContactPage />;
    if (lower === '/blood-search') return <BloodSearchPage navigate={navigate} />;
    if (lower === '/studio') {
      return <StudioPage navigate={navigate} initialTab="photocard" />;
    }
    if (lower === '/quote-poster' || lower === '/poster') {
      return <StudioPage navigate={navigate} initialTab="quote" />;
    }
    if (lower === '/photocard' || lower === '/photocard-maker') {
      return <StudioPage navigate={navigate} initialTab="photocard" />;
    }
    if (lower === '/guidelines' || lower === '/guide' || lower === '/guides') {
      return <GuidelinesPage navigate={navigate} />;
    }
    if (lower === '/constitution') return <ConstitutionPage />;
    if (
      lower === '/referral-ranking' ||
      lower === '/referral' ||
      lower === '/ranking' ||
      lower === '/invite'
    ) {
      if (lower === '/invite' && /(?:\?|&)(?:ref|invite)=/i.test(search)) {
        return <BiodataPage navigate={navigate} />;
      }
      return <ReferralRankingPage navigate={navigate} />;
    }
    if (lower === '/admin/login') return <AdminLoginPage navigate={navigate} />;
    if (lower === '/admin') return <AdminDashboardPage navigate={navigate} />;
    return <NotFoundPage navigate={navigate} />;
  };

  return (
    <Layout currentPath={path} navigate={navigate} onGoBack={goBack}>
      <RouteErrorBoundary routeKey={`${path}${search}`} onGoHome={() => navigate('/')}>
        <Suspense fallback={<RouteLoadingFallback />}>
          <ScrollResetOnMount key={`${path}${search}`}>{renderPage()}</ScrollResetOnMount>
        </Suspense>
      </RouteErrorBoundary>
    </Layout>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <AppRoutes />
    </StoreProvider>
  );
}
