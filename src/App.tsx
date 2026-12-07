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
import { NotificationsPage } from './pages/NotificationsPage';
import { DonatePage } from './pages/DonatePage';
import { ContactPage } from './pages/ContactPage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { NotFoundPage } from './pages/NotFoundPage';

function getPathFromHash(): string {
  const raw = window.location.hash.replace(/^#/, '');
  if (!raw || raw === '') return '/';
  return raw.startsWith('/') ? raw : `/${raw}`;
}

function AppRoutes() {
  const [path, setPath] = useState<string>(getPathFromHash);

  useEffect(() => {
    const onHashChange = () => {
      setPath(getPathFromHash());
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    const normalized = nextPath.startsWith('/') ? nextPath : `/${nextPath}`;
    if (window.location.hash !== `#${normalized}`) {
      window.location.hash = `#${normalized}`;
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
    if (path === '/events') return <EventsPage />;
    if (path === '/notices') return <NoticesPage />;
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
