import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthProvider } from './context/AuthContext';
import { CreatorIntroScreen } from './components/CreatorIntroScreen';
import {
  USERNAME_UPDATED_EVENT,
  loadVisitorDisplayName,
} from './components/OperatorGreeting';
import { VisitorOnboardingModal } from './components/VisitorOnboardingModal';
import { AdminPage } from './pages/AdminPage';
import { CustomerUploadPage } from './pages/CustomerUploadPage';
import { OperatorDashboard } from './pages/OperatorDashboard';

const THEME_STORAGE_KEY = 'printdesk_theme';

function parsePermanentUploadRoute(
  pathname: string,
  search: string
): { pcId: string; uploadCode: string } | null {
  // Primary permanent QR route: /upload/:pcId/:uploadCode
  const pathMatch = pathname.match(/^\/upload\/([^/]+)\/([^/]+)\/?$/);
  if (pathMatch) {
    return {
      pcId: decodeURIComponent(pathMatch[1]),
      uploadCode: decodeURIComponent(pathMatch[2]),
    };
  }

  // Fallback query-string route if scanned from older link format: /upload/:pcId?code=...
  const legacyMatch = pathname.match(/^\/upload\/([^/]+)\/?$/);
  if (legacyMatch) {
    const params = new URLSearchParams(search);
    const code = params.get('code') || params.get('token') || '';
    return {
      pcId: decodeURIComponent(legacyMatch[1]),
      uploadCode: code,
    };
  }

  return null;
}

function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

function AppRouter() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [search, setSearch] = useState<string>(() => window.location.search);
  const [visitorName, setVisitorName] = useState<string>(() => loadVisitorDisplayName());

  const urlUploadRoute = useMemo(
    () => parsePermanentUploadRoute(pathname, search),
    [pathname, search]
  );
  const onAdminRoute = useMemo(() => isAdminPath(pathname), [pathname]);

  // Ensure Light/Dark theme applies immediately on onboarding, welcome screen, and /admin
  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      document.documentElement.classList.toggle('dark', saved !== 'light');
    } catch {
      document.documentElement.classList.add('dark');
    }
  }, []);

  // Keep browser history navigation working cleanly on SPA routes
  useEffect(() => {
    const handlePopState = () => {
      setPathname(window.location.pathname);
      setSearch(window.location.search);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Sync visitor display name whenever updated in onboarding, header, or Settings
  useEffect(() => {
    const syncName = () => setVisitorName(loadVisitorDisplayName());
    window.addEventListener(USERNAME_UPDATED_EVENT, syncName);
    window.addEventListener('storage', syncName);
    return () => {
      window.removeEventListener(USERNAME_UPDATED_EVENT, syncName);
      window.removeEventListener('storage', syncName);
    };
  }, []);

  const navigateTo = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    setSearch('');
  }, []);

  // Every fresh app launch on the normal user route starts with the Welcome / Developers Screen.
  // Once the user enters the dashboard in this session, mountDashboard remains true so
  // returning from /admin or revisiting within the session keeps workspace state intact.
  const [showCreatorIntro, setShowCreatorIntro] = useState<boolean>(
    () => !urlUploadRoute && !onAdminRoute
  );
  const [mountDashboard, setMountDashboard] = useState<boolean>(false);
  const [dashboardVisible, setDashboardVisible] = useState<boolean>(false);
  const [inAppCustomerStation, setInAppCustomerStation] = useState<{
    pcId: string;
    uploadCode: string;
  } | null>(null);

  if (urlUploadRoute) {
    return (
      <CustomerUploadPage
        pcId={urlUploadRoute.pcId}
        uploadCode={urlUploadRoute.uploadCode}
      />
    );
  }

  if (onAdminRoute) {
    return (
      <AdminPage
        onNavigateHome={() => {
          navigateTo('/');
          if (!mountDashboard && !showCreatorIntro) {
            setShowCreatorIntro(true);
          }
        }}
      />
    );
  }

  if (inAppCustomerStation) {
    return (
      <CustomerUploadPage
        pcId={inAppCustomerStation.pcId}
        uploadCode={inAppCustomerStation.uploadCode}
        onReturnToOperator={() => setInAppCustomerStation(null)}
      />
    );
  }

  const needsOnboarding = visitorName.trim().length === 0;

  return (
    <div className="min-h-screen bg-[#F3F5F8] dark:bg-[#0D1117]">
      {mountDashboard && (
        <div
          className={`transition-opacity duration-300 ease-out ${
            dashboardVisible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <OperatorDashboard
            onOpenCustomerPreview={(pcId, uploadCode) =>
              setInAppCustomerStation({ pcId, uploadCode })
            }
            onNavigateAdmin={() => navigateTo('/admin')}
          />
        </div>
      )}

      {!needsOnboarding && showCreatorIntro && (
        <CreatorIntroScreen
          visitorName={visitorName}
          onBeginEnter={() => setMountDashboard(true)}
          onRevealDashboard={() => setDashboardVisible(true)}
          onContinue={() => setShowCreatorIntro(false)}
        />
      )}

      {needsOnboarding && (
        <VisitorOnboardingModal
          onComplete={(savedName) => {
            setVisitorName(savedName);
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}
