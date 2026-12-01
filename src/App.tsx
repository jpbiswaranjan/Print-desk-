import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PreferencesProvider } from './context/PreferencesContext';
import { ShortcutProvider } from './context/ShortcutContext';
import { CreatorIntroScreen } from './components/CreatorIntroScreen';
import {
  USERNAME_UPDATED_EVENT,
  loadVisitorDisplayName,
} from './components/OperatorGreeting';
import { VisitorOnboardingModal } from './components/VisitorOnboardingModal';
import { OperatorDashboard, type NavSection } from './pages/OperatorDashboard';
import { ShortcutHelpModal } from './components/ShortcutHelpModal';
import {
  StartupParticleTransition,
  type DashboardInitState,
  type TransitionOriginRect,
} from './components/StartupParticleTransition';
import type { SettingsTabKey } from './components/SettingsView';
import type { FooterWorkspaceSection, LegalRoutePath } from './components/SiteFooter';

// Lazy-load secondary routes so normal visitors get a smaller, faster initial bundle
const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((m) => ({ default: m.AdminPage }))
);
const CustomerUploadPage = lazy(() =>
  import('./pages/CustomerUploadPage').then((m) => ({ default: m.CustomerUploadPage }))
);
const LegalPage = lazy(() =>
  import('./pages/LegalPage').then((m) => ({ default: m.LegalPage }))
);

