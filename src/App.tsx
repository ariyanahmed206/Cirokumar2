import { useCallback, useEffect, useState } from 'react';
import { StoreProvider } from './context/StoreContext';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { MembersPage } from './pages/MembersPage';
import { MemberDetailPage } from './pages/MemberDetailPage';
import { BiodataPage } from './pages/BiodataPage';
import { CommitteeDetailPage, CommitteesPage } from './pages/CommitteesPage';
import { EventsPage } from './pages/EventsPage';
import { NoticesPage } from './pages/NoticesPage';
import { NewsPage } from './pages/NewsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { DonatePage } from './pages/DonatePage';
import { ContactPage } from './pages/ContactPage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { NotFoundPage } from './pages/NotFoundPage';

function normalizeCleanPath(rawPath: string): string {
  const clean = (rawPath || '/').trim();
  const withSlash = clean.startsWith('/') ? clean : `/${clean}`;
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
  if (path === '/notifications') return `বিজ্ঞপ্তি — ${brand}`;
  if (path === '/donate') return `ডোনেট ও সহযোগিতা — ${brand}`;
  if (path === '/contact') return `যোগাযোগ — ${brand}`;
  if (path.startsWith('/admin')) return `এডমিন প্যানেল — ${brand}`;
  return brand;
}

function AppRoutes() {
  const [path, setPath] = useState<string>(resolveInitialCleanPath);

  useEffect(() => {
    const onPopState = () => {
      setPath(normalizeCleanPath(window.location.pathname || '/'));
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    const onHashFallback = () => {
      if (window.location.hash && window.location.hash.startsWith('#/')) {
        const clean = normalizeCleanPath(window.location.hash.slice(1));
        window.history.replaceState(null, '', clean);
        setPath(clean);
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
    const normalized = normalizeCleanPath(nextPath);
    if (normalizeCleanPath(window.location.pathname || '/') !== normalized) {
      window.history.pushState(null, '', normalized);
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    setPath(normalized);
  }, []);

  const renderPage = () => {
    if (path === '/') return <HomePage navigate={navigate} />;
    if (path === '/members') return <MembersPage navigate={navigate} />;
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
    if (path === '/notifications') return <NotificationsPage navigate={navigate} />;
    if (path === '/donate') return <DonatePage />;
    if (path === '/contact') return <ContactPage />;
    if (path === '/admin/login') return <AdminLoginPage navigate={navigate} />;
    if (path === '/admin') return <AdminDashboardPage navigate={navigate} />;
    return <NotFoundPage navigate={navigate} />;
  };

  return (
    <Layout currentPath={path} navigate={navigate}>
      {renderPage()}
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
