import { lazy, startTransition, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { StoreProvider } from './context/StoreContext';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';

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

const MembersPage = lazy(() => loadMembersPage().then((m) => ({ default: m.MembersPage })));
const MemberDetailPage = lazy(() =>
  loadMemberDetailPage().then((m) => ({ default: m.MemberDetailPage })),
);
const BiodataPage = lazy(() => loadBiodataPage().then((m) => ({ default: m.BiodataPage })));
const CommitteesPage = lazy(() =>
  loadCommitteesPage().then((m) => ({ default: m.CommitteesPage })),
);
const CommitteeDetailPage = lazy(() =>
  loadCommitteesPage().then((m) => ({ default: m.CommitteeDetailPage })),
);
const EventsPage = lazy(() => loadEventsPage().then((m) => ({ default: m.EventsPage })));
const NoticesPage = lazy(() => loadNoticesPage().then((m) => ({ default: m.NoticesPage })));
const NewsPage = lazy(() => loadNewsPage().then((m) => ({ default: m.NewsPage })));
const NotificationsPage = lazy(() =>
  loadNotificationsPage().then((m) => ({ default: m.NotificationsPage })),
);
const PollsPage = lazy(() => loadPollsPage().then((m) => ({ default: m.PollsPage })));
const DonatePage = lazy(() => loadDonatePage().then((m) => ({ default: m.DonatePage })));
const ContactPage = lazy(() => loadContactPage().then((m) => ({ default: m.ContactPage })));
const BloodSearchPage = lazy(() =>
  loadBloodSearchPage().then((m) => ({ default: m.BloodSearchPage })),
);
const ConstitutionPage = lazy(() =>
  loadConstitutionPage().then((m) => ({ default: m.ConstitutionPage })),
);
const MemberLoginPage = lazy(() =>
  loadMemberLoginPage().then((m) => ({ default: m.MemberLoginPage })),
);
const LetterSharePage = lazy(() =>
  loadLetterSharePage().then((m) => ({ default: m.LetterSharePage })),
);
const WriteLetterPage = lazy(() =>
  loadWriteLetterPage().then((m) => ({ default: m.WriteLetterPage })),
);
const NotFoundPage = lazy(() => loadNotFoundPage().then((m) => ({ default: m.NotFoundPage })));

const AdminLoginPage = lazy(() =>
  loadAdminLoginPage().then((m) => ({ default: m.AdminLoginPage })),
);
const AdminDashboardPage = lazy(() =>
  loadAdminDashboardPage().then((m) => ({ default: m.AdminDashboardPage })),
);
const MemberDashboardPage = lazy(() =>
  loadMemberDashboardPage().then((m) => ({ default: m.MemberDashboardPage })),
);
const ReferralRankingPage = lazy(() =>
  loadReferralRankingPage().then((m) => ({ default: m.ReferralRankingPage })),
);

const prefetchedPaths = new Set<string>();

export function preloadRoute(rawPath: string) {
  const path = normalizeCleanPath(rawPath);
  if (path === '/' || prefetchedPaths.has(path)) return;
  prefetchedPaths.add(path);
  if (path === '/members') void loadMembersPage();
  else if (path.startsWith('/member/dashboard')) void loadMemberDashboardPage();
  else if (path.startsWith('/member/login')) {
    void loadMemberLoginPage();
    void loadMemberDashboardPage();
  } else if (path.startsWith('/member/')) void loadMemberDetailPage();
  else if (path.startsWith('/letter/mltr_')) void loadLetterSharePage();
  else if (path.startsWith('/letter/')) void loadWriteLetterPage();
  else if (path === '/biodata') void loadBiodataPage();
  else if (path === '/committees' || path.startsWith('/committee/')) void loadCommitteesPage();
  else if (path === '/events' || path.startsWith('/events/')) void loadEventsPage();
  else if (path === '/notices' || path.startsWith('/notices/')) void loadNoticesPage();
  else if (path === '/news' || path.startsWith('/news/')) void loadNewsPage();
  else if (path === '/polls') void loadPollsPage();
  else if (path === '/notifications') void loadNotificationsPage();
  else if (path === '/donate') void loadDonatePage();
  else if (path === '/contact') void loadContactPage();
  else if (path === '/blood-search') void loadBloodSearchPage();
  else if (path === '/constitution') void loadConstitutionPage();
  else if (path === '/referral-ranking') void loadReferralRankingPage();
  else if (path === '/admin/login') void loadAdminLoginPage();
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
    <div className="min-h-[60vh] bg-slate-50/40" aria-busy="true">
      <div className="h-0.5 w-full bg-slate-100 overflow-hidden">
        <div className="h-full w-1/3 bg-blue-700 animate-pulse" />
      </div>
    </div>
  );
}

