import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Database,
  KeyRound,
  Loader2,
  LogOut,
  Moon,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  ShieldOff,
  Sun,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PrintDeskLogo } from '../components/PrintDeskLogo';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  adminClearStationDocuments,
  adminDeleteStation,
  adminRotateStationQr,
  adminToggleStationUploads,
  adminTriggerExpiredCleanup,
  fetchAdminOverview,
  fetchAdminSession,
  getApiOrigin,
  getWebSocketUrl,
  type AdminOverviewResponse,
  type AdminSessionStatus,
} from '../services/api';
import type { PcStationSummary } from '../shared/types';

interface AdminPageProps {
  onNavigateHome: () => void;
}

type PendingAdminAction =
  | { type: 'rotate-qr'; station: PcStationSummary }
  | { type: 'clear-docs'; station: PcStationSummary }
  | { type: 'delete-station'; station: PcStationSummary }
  | null;

const THEME_STORAGE_KEY = 'printdesk_theme';

function readSavedTheme(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage access errors
  }
  return 'dark';
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '—';
  }
}

export const AdminPage: React.FC<AdminPageProps> = ({ onNavigateHome }) => {
  const { user, loading: authLoading, error: authError, signInWithGoogle, logout, getIdToken } =
    useAuth();

  const [theme, setTheme] = useState<'dark' | 'light'>(readSavedTheme);
  const [signingIn, setSigningIn] = useState(false);
  const [verifyingSession, setVerifyingSession] = useState(false);
  const [sessionStatus, setSessionStatus] = useState<AdminSessionStatus | null>(null);
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [stationSearch, setStationSearch] = useState('');
  const [jobSearch, setJobSearch] = useState('');
  const [pendingAction, setPendingAction] = useState<PendingAdminAction>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [togglingPcId, setTogglingPcId] = useState<string | null>(null);
  const [runningCleanup, setRunningCleanup] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const showNotice = useCallback((type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  }, []);

  const loadOverviewData = useCallback(
    async (forceRefreshToken = false) => {
      const token = await getIdToken(forceRefreshToken);
      if (!token) {
        setSessionStatus({ authenticated: false, isAdmin: false });
        setOverview(null);
        return;
      }

      setVerifyingSession(true);
      setPageError(null);
      try {
        const session = await fetchAdminSession(token);
        setSessionStatus(session);

        if (!session.authenticated || !session.isAdmin) {
          setOverview(null);
          return;
        }

        setLoadingOverview(true);
        const data = await fetchAdminOverview(token);
        setOverview(data);
      } catch (err: unknown) {
        setPageError(
          err instanceof Error ? err.message : 'Unable to reach the PrintDesk cloud backend.'
        );
      } finally {
        setVerifyingSession(false);
        setLoadingOverview(false);
      }
    },
    [getIdToken]
  );

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setSessionStatus(null);
      setOverview(null);
      setPageError(null);
      return;
    }
    void loadOverviewData(false);
  }, [authLoading, user, loadOverviewData]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setOverview(null);
    setSessionStatus(null);
    await logout();
  };

  const handleToggleStationUploads = async (station: PcStationSummary) => {
    const token = await getIdToken();
    if (!token) return;
    setTogglingPcId(station.pcId);
    try {
      const updated = await adminToggleStationUploads(token, station.pcId, !station.uploadsEnabled);
      showNotice(
        'success',
        updated.uploadsEnabled
          ? `Resumed QR uploads for ${station.pcId}.`
          : `Paused QR uploads for ${station.pcId}.`
      );
      await loadOverviewData(false);
    } catch (err: unknown) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Failed to update station upload status.'
      );
    } finally {
      setTogglingPcId(null);
    }
  };

  const handleConfirmPendingAction = async () => {
    if (!pendingAction) return;
    const token = await getIdToken();
    if (!token) return;
    setActionBusy(true);
    try {
      if (pendingAction.type === 'rotate-qr') {
        await adminRotateStationQr(token, pendingAction.station.pcId);
        showNotice(
          'success',
          `Issued a new permanent QR upload code for ${pendingAction.station.pcId}. Previous QR stickers are invalidated.`
        );
      } else if (pendingAction.type === 'clear-docs') {
        const result = await adminClearStationDocuments(token, pendingAction.station.pcId);
        showNotice(
          'success',
          `Wiped ${result.deletedFiles} temporary file(s) and cleared ${result.clearedJobs} pending job(s) on ${pendingAction.station.pcId}.`
        );
      } else if (pendingAction.type === 'delete-station') {
        const result = await adminDeleteStation(token, pendingAction.station.pcId);
        showNotice(
          'success',
          `Deleted station ${result.pcId} and removed ${result.deletedFiles} stored file(s).`
        );
      }
      setPendingAction(null);
      await loadOverviewData(false);
    } catch (err: unknown) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Unable to complete administrator action.'
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleRunExpiredCleanup = async () => {
    const token = await getIdToken();
    if (!token) return;
    setRunningCleanup(true);
    try {
      const result = await adminTriggerExpiredCleanup(token);
      showNotice(
        'success',
        `Cleanup finished: ${result.expiredDeleted} expired job file(s) deleted (${result.expiredFailed} failed).`
      );
      await loadOverviewData(false);
    } catch (err: unknown) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Unable to trigger expired file cleanup.'
      );
    } finally {
      setRunningCleanup(false);
    }
  };

  const filteredStations = useMemo(() => {
    if (!overview) return [];
    const q = stationSearch.trim().toLowerCase();
    if (!q) return overview.stations;
    return overview.stations.filter(
      (s) =>
        s.pcId.toLowerCase().includes(q) ||
        s.displayName.toLowerCase().includes(q) ||
        s.shopName.toLowerCase().includes(q)
    );
  }, [overview, stationSearch]);

  const filteredJobs = useMemo(() => {
    if (!overview) return [];
    const q = jobSearch.trim().toLowerCase();
    if (!q) return overview.recentJobs;
    return overview.recentJobs.filter(
      (j) =>
        j.jobId.toLowerCase().includes(q) ||
        j.pcId.toLowerCase().includes(q) ||
        (j.jobName || '').toLowerCase().includes(q) ||
        (j.customerName || '').toLowerCase().includes(q) ||
        j.status.toLowerCase().includes(q)
    );
  }, [overview, jobSearch]);

  const resolvedApiOrigin = useMemo(() => {
    const configured = getApiOrigin();
    if (configured) return configured;
    return typeof window !== 'undefined' ? window.location.origin : '';
  }, []);

  const resolvedWsUrl = useMemo(() => {
    try {
      return getWebSocketUrl();
    } catch {
      return '';
    }
  }, []);

  const confirmDialogConfig = useMemo(() => {
    if (!pendingAction) return null;
    if (pendingAction.type === 'rotate-qr') {
      return {
        title: `Reset Permanent QR for ${pendingAction.station.pcId}?`,
        description: `This immediately invalidates existing printed counter QR stickers for ${pendingAction.station.pcId} and generates a new permanent upload code.`,
        confirmLabel: 'Reset Permanent QR',
        destructive: true,
      };
    }
    if (pendingAction.type === 'clear-docs') {
      return {
        title: `Wipe Temporary Files on ${pendingAction.station.pcId}?`,
        description: `Deletes all uploaded temporary files on disk and clears unprinted pending jobs for ${pendingAction.station.pcId}. Permanent PC identity and printing history remain intact.`,
        confirmLabel: 'Wipe Temp Files',
        destructive: true,
      };
    }
    return {
      title: `Delete Station ${pendingAction.station.pcId}?`,
      description: `Permanently deletes counter station ${pendingAction.station.pcId} (${pendingAction.station.displayName}), closes its active connection, removes its temporary files, and removes its history records.`,
      confirmLabel: 'Delete Station',
      destructive: true,
    };
  }, [pendingAction]);

  // --------------------------------------------------------------------------
  // STATE 1: Checking Firebase Auth or Verifying Server Admin Session
  // --------------------------------------------------------------------------
  if (authLoading || (user && verifyingSession && !overview && !sessionStatus)) {
    return (
      <div className="min-h-screen bg-[#F3F5F8] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-sm bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-6 text-center space-y-3">
          <Loader2 className="w-6 h-6 animate-spin text-blue-600 dark:text-blue-400 mx-auto" />
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            Verifying administrator session
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Checking server-side permissions with PrintDesk Cloud...
          </p>
        </div>
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // STATE 2: Unauthenticated OR Signed-in Non-Admin (403)
  // --------------------------------------------------------------------------
  const isVerifiedAdmin = Boolean(user && sessionStatus?.authenticated && sessionStatus?.isAdmin);

  if (!isVerifiedAdmin) {
    const isSignedInNonAdmin = Boolean(user && sessionStatus && !sessionStatus.isAdmin);
    return (
      <div className="min-h-screen bg-[#F3F5F8] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 flex flex-col">
        <header className="h-14 bg-white dark:bg-[#111722] border-b border-slate-200 dark:border-[#243044] px-4 sm:px-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <PrintDeskLogo size="sm" />
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span>PrintDesk</span>
              <span className="text-slate-400">/</span>
              <span className="text-slate-600 dark:text-slate-300">Admin Console</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTheme((curr) => (curr === 'dark' ? 'light' : 'dark'))}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-[#2B3950] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#182132]"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onNavigateHome}
              className="h-8 px-3 rounded-lg border border-slate-300 dark:border-[#2B3950] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#182132] inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Return to PrintDesk
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-md bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-6 sm:p-8 space-y-5">
            <div className="flex items-start gap-3.5">
              <div
                className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                  isSignedInNonAdmin
                    ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                    : 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                }`}
              >
                {isSignedInNonAdmin ? (
                  <ShieldOff className="w-5 h-5" />
                ) : (
                  <ShieldCheck className="w-5 h-5" />
                )}
              </div>
              <div className="space-y-1">
                <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
                  {isSignedInNonAdmin ? 'Administrator Access Denied' : 'Administrator Sign-In'}
                </h1>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {isSignedInNonAdmin
                    ? `Signed in as ${user?.email || 'unknown account'}, which is not authorized for PrintDesk fleet administration.`
                    : 'Sign in with an authorized Google administrator account to manage counter stations, QR security resets, and cloud maintenance.'}
                </p>
              </div>
            </div>

            {(authError || pageError || sessionStatus?.error) && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 dark:bg-[#2A1318] border border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-300 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError || pageError || sessionStatus?.error}</span>
              </div>
            )}

            <div className="space-y-2.5 pt-1">
              {!user ? (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void handleGoogleSignIn()}
                  className="w-full h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {signingIn ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>{signingIn ? 'Opening Google Sign-In...' : 'Sign in with Google'}</span>
                </button>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => void loadOverviewData(true)}
                    className="flex-1 h-10 px-4 rounded-lg border border-slate-300 dark:border-[#2B3950] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1C2536] inline-flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry Verification
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="flex-1 h-10 px-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={onNavigateHome}
                className="w-full h-10 px-4 rounded-lg border border-slate-300 dark:border-[#2B3950] text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1C2536] inline-flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Normal User Workspace
              </button>
            </div>

            <p className="pt-3 border-t border-slate-200 dark:border-[#243044] text-[11px] text-slate-500 dark:text-slate-400">
              Permissions are verified on the cloud server using Firebase ID tokens. Regular PrintDesk display names never grant admin privileges.
            </p>
          </div>
        </main>
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // STATE 3: Verified Server-Authorized Admin Console
  // --------------------------------------------------------------------------
  return (
    <div className="min-h-screen bg-[#F3F5F8] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-14 bg-white dark:bg-[#111722] border-b border-slate-200 dark:border-[#243044] px-4 sm:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <PrintDeskLogo size="sm" />
          <div className="flex items-center gap-2 text-sm font-semibold truncate">
            <span>PrintDesk</span>
            <span className="text-slate-400">/</span>
            <span className="text-blue-600 dark:text-blue-400">Admin Console</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden md:inline-block text-xs text-slate-500 dark:text-slate-400 font-mono truncate max-w-[220px]">
            {overview?.admin.email || user?.email}
          </span>
          <button
            type="button"
            disabled={loadingOverview}
            onClick={() => void loadOverviewData(false)}
            className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-[#2B3950] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#182132] inline-flex items-center gap-1.5 disabled:opacity-50"
            title="Refresh live cloud overview"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setTheme((curr) => (curr === 'dark' ? 'light' : 'dark'))}
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-[#2B3950] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#182132]"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onNavigateHome}
            className="h-8 px-3 rounded-lg border border-slate-300 dark:border-[#2B3950] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#182132] inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">User Workspace</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="h-8 px-3 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {notice && (
          <div
            role="status"
            className={`px-4 py-3 rounded-lg border text-xs font-medium flex items-center gap-2 ${
              notice.type === 'success'
                ? 'bg-emerald-50 dark:bg-[#0E241E] border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300'
                : 'bg-red-50 dark:bg-[#2A1318] border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300'
            }`}
          >
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {pageError && (
          <div
            role="alert"
            className="px-4 py-3 rounded-lg border bg-red-50 dark:bg-[#2A1318] border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3"
          >
            <span>{pageError}</span>
            <button
              type="button"
              onClick={() => void loadOverviewData(false)}
              className="px-2.5 py-1 rounded border border-red-300 dark:border-red-700 font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {/* Metrics Strip */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-4 space-y-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Cloud SQL
            </div>
            <div className="text-lg font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {overview?.health.ok ? `${overview.health.latencyMs}ms` : 'Offline'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {overview?.health.database === 'connected' ? 'PostgreSQL healthy' : 'Check backend'}
            </div>
          </div>

          <div className="bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-4 space-y-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Stations Online
            </div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
              {overview ? `${overview.counts.onlineStations}/${overview.counts.totalStations}` : '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Registered counters</div>
          </div>

          <div className="bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-4 space-y-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Pending Jobs
            </div>
            <div className="text-lg font-semibold font-mono tabular-nums text-blue-600 dark:text-blue-400">
              {overview?.counts.pendingJobs ?? '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Awaiting print</div>
          </div>

          <div className="bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-4 space-y-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Completed Jobs
            </div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
              {overview?.counts.completedJobs ?? '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {overview ? `${overview.counts.failedJobs} failed` : 'History total'}
            </div>
          </div>

          <div className="bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-4 space-y-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Active Temp Files
            </div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
              {overview?.counts.activeTempFiles ?? '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Stored on server</div>
          </div>

          <div className="bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-4 space-y-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Live Sockets
            </div>
            <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
              {overview?.health.activeWebSocketConnections ?? '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Realtime channels</div>
          </div>
        </section>

        {/* Registered Stations Fleet Table */}
        <section className="bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-[#243044] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Registered Counter Stations
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pause QR uploads, rotate permanent QR codes, wipe temporary files, or remove stations across your fleet.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={stationSearch}
                onChange={(e) => setStationSearch(e.target.value)}
                placeholder="Filter stations..."
                className="w-full h-9 pl-8 pr-3 text-xs rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#243044] bg-slate-50 dark:bg-[#111722] text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-semibold">PC ID</th>
                  <th className="py-2.5 px-4 font-semibold">Station / Shop</th>
                  <th className="py-2.5 px-4 font-semibold">Status</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Pending</th>
                  <th className="py-2.5 px-4 font-semibold">QR Uploads</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Admin Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#243044]">
                {filteredStations.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-8 px-4 text-center text-slate-500 dark:text-slate-400"
                    >
                      {loadingOverview ? 'Loading stations...' : 'No matching stations found.'}
                    </td>
                  </tr>
                ) : (
                  filteredStations.map((s) => {
                    const effectiveOnline = s.isOnline && s.uploadsEnabled;
                    const busyToggle = togglingPcId === s.pcId;
                    return (
                      <tr
                        key={s.pcId}
                        className="hover:bg-slate-50/70 dark:hover:bg-[#182132]/50 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                          {s.pcId}
                        </td>
                        <td className="py-3 px-4 min-w-[180px]">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {s.displayName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {s.shopName}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-semibold uppercase tracking-wide ${
                              effectiveOnline
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : !s.uploadsEnabled
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {effectiveOnline
                              ? 'Online'
                              : !s.uploadsEnabled
                                ? 'Uploads Paused'
                                : 'Offline'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {s.pendingJobs}
                        </td>
                        <td className="py-3 px-4 text-[11px] font-medium whitespace-nowrap">
                          <span
                            className={
                              s.uploadsEnabled
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }
                          >
                            {s.uploadsEnabled ? 'Accepting' : 'Paused'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            <button
                              type="button"
                              disabled={busyToggle}
                              onClick={() => void handleToggleStationUploads(s)}
                              className="h-7 px-2.5 rounded-md border border-slate-300 dark:border-[#2B3950] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1C2536] inline-flex items-center gap-1 disabled:opacity-50 whitespace-nowrap"
                            >
                              {busyToggle ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : s.uploadsEnabled ? (
                                <PauseCircle className="w-3 h-3" />
                              ) : (
                                <PlayCircle className="w-3 h-3" />
                              )}
                              {s.uploadsEnabled ? 'Pause QR' : 'Resume QR'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingAction({ type: 'clear-docs', station: s })}
                              className="h-7 px-2.5 rounded-md border border-amber-500/40 text-[11px] font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <Trash2 className="w-3 h-3" />
                              Wipe Files
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingAction({ type: 'rotate-qr', station: s })}
                              className="h-7 px-2.5 rounded-md border border-red-500/40 text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <KeyRound className="w-3 h-3" />
                              Reset QR
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPendingAction({ type: 'delete-station', station: s })
                              }
                              className="h-7 px-2.5 rounded-md border border-red-500/50 text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-600 hover:text-white inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Bottom Grid: Recent Jobs Audit + Cloud Maintenance */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-8 bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-[#243044] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Recent Print Jobs Across All Stations
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Latest 60 print jobs synchronized with Cloud SQL PostgreSQL.
                </p>
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={jobSearch}
                  onChange={(e) => setJobSearch(e.target.value)}
                  placeholder="Search jobs..."
                  className="w-full h-9 pl-8 pr-3 text-xs rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#243044] bg-slate-50 dark:bg-[#111722] text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4 font-semibold">Job ID</th>
                    <th className="py-2.5 px-4 font-semibold">Station</th>
                    <th className="py-2.5 px-4 font-semibold">Document / Customer</th>
                    <th className="py-2.5 px-4 font-semibold">Status</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-[#243044]">
                  {filteredJobs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-8 px-4 text-center text-slate-500 dark:text-slate-400"
                      >
                        No print jobs found.
                      </td>
                    </tr>
                  ) : (
                    filteredJobs.map((job) => (
                      <tr
                        key={job.jobId}
                        className="hover:bg-slate-50/70 dark:hover:bg-[#182132]/50 transition-colors"
                      >
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {job.jobId}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                          {job.pcId}
                        </td>
                        <td className="py-2.5 px-4 max-w-[240px]">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                            {job.jobName || job.files[0]?.originalFilename || job.jobId}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {job.customerName || 'Walk-in'} · {job.files.length} file(s)
                          </div>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-semibold uppercase ${
                              job.status === 'completed'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : job.status === 'failed' || job.status === 'cancelled'
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-blue-600 dark:text-blue-400'
                            }`}
                          >
                            {job.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatDateTime(job.createdAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="lg:col-span-4 bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-5 space-y-5 self-start">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Server className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Cloud Backend &amp; Maintenance
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Read-only endpoint diagnostics and server maintenance actions.
              </p>
            </div>

            <dl className="space-y-3 text-xs border-t border-slate-200 dark:border-[#243044] pt-4">
              <div className="space-y-0.5">
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">API Origin</dt>
                <dd className="font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all">
                  {resolvedApiOrigin || 'Same-origin'}
                </dd>
              </div>
              <div className="space-y-0.5">
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                  Realtime WebSocket
                </dt>
                <dd className="font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all">
                  {resolvedWsUrl || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                  CORS Allowlist Mode
                </dt>
                <dd className="font-mono text-[11px] text-slate-800 dark:text-slate-200">
                  {overview?.health.strictCorsConfigured ? 'Explicit Allowlist' : 'Vercel + Default'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                  Last Verified
                </dt>
                <dd className="font-mono tabular-nums text-[11px] text-slate-800 dark:text-slate-200">
                  {formatDateTime(overview?.health.timestamp)}
                </dd>
              </div>
            </dl>

            <div className="pt-4 border-t border-slate-200 dark:border-[#243044] space-y-2.5">
              <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                Expired File Sweep
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Immediately delete expired temporary upload files across all counter stations without waiting for the scheduled cleanup interval.
              </p>
              <button
                type="button"
                disabled={runningCleanup}
                onClick={() => void handleRunExpiredCleanup()}
                className="w-full h-9 px-3.5 rounded-lg border border-slate-300 dark:border-[#2B3950] bg-slate-50 dark:bg-[#0D1117] hover:bg-slate-100 dark:hover:bg-[#1C2536] text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {runningCleanup ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>{runningCleanup ? 'Running Cleanup...' : 'Run Expired File Cleanup'}</span>
              </button>
            </div>
          </section>
        </div>
      </main>

      <ConfirmDialog
        open={Boolean(confirmDialogConfig)}
        title={confirmDialogConfig?.title || ''}
        description={confirmDialogConfig?.description || ''}
        confirmLabel={confirmDialogConfig?.confirmLabel || 'Confirm'}
        destructive={confirmDialogConfig?.destructive}
        busy={actionBusy}
        onCancel={() => {
          if (!actionBusy) setPendingAction(null);
        }}
        onConfirm={() => void handleConfirmPendingAction()}
      />
    </div>
  );
};
