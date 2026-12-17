import {
  Component,
  lazy,
  startTransition,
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

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    /chunkloaderror|loading chunk|failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module/i.test(
      msg,
    ) ||
    (err instanceof Error && err.name === 'ChunkLoadError')
  );
}

async function importWithRetry<T>(loader: () => Promise<T>): Promise<T> {
  try {
    return await loader();
  } catch (err) {
    // Brief retry first for transient mobile network blips (e.g. Messenger WebView)
    await new Promise((r) => setTimeout(r, 350));
    try {
      return await loader();
    } catch (retryErr) {
      // If a stale deploy changed chunk hashes, clear stale SW/caches and reload once
      if (isChunkLoadError(retryErr) && typeof window !== 'undefined') {
        try {
          const guardKey = 'cksb_chunk_reload_at';
          const lastAt = Number(sessionStorage.getItem(guardKey) || 0);
          if (Date.now() - lastAt > 20_000) {
            sessionStorage.setItem(guardKey, String(Date.now()));
            if (typeof caches !== 'undefined') {
              const keys = await caches.keys().catch(() => []);
              await Promise.all(
                keys
                  .filter((k) => k !== 'cksb-fonts-v1')
                  .map((k) => caches.delete(k).catch(() => false)),
              );
            }
            window.location.reload();
            return await new Promise<T>(() => {});
          }
        } catch {
          // ignore storage/cache errors
        }
      }
      throw retryErr;
    }
  }
}

function lazyNamed<T extends ComponentType<any>>(
  loader: () => Promise<Record<string, unknown>>,
  exportName: string,
) {
  return lazy(() =>
    importWithRetry(loader).then((mod) => ({
      default: mod[exportName] as T,
    })),
  );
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
    void loadMemberDashboardPage();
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

function scrollToTopInstant() {
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

function ScrollResetOnMount({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    scrollToTopInstant();
    const rafId = window.requestAnimationFrame(() => {
      scrollToTopInstant();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, []);
  return <>{children}</>;
}

function RouteLoadingFallback() {
  useLayoutEffect(() => {
    scrollToTopInstant();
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
  { hasError: boolean; prevKey: string }
> {
  state = { hasError: false, prevKey: '' };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  static getDerivedStateFromProps(
    props: { routeKey: string },
    state: { hasError: boolean; prevKey: string },
  ) {
    if (props.routeKey !== state.prevKey) {
      return { hasError: false, prevKey: props.routeKey };
    }
    return null;
  }

  render() {
    if (this.state.hasError) {
      return (
        <section className="py-20">
          <div className="max-w-md mx-auto px-4 text-center space-y-4">
            <h1 className="text-xl font-bold text-slate-900">পৃষ্ঠাটি লোড করা যায়নি</h1>
            <p className="text-sm text-slate-600">
              নেটওয়ার্ক সংযোগ ধীর বা নতুন আপডেটের কারণে পৃষ্ঠাটি খুলতে সমস্যা হয়েছে।
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-5 py-2.5 min-h-[42px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                রিলোড করুন
              </button>
              <button
                type="button"
                onClick={this.props.onGoHome}
                className="px-5 py-2.5 min-h-[42px] text-sm font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                হোমে ফিরুন
              </button>
            </div>
          </div>
        </section>
      );
    }
    return this.props.children;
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
    const warmAllPublicRoutes = () => {
      const loaders = [
        loadMembersPage,
        loadMemberDetailPage,
        loadWriteLetterPage,
        loadLetterSharePage,
        loadBiodataPage,
        loadNoticesPage,
        loadEventsPage,
        loadNewsPage,
        loadPollsPage,
        loadBloodSearchPage,
        loadCommitteesPage,
        loadConstitutionPage,
        loadReferralRankingPage,
        loadNotificationsPage,
        loadDonatePage,
        loadContactPage,
        loadMemberLoginPage,
        loadMemberDashboardPage,
      ];
      let idx = 0;
      const step = () => {
        if (idx >= loaders.length) return;
        const batch = loaders.slice(idx, idx + 3);
        idx += 3;
        batch.forEach((fn) => {
          void fn().catch(() => undefined);
        });
        if (idx < loaders.length) {
          window.setTimeout(step, 180);
        }
      };
      step();
    };
    const timer = window.setTimeout(warmAllPublicRoutes, 450);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (historyDepthRef.current > 0) historyDepthRef.current -= 1;
      startTransition(() => {
        setPath(normalizeCleanPath(window.location.pathname || '/'));
        setSearch(window.location.search || '');
      });
      scrollToTopInstant();
    };
    const onHashFallback = () => {
      const parsed = parseHashRoute(window.location.hash);
      if (parsed) {
        window.history.replaceState(null, '', `${parsed.path}${parsed.search}`);
        startTransition(() => {
          setPath(parsed.path);
          setSearch(parsed.search);
        });
        scrollToTopInstant();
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
    scrollToTopInstant();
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
      scrollToTopInstant();
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    startTransition(() => {
      setPath(normalizedPath);
      setSearch(nextSearch);
    });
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