function normalizeCleanPath(rawPath: string): string {
  const withoutQuery = (rawPath || '/').split('?')[0].trim();
  let withSlash = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
  if (/^\/share$/i.test(withSlash)) {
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

function resolveInitialCleanPath(): string {
  const hash = window.location.hash;
  if (hash && hash.startsWith('#/')) {
    const clean = normalizeCleanPath(hash.slice(1));
    window.history.replaceState(null, '', clean);
    return clean;
  }
  const rawPathname = window.location.pathname || '/';
  const clean = normalizeCleanPath(rawPathname);
  if (/^\/share(?:\/|$)/i.test(rawPathname)) {
    window.history.replaceState(null, '', `${clean}${window.location.search || ''}`);
  }
  return clean;
}

function getTitleForPath(path: string): string {
  const brand = 'চিরকুমার সংঘ বাংলাদেশ';
  if (path === '/') return `${brand} — অফিসিয়াল পোর্টাল`;
  if (path === '/members') return `সদস্য প্রোফাইল — ${brand}`;
  if (path === '/member/login') return `সদস্য লগইন — ${brand}`;
  if (path === '/member/dashboard') return `সদস্য ড্যাশবোর্ড — ${brand}`;
  if (path.startsWith('/member/')) return `সদস্য প্রোফাইল — ${brand}`;
  if (path.startsWith('/letter/mltr_')) return `চিঠি ও উত্তর — ${brand}`;
  if (path.startsWith('/letter/')) return `চিঠি লিখুন — ${brand}`;
  if (path === '/biodata') return `বায়োডাটা জমা দিন — ${brand}`;
  if (path === '/committees' || path.startsWith('/committee/')) return `কমিটি — ${brand}`;
  if (path === '/events' || path.startsWith('/events/')) return `ইভেন্ট ও সভা — ${brand}`;
  if (path === '/notices' || path.startsWith('/notices/')) return `নোটিশ বোর্ড — ${brand}`;
  if (path === '/news' || path.startsWith('/news/')) return `নিউজ — ${brand}`;
  if (path === '/polls') return `ভোট ও মতামত — ${brand}`;
  if (path === '/notifications') return `বিজ্ঞপ্তি — ${brand}`;
  if (path === '/donate') return `ডোনেট ও সহযোগিতা — ${brand}`;
  if (path === '/contact') return `যোগাযোগ — ${brand}`;
  if (path === '/blood-search') return `জরুরি রক্ত সন্ধান — ${brand}`;
  if (path === '/constitution') return `গঠনতন্ত্র — ${brand}`;
  if (path === '/referral-ranking') return `রেফারেন্স মেম্বার র‍্যাংকিং — ${brand}`;
  if (path.startsWith('/admin')) return `এডমিন প্যানেল — ${brand}`;
  return brand;
}

function AppRoutes() {
  const [path, setPath] = useState<string>(resolveInitialCleanPath);
  const [search, setSearch] = useState<string>(() => window.location.search || '');
  const historyDepthRef = useRef(0);

  useEffect(() => {
    const warmPortalChunks = () => {
      preloadRoute('/member/dashboard');
    };
    const timer = window.setTimeout(warmPortalChunks, 2500);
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
      if (window.location.hash && window.location.hash.startsWith('#/')) {
        const clean = normalizeCleanPath(window.location.hash.slice(1));
        window.history.replaceState(null, '', clean);
        startTransition(() => {
          setPath(clean);
          setSearch('');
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
    const qIdx = nextPath.indexOf('?');
    const normalizedPath = normalizeCleanPath(nextPath);
    const nextSearch = qIdx >= 0 ? nextPath.slice(qIdx) : '';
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
    if (path === '/') return <HomePage navigate={navigate} />;
    if (path === '/members') return <MembersPage navigate={navigate} locationSearch={search} />;
    if (path === '/member/login') return <MemberLoginPage navigate={navigate} />;
    if (path === '/member/dashboard') return <MemberDashboardPage navigate={navigate} />;
    if (path.startsWith('/member/')) {
      const id = decodeURIComponent(path.slice('/member/'.length));
      return <MemberDetailPage memberId={id} navigate={navigate} />;
    }
    if (path.startsWith('/letter/')) {
      const id = decodeURIComponent(path.slice('/letter/'.length));
      if (id.toLowerCase().startsWith('mltr_')) {
        return <LetterSharePage letterId={id} navigate={navigate} />;
      }
      return <WriteLetterPage memberRef={id} navigate={navigate} />;
    }
    if (path === '/biodata') return <BiodataPage navigate={navigate} />;
    if (path === '/committees') return <CommitteesPage navigate={navigate} />;
    if (path.startsWith('/committee/')) {
      const id = decodeURIComponent(path.slice('/committee/'.length));
      return <CommitteeDetailPage committeeId={id} navigate={navigate} />;
    }
    if (path === '/events') return <EventsPage navigate={navigate} />;
    if (path.startsWith('/events/')) {
      const id = decodeURIComponent(path.slice('/events/'.length));
      return <EventsPage selectedEventId={id} navigate={navigate} />;
    }
    if (path === '/notices') return <NoticesPage navigate={navigate} />;
    if (path.startsWith('/notices/')) {
      const id = decodeURIComponent(path.slice('/notices/'.length));
      return <NoticesPage selectedNoticeId={id} navigate={navigate} />;
    }
    if (path === '/news') return <NewsPage navigate={navigate} />;
    if (path.startsWith('/news/')) {
      const id = decodeURIComponent(path.slice('/news/'.length));
      return <NewsPage selectedNewsId={id} navigate={navigate} />;
    }
    if (path === '/polls') return <PollsPage navigate={navigate} />;
    if (path === '/notifications') return <NotificationsPage navigate={navigate} />;
    if (path === '/donate') return <DonatePage />;
    if (path === '/contact') return <ContactPage />;
    if (path === '/blood-search') return <BloodSearchPage navigate={navigate} />;
    if (path === '/constitution') return <ConstitutionPage />;
    if (path === '/referral-ranking') return <ReferralRankingPage navigate={navigate} />;
    if (path === '/admin/login') return <AdminLoginPage navigate={navigate} />;
    if (path === '/admin') return <AdminDashboardPage navigate={navigate} />;
    return <NotFoundPage navigate={navigate} />;
  };

  return (
    <Layout currentPath={path} navigate={navigate} onGoBack={goBack}>
      <Suspense fallback={<RouteLoadingFallback />}>
        <ScrollResetOnMount key={`${path}${search}`}>{renderPage()}</ScrollResetOnMount>
      </Suspense>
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
