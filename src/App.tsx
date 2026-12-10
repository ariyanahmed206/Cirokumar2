import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { StoreProvider } from './context/StoreContext';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';

const MembersPage = lazy(() =>
  import('./pages/MembersPage').then((m) => ({ default: m.MembersPage })),
);
const MemberDetailPage = lazy(() =>
  import('./pages/MemberDetailPage').then((m) => ({ default: m.MemberDetailPage })),
);
const BiodataPage = lazy(() =>
  import('./pages/BiodataPage').then((m) => ({ default: m.BiodataPage })),
);
const CommitteesPage = lazy(() =>
  import('./pages/CommitteesPage').then((m) => ({ default: m.CommitteesPage })),
);
const CommitteeDetailPage = lazy(() =>
  import('./pages/CommitteesPage').then((m) => ({ default: m.CommitteeDetailPage })),
);
const EventsPage = lazy(() =>
  import('./pages/EventsPage').then((m) => ({ default: m.EventsPage })),
);
const NoticesPage = lazy(() =>
  import('./pages/NoticesPage').then((m) => ({ default: m.NoticesPage })),
);
const NewsPage = lazy(() => import('./pages/NewsPage').then((m) => ({ default: m.NewsPage })));
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const PollsPage = lazy(() =>
  import('./pages/PollsPage').then((m) => ({ default: m.PollsPage })),
);
const DonatePage = lazy(() =>
  import('./pages/DonatePage').then((m) => ({ default: m.DonatePage })),
);
const ContactPage = lazy(() =>
  import('./pages/ContactPage').then((m) => ({ default: m.ContactPage })),
);
const AdminLoginPage = lazy(() =>
  import('./pages/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage })),
);
const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })),
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),
);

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
  const withSlash = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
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
  return normalizeCleanPath(window.location.pathname || '/');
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
  if (path.startsWith('/admin')) return `এডমিন প্যানেল — ${brand}`;
  return brand;
}

function AppRoutes() {
  const [path, setPath] = useState<string>(resolveInitialCleanPath);
  const [search, setSearch] = useState<string>(() => window.location.search || '');

  useEffect(() => {
    const onPopState = () => {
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
      window.history.pushState(null, '', nextFullUrl);
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    setPath(normalizedPath);
    setSearch(nextSearch);
  }, []);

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
    if (path === '/admin/login') return <AdminLoginPage navigate={navigate} />;
    if (path === '/admin') return <AdminDashboardPage navigate={navigate} />;
    return <NotFoundPage navigate={navigate} />;
  };

  return (
    <Layout currentPath={path} navigate={navigate}>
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