function parsePermanentUploadRoute(
  pathname: string,
  search: string
): { pcId: string; uploadCode: string } | null {
  const pathMatch = pathname.match(/^\/upload\/([^/]+)\/([^/]+)\/?$/);
  if (pathMatch) {
    return {
      pcId: decodeURIComponent(pathMatch[1]),
      uploadCode: decodeURIComponent(pathMatch[2]),
    };
  }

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

function parseLegalRoute(pathname: string): 'privacy' | 'terms' | null {
  const clean = pathname.replace(/\/+$/, '');
  if (clean === '/privacy') return 'privacy';
  if (clean === '/terms') return 'terms';
  return null;
}

function RouteFallback({ label }: { label: string }) {
  return (
    <div className="pd-canvas-bg min-h-screen bg-[#F3F5F8] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
      <div className="pd-card-3d bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl px-6 py-5 flex items-center gap-3 text-xs font-medium text-slate-600 dark:text-slate-300">
        <Loader2 className="w-4 h-4 animate-spin pd-accent-text shrink-0" />
        <span>{label}</span>
      </div>
    </div>
  );
}

function AppRouter() {
  const { loading: firebaseAuthLoading } = useAuth();
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [search, setSearch] = useState<string>(() => window.location.search);
  const [visitorName, setVisitorName] = useState<string>(() => loadVisitorDisplayName());

  const urlUploadRoute = useMemo(
    () => parsePermanentUploadRoute(pathname, search),
    [pathname, search]
  );
  const onAdminRoute = useMemo(() => isAdminPath(pathname), [pathname]);
  const legalRoute = useMemo(() => parseLegalRoute(pathname), [pathname]);

  useEffect(() => {
    const handlePopState = () => {
      setPathname(window.location.pathname);
      setSearch(window.location.search);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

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

  const [showCreatorIntro, setShowCreatorIntro] = useState<boolean>(
    () => !urlUploadRoute && !onAdminRoute && !legalRoute
  );
  const [mountDashboard, setMountDashboard] = useState<boolean>(false);
  const [dashboardVisible, setDashboardVisible] = useState<boolean>(false);
  const [startupTransitionActive, setStartupTransitionActive] = useState<boolean>(false);
  const [transitionOrigin, setTransitionOrigin] = useState<TransitionOriginRect | null>(null);
  const [dashboardInitState, setDashboardInitState] = useState<DashboardInitState>({
    status: 'initializing',
    message: 'Initializing PrintDesk...',
  });
  const [dashboardTargetNav, setDashboardTargetNav] = useState<NavSection>('queue');
  const [dashboardTargetSettingsTab, setDashboardTargetSettingsTab] =
    useState<SettingsTabKey>('station');
  const [inAppCustomerStation, setInAppCustomerStation] = useState<{
    pcId: string;
    uploadCode: string;
  } | null>(null);

  const handleStartIntroTransition = useCallback((originRect: TransitionOriginRect | null) => {
    setTransitionOrigin(originRect);
    setStartupTransitionActive(true);
    setDashboardInitState({
      status: 'initializing',
      message: 'Initializing PrintDesk',
    });
    setMountDashboard(true);
    setDashboardVisible(false);
  }, []);

  const handleIntroHiddenDuringTransition = useCallback(() => {
    setShowCreatorIntro(false);
  }, []);

  const handleRevealDashboardFromTransition = useCallback(() => {
    setShowCreatorIntro(false);
    setDashboardVisible(true);
  }, []);

  const handleCompleteStartupTransition = useCallback(() => {
    setStartupTransitionActive(false);
    setShowCreatorIntro(false);
    setDashboardVisible(true);
  }, []);

  // Gate completion on BOTH real Firebase Auth resolution AND real dashboard/backend readiness
  const effectiveInitState = useMemo<DashboardInitState>(() => {
    if (firebaseAuthLoading && dashboardInitState.status !== 'error') {
      return {
        status: 'initializing',
        message: 'Initializing PrintDesk',
        retry: dashboardInitState.retry,
      };
    }
    return dashboardInitState;
  }, [firebaseAuthLoading, dashboardInitState]);

  const handleSelectWorkspaceSection = useCallback(
    (section: FooterWorkspaceSection, settingsTab?: SettingsTabKey) => {
      setDashboardTargetNav(section);
      if (settingsTab) {
        setDashboardTargetSettingsTab(settingsTab);
      }
    },
    []
  );

  const handleNavigateLegal = useCallback(
    (path: LegalRoutePath) => {
      navigateTo(path);
    },
    [navigateTo]
  );

  const handleOpenWorkspaceFromLegal = useCallback(
    (section: FooterWorkspaceSection, settingsTab?: SettingsTabKey) => {
      setDashboardTargetNav(section);
      if (settingsTab) {
        setDashboardTargetSettingsTab(settingsTab);
      }
      navigateTo('/');
      if (visitorName.trim().length > 0) {
        setMountDashboard(true);
        setDashboardVisible(true);
        setShowCreatorIntro(false);
      }
    },
    [navigateTo, visitorName]
  );

  if (urlUploadRoute) {
    return (
      <Suspense fallback={<RouteFallback label="Loading PrintDesk Upload Portal..." />}>
        <CustomerUploadPage
          pcId={urlUploadRoute.pcId}
          uploadCode={urlUploadRoute.uploadCode}
        />
      </Suspense>
    );
  }

  if (onAdminRoute) {
    return (
      <Suspense fallback={<RouteFallback label="Loading PrintDesk Admin Console..." />}>
        <AdminPage
          onNavigateHome={() => {
            navigateTo('/');
            if (!mountDashboard && !showCreatorIntro) {
              setShowCreatorIntro(true);
            }
          }}
        />
      </Suspense>
    );
  }

  if (legalRoute) {
    return (
      <Suspense fallback={<RouteFallback label="Loading PrintDesk Document..." />}>
        <LegalPage
          mode={legalRoute}
          onNavigateHome={() => {
            navigateTo('/');
            if (!mountDashboard && !showCreatorIntro) {
              setShowCreatorIntro(true);
            }
          }}
          onNavigateWorkspace={handleOpenWorkspaceFromLegal}
          onNavigateAdmin={() => navigateTo('/admin')}
          onNavigateLegal={handleNavigateLegal}
        />
      </Suspense>
    );
  }

  if (inAppCustomerStation) {
    return (
      <Suspense fallback={<RouteFallback label="Opening Customer Upload Preview..." />}>
        <CustomerUploadPage
          pcId={inAppCustomerStation.pcId}
          uploadCode={inAppCustomerStation.uploadCode}
          onReturnToOperator={() => setInAppCustomerStation(null)}
        />
      </Suspense>
    );
  }

  const needsOnboarding = visitorName.trim().length === 0;

  return (
    <div className="pd-canvas-bg min-h-screen bg-[#F3F5F8] dark:bg-[#0D1117]">
      {mountDashboard && (
        <div
          className={`transition-[opacity,transform] duration-[2800ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:duration-300 motion-reduce:transition-opacity ${
            dashboardVisible
              ? 'opacity-100 scale-100'
              : 'opacity-0 scale-[0.985] pointer-events-none'
          }`}
        >
          <OperatorDashboard
            initialNav={dashboardTargetNav}
            initialSettingsTab={dashboardTargetSettingsTab}
            onInitStateChange={setDashboardInitState}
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
          onStartTransition={handleStartIntroTransition}
          onSelectWorkspaceSection={handleSelectWorkspaceSection}
          onNavigateAdmin={() => navigateTo('/admin')}
          onNavigateLegal={handleNavigateLegal}
        />
      )}

      {needsOnboarding && (
        <VisitorOnboardingModal
          onComplete={(savedName) => {
            setVisitorName(savedName);
          }}
          onNavigateAdmin={() => navigateTo('/admin')}
          onNavigateLegal={handleNavigateLegal}
        />
      )}

      {/* Dedicated 100-Second 6-Phase Slow-Motion Cinematic Loading Screen */}
      <StartupParticleTransition
        active={startupTransitionActive}
        originRect={transitionOrigin}
        initState={effectiveInitState}
        onIntroHidden={handleIntroHiddenDuringTransition}
        onRevealDashboard={handleRevealDashboardFromTransition}
        onComplete={handleCompleteStartupTransition}
      />

      {/* Allow Keyboard Shortcuts Guide to open cleanly from intro screens before dashboard mounts */}
      {!mountDashboard && (
        <ShortcutHelpModal
          onOpenShortcutSettings={
            !needsOnboarding
              ? () => {
                  setDashboardTargetNav('settings');
                  setDashboardTargetSettingsTab('shortcuts');
                  handleStartIntroTransition(null);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <PreferencesProvider>
      <ShortcutProvider>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </ShortcutProvider>
    </PreferencesProvider>
  );
}
