import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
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
const loadAdminLoginPage = () => import('./pages/AdminLoginPage');
const loadAdminDashboardPage = () => import('./pages/AdminDashboardPage');
const loadBloodSearchPage = () => import('./pages/BloodSearchPage');
const loadConstitutionPage = () => import('./pages/ConstitutionPage');
const loadNotFoundPage = () => import('./pages/NotFoundPage');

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
const AdminLoginPage = lazy(() =>
  loadAdminLoginPage().then((m) => ({ default: m.AdminLoginPage })),
);
const AdminDashboardPage = lazy(() =>
  loadAdminDashboardPage().then((m) => ({ default: m.AdminDashboardPage })),
);
const BloodSearchPage = lazy(() =>
  loadBloodSearchPage().then((m) => ({ default: m.BloodSearchPage })),
);
const ConstitutionPage = lazy(() =>
  loadConstitutionPage().then((m) => ({ default: m.ConstitutionPage })),
);
const NotFoundPage = lazy(() => loadNotFoundPage().then((m) => ({ default: m.NotFoundPage })));

const prefetchedPaths = new Set<string>();

export function preloadRoute(rawPath: string) {
  const path = normalizeCleanPath(rawPath);
  if (path === '/' || prefetchedPaths.has(path)) return;
  prefetchedPaths.add(path);
  if (path === '/members') void loadMembersPage();
  else if (path.startsWith('/member/')) void loadMemberDetailPage();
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
  else if (path === '/admin/login') void loadAdminLoginPage();
  else if (path === '/admin') void loadAdminDashboardPage();
}

function RouteLoadingFallback() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center bg-slate-50/40">
      <div className="text-center space-y-2.5">
        <div className="w-7 h-7 border-2 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-xs font-medium text-slate-500">পৃষ্ঠা লোড হচ্ছে...</p>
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
  if (path.startsWith('/member/')) return `সদস্য প্রোফাইল — ${brand}`;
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
  if (path.startsWith('/admin')) return `এডমিন প্যানেল — ${brand}`;
  return brand;
}

function AppRoutes() {
  const [path, setPath] = useState<string>(resolveInitialCleanPath);
  const [search, setSearch] = useState<string>(() => window.location.search || '');
  const historyDepthRef = useRef(0);

  useEffect(() => {
    const warmPrimaryRoutes = () => {
      [
        '/members',
        '/blood-search',
        '/constitution',
        '/committees',
        '/events',
        '/notices',
        '/news',
        '/polls',
        '/biodata',
      ].forEach(preloadRoute);
    };
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(warmPrimaryRoutes, { timeout: 2000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(warmPrimaryRoutes, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (historyDepthRef.current > 0) historyDepthRef.current -= 1;
      setPath(normalizeCleanPath(window.location.pathname || '/'));
      setSearch(window.location.search || '');
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    const onHashFallback = () => {
      if (window.location.hash && window.location.hash.startsWith('#/')) {
        const clean = normalizeCleanPath(window.location.hash.slice(1));
        window.history.replaceState(null, '', clean);
        setPath(clean);
        setSearch('');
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

  const navigate = useCallback((nextPath: string) => {
    const qIdx = nextPath.indexOf('?');
    const normalizedPath = normalizeCleanPath(nextPath);
    const nextSearch = qIdx >= 0 ? nextPath.slice(qIdx) : '';
    const nextFullUrl = `${normalizedPath}${nextSearch}`;
    const currentFullUrl = `${normalizeCleanPath(window.location.pathname || '/')}${window.location.search || ''}`;

    if (currentFullUrl !== nextFullUrl) {
      historyDepthRef.current += 1;
      window.history.pushState(null, '', nextFullUrl);
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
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
    if (path === '/') return <HomePage navigate={navigate} />;
    if (path === '/members') return <MembersPage navigate={navigate} locationSearch={search} />;
    if (path.startsWith('/member/')) {
      const id = decodeURIComponent(path.slice('/member/'.length));
      return <MemberDetailPage memberId={id} navigate={navigate} />;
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
    if (path === '/admin/login') return <AdminLoginPage navigate={navigate} />;
    if (path === '/admin') return <AdminDashboardPage navigate={navigate} />;
    return <NotFoundPage navigate={navigate} />;
  };

  return (
    <Layout currentPath={path} navigate={navigate} onGoBack={goBack}>
      <Suspense fallback={<RouteLoadingFallback />}>{renderPage()}</Suspense>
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
