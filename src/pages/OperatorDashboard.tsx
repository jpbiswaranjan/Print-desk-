import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  FolderUp,
  HardDrive,
  Image as ImageIcon,
  Inbox,
  Keyboard,
  Layers,
  Loader2,
  Menu,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import {
  isValidPcId,
  sanitizePcId,
  type DeviceIdentityInfo,
  type JobStatus,
  type JobType,
  type OfflineCause,
  type PcStationConfig,
  type PcStationSummary,
  type PrinterDevice,
  type PrintJobRecord,
  type ServiceStatusReport,
} from '../shared/types';
import {
  apiUrl,
  checkBackendHealth,
  clearAllStationDocumentsApi,
  clearCompletedQueue,
  deleteJob,
  fetchStationBootstrap,
  fetchStationJobs,
  fetchStationsList,
  getPublicUploadOrigin,
  getWebSocketUrl,
  registerNewStation,
  saveStationSettings,
  sendStationHeartbeat,
  updateJobStatus,
} from '../services/api';
import { discoverPrinters, isElectronDesktopRuntime } from '../services/printEngine';
import {
  persistLocalBoundPcId,
  resolveLocalDeviceIdentity,
} from '../services/deviceIdentity';
import { PrintPreviewModal } from '../components/PrintPreviewModal';
import { LocalImportModal } from '../components/LocalImportModal';
import { SettingsView, type SettingsTabKey } from '../components/SettingsView';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { LiveClockCard } from '../components/LiveClockCard';
import { PrintingHistorySection } from '../components/PrintingHistorySection';
import { DeviceRegistrationPanel } from '../components/DeviceRegistrationPanel';
import { PrintDeskLogo } from '../components/PrintDeskLogo';
import { ShortcutHelpModal } from '../components/ShortcutHelpModal';
import {
  OperatorGreeting,
  USERNAME_UPDATED_EVENT,
  loadStoredOperatorUsername,
  saveStoredOperatorUsername,
} from '../components/OperatorGreeting';
import { usePreferences } from '../context/PreferencesContext';
import { useShortcutCommand, useShortcuts, type ShortcutCommandId } from '../context/ShortcutContext';
import type { DashboardInitState } from '../components/StartupParticleTransition';

export type NavSection = 'queue' | 'station_qr' | 'local_import' | 'printers' | 'settings';
type ActiveQueueFilter = 'all' | 'cloud' | 'local';

interface OperatorDashboardProps {
  onOpenCustomerPreview: (pcId: string, uploadCode: string) => void;
  onNavigateAdmin?: () => void;
  initialNav?: NavSection;
  initialSettingsTab?: SettingsTabKey;
  onInitStateChange?: (state: DashboardInitState) => void;
}

function formatTime12Hour(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

function isHistoryStatus(status: JobStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}

export const OperatorDashboard: React.FC<OperatorDashboardProps> = ({
  onOpenCustomerPreview,
  onNavigateAdmin,
  initialNav = 'queue',
  initialSettingsTab = 'station',
  onInitStateChange,
}) => {
  const [deviceIdentity, setDeviceIdentity] = useState<DeviceIdentityInfo | null>(null);
  const [identityResolved, setIdentityResolved] = useState(false);
  const [localBoundPcId, setLocalBoundPcId] = useState<string | null>(null);
  const [activePcId, setActivePcId] = useState<string | null>(null);
  const [registrationMode, setRegistrationMode] = useState(false);
  const [registeringPc, setRegisteringPc] = useState(false);
  const [registrationError, setRegistrationError] = useState<string | null>(null);

  const { preferences, setTheme, toggleSidebar } = usePreferences();
  const { setHelpOpen, getCombo } = useShortcuts();
  const theme = preferences.theme;

  const [operatorUsername, setOperatorUsername] = useState<string>(loadStoredOperatorUsername);
  const [activeNav, setActiveNav] = useState<NavSection>(initialNav);
  const [settingsTab, setSettingsTab] = useState<SettingsTabKey>(initialSettingsTab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setActiveNav(initialNav);
  }, [initialNav]);

  useEffect(() => {
    setSettingsTab(initialSettingsTab);
  }, [initialSettingsTab]);

  const [station, setStation] = useState<PcStationConfig | null>(null);
  const [stations, setStations] = useState<PcStationSummary[]>([]);
  const [jobs, setJobs] = useState<PrintJobRecord[]>([]);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(
    null
  );

  // Real 3-Layer Service Status (NEVER defaults to online!)
  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [healthCheck, setHealthCheck] = useState<{
    checked: boolean;
    ok: boolean;
    latencyMs?: number;
    error?: string;
    checkedAt: string;
  }>({
    checked: false,
    ok: false,
    checkedAt: new Date().toISOString(),
  });
  const [wsConnected, setWsConnected] = useState(false);
  const [togglingUploads, setTogglingUploads] = useState(false);

  // Printers state
  const [printers, setPrinters] = useState<PrinterDevice[]>([]);
  const [printerNotice, setPrinterNotice] = useState<string | undefined>(undefined);
  const [bwPrinterDraft, setBwPrinterDraft] = useState('');
  const [colorPrinterDraft, setColorPrinterDraft] = useState('');
  const [samePrinterDraft, setSamePrinterDraft] = useState(false);
  const [savingPrinters, setSavingPrinters] = useState(false);

  // Active Queue filters
  const [queueFilter, setQueueFilter] = useState<ActiveQueueFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Add new PC station form
  const [showAddPcForm, setShowAddPcForm] = useState(false);
  const [newPcIdInput, setNewPcIdInput] = useState('');
  const [newPcLabelInput, setNewPcLabelInput] = useState('');

  // Modals & confirmations
  const [previewJob, setPreviewJob] = useState<PrintJobRecord | null>(null);
  const [localImportModalState, setLocalImportModalState] = useState<{
    open: boolean;
    mode: JobType;
    files: File[];
  }>({ open: false, mode: 'document', files: [] });
  const [confirmClearDocuments, setConfirmClearDocuments] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [confirmRemoveJob, setConfirmRemoveJob] = useState<PrintJobRecord | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const wsRef = useRef<WebSocket | null>(null);
  const activePcIdRef = useRef<string | null>(activePcId);
  const loadRequestSeqRef = useRef<number>(0);
  const queueSearchInputRef = useRef<HTMLInputElement | null>(null);
  activePcIdRef.current = activePcId;

  const showToast = useCallback((type: 'info' | 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4000);
  }, []);

  const handleInstantThemeChange = useCallback(
    (nextTheme: 'dark' | 'light') => {
      setTheme(nextTheme);
      if (station && station.theme !== nextTheme) {
        setStation((prev) => (prev ? { ...prev, theme: nextTheme } : prev));
        void saveStationSettings(station.pcId, { theme: nextTheme }).catch(() => {
          // PreferencesContext already persisted it immediately
        });
      }
    },
    [setTheme, station]
  );

  const handleOperatorUsernameChange = useCallback((nextName: string) => {
    const saved = saveStoredOperatorUsername(nextName);
    setOperatorUsername(saved);
  }, []);

  useEffect(() => {
    const syncName = () => setOperatorUsername(loadStoredOperatorUsername());
    window.addEventListener(USERNAME_UPDATED_EVENT, syncName);
    window.addEventListener('storage', syncName);
    return () => {
      window.removeEventListener(USERNAME_UPDATED_EVENT, syncName);
      window.removeEventListener('storage', syncName);
    };
  }, []);

  // Clear all station-scoped in-memory state atomically so switching stations NEVER mixes queues or printers
  const resetStationScopedState = useCallback(() => {
    setStation(null);
    setJobs([]);
    setPreviewJob(null);
    setQrDataUrl('');
    setSearchQuery('');
    setQueueFilter('all');
    setBwPrinterDraft('');
    setColorPrinterDraft('');
    setSamePrinterDraft(false);
    setWsConnected(false);
  }, []);

  const refreshPrinters = useCallback(async () => {
    const res = await discoverPrinters();
    setPrinters(res.printers);
    setPrinterNotice(res.notice);
  }, []);

  const verifyBackendHealth = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setBrowserOnline(false);
      setHealthCheck({
        checked: true,
        ok: false,
        error: 'This PC is offline or disconnected from the network.',
        checkedAt: new Date().toISOString(),
      });
      return false;
    }

    setBrowserOnline(true);
    const res = await checkBackendHealth();
    setHealthCheck({
      checked: true,
      ok: Boolean(res.ok),
      latencyMs: res.latencyMs,
      error: res.error,
      checkedAt: res.timestamp || new Date().toISOString(),
    });
    return Boolean(res.ok);
  }, []);

  const loadStationWorkspace = useCallback(
    async (pcIdToLoad: string | null) => {
      const reqId = ++loadRequestSeqRef.current;
      setRefreshing(true);
      try {
        const healthy = await verifyBackendHealth();
        if (reqId !== loadRequestSeqRef.current) return;
        if (!healthy) {
          setBootstrapping(false);
          setRefreshing(false);
          return;
        }

        if (!pcIdToLoad || !isValidPcId(pcIdToLoad)) {
          const availableStations = await fetchStationsList();
          if (reqId !== loadRequestSeqRef.current) return;
          setStations(availableStations);
          setStation(null);
          setJobs([]);
          setRegistrationMode(true);
          return;
        }

        try {
          const data = await fetchStationBootstrap(pcIdToLoad);
          if (reqId !== loadRequestSeqRef.current) return;

          setStation(data.station);
          setJobs(data.jobs);
          setStations(data.stations);
          setBwPrinterDraft(data.station.bwPrinter);
          setColorPrinterDraft(data.station.colorPrinter);
          setSamePrinterDraft(data.station.samePrinter);
          setRegistrationMode(false);
          setRegistrationError(null);

          try {
            const updated = await sendStationHeartbeat(data.station.pcId, true);
            if (reqId === loadRequestSeqRef.current) {
              setStation(updated);
            }
          } catch {
            // WS heartbeat also keeps station online
          }
        } catch (bootstrapErr: unknown) {
          if (reqId !== loadRequestSeqRef.current) return;
          const errMsg =
            bootstrapErr instanceof Error ? bootstrapErr.message : 'Unable to load station.';
          if (errMsg.toLowerCase().includes('not registered')) {
            const availableStations = await fetchStationsList().catch(() => []);
            if (reqId !== loadRequestSeqRef.current) return;
            setStations(availableStations);
            resetStationScopedState();
            setActivePcId(null);
            setLocalBoundPcId(null);
            await persistLocalBoundPcId(null);
            setRegistrationError(
              `Previously saved station "${pcIdToLoad}" was not found on the server. Register this PC or bind an existing station below.`
            );
            setRegistrationMode(true);
            return;
          }
          throw bootstrapErr;
        }
      } catch (err: unknown) {
        if (reqId !== loadRequestSeqRef.current) return;
        setHealthCheck({
          checked: true,
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to reach cloud print server.',
          checkedAt: new Date().toISOString(),
        });
      } finally {
        if (reqId === loadRequestSeqRef.current) {
          setBootstrapping(false);
          setRefreshing(false);
        }
      }
    },
    [resetStationScopedState, verifyBackendHealth]
  );

  // Resolve local device identity once on startup (Windows Native vs Browser Preview)
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const identity = await resolveLocalDeviceIdentity();
      if (cancelled) return;
      setDeviceIdentity(identity);
      setLocalBoundPcId(identity.boundPcId);
      setActivePcId(identity.boundPcId);
      setRegistrationMode(!identity.boundPcId);
      setIdentityResolved(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load workspace whenever activePcId changes (after local device identity resolves)
  useEffect(() => {
    if (!identityResolved) return;
    setBootstrapping(true);
    void loadStationWorkspace(activePcId);
    void refreshPrinters();
  }, [activePcId, identityResolved, loadStationWorkspace, refreshPrinters]);

  // Emit real initialization state to the StartupParticleTransition overlay
  useEffect(() => {
    if (!onInitStateChange) return;

    const retry = () => {
      setBootstrapping(true);
      void loadStationWorkspace(activePcIdRef.current);
    };

    if (!identityResolved) {
      onInitStateChange({
        status: 'initializing',
        message: 'Setting up your counter station',
        retry,
      });
      return;
    }

    if (bootstrapping) {
      onInitStateChange({
        status: 'initializing',
        message: 'Preparing your workspace',
        retry,
      });
      return;
    }

    if (!healthCheck.ok) {
      onInitStateChange({
        status: 'error',
        message: 'Unable to connect to PrintDesk Cloud',
        error:
          healthCheck.error ||
          'Unable to reach the cloud print backend. Retry or continue in offline mode.',
        retry,
      });
      return;
    }

    onInitStateChange({
      status: 'ready',
      message: 'Preparing your workspace',
      retry,
    });
  }, [
    bootstrapping,
    healthCheck.error,
    healthCheck.ok,
    identityResolved,
    loadStationWorkspace,
    onInitStateChange,
  ]);

  // Real-time browser online/offline listeners + 10s verified backend health polling
  useEffect(() => {
    if (!identityResolved) return;

    const onOnline = () => {
      setBrowserOnline(true);
      void loadStationWorkspace(activePcIdRef.current);
    };
    const onOffline = () => {
      setBrowserOnline(false);
      setWsConnected(false);
      setHealthCheck({
        checked: true,
        ok: false,
        error: 'Network adapter offline on this counter PC.',
        checkedAt: new Date().toISOString(),
      });
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const timer = window.setInterval(async () => {
      const ok = await verifyBackendHealth();
      if (ok) {
        const currentPc = activePcIdRef.current;
        try {
          if (currentPc) {
            const [latestJobs, latestStations] = await Promise.all([
              fetchStationJobs(currentPc),
              fetchStationsList(),
            ]);
            if (activePcIdRef.current === currentPc) {
              setJobs(latestJobs);
            }
            setStations(latestStations);
          } else {
            const latestStations = await fetchStationsList();
            setStations(latestStations);
          }
        } catch {
          // health check will reflect disconnection on next cycle
        }
      }
    }, 10_000);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.clearInterval(timer);
    };
  }, [identityResolved, loadStationWorkspace, verifyBackendHealth]);

  // Live WebSocket station registration & heartbeat (only when a registered station is active)
  useEffect(() => {
    if (!activePcId || registrationMode) {
      setWsConnected(false);
      return;
    }

    let closedByCleanup = false;
    let reconnectTimer: number | null = null;
    let heartbeatTimer: number | null = null;
    let reconnectAttempt = 0;

    let hadConnectedOnce = false;
    let lastServerActivityAt = Date.now();

    const scheduleReconnect = () => {
      if (closedByCleanup) return;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      const jitterMs = Math.floor(Math.random() * 600);
      const delayMs = Math.min(15_000, 2000 * Math.pow(1.6, reconnectAttempt)) + jitterMs;
      reconnectAttempt += 1;
      reconnectTimer = window.setTimeout(connectWs, Math.round(delayMs));
    };

    const connectWs = () => {
      if (closedByCleanup) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setWsConnected(false);
        return;
      }
      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN ||
          wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      let ws: WebSocket;
      try {
        ws = new WebSocket(getWebSocketUrl());
      } catch {
        setWsConnected(false);
        scheduleReconnect();
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        if (closedByCleanup || wsRef.current !== ws) {
          ws.close();
          return;
        }
        reconnectAttempt = 0;
        lastServerActivityAt = Date.now();
        ws.send(JSON.stringify({ type: 'register_station', pcId: activePcId }));

        if (heartbeatTimer) window.clearInterval(heartbeatTimer);
        heartbeatTimer = window.setInterval(() => {
          if (wsRef.current !== ws) return;
          if (Date.now() - lastServerActivityAt > 35_000) {
            // Stale/zombie socket (e.g. Cloud Run instance recycle) — force clean reconnect
            try {
              ws.close();
            } catch {
              // ignore
            }
            return;
          }
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'heartbeat', pcId: activePcId }));
          }
        }, 10_000);
      };

      ws.onmessage = (ev) => {
        if (wsRef.current !== ws) return;
        lastServerActivityAt = Date.now();
        try {
          const msg = JSON.parse(ev.data);
          const eventName = msg.event || msg.type;
          const payload = msg.payload ?? msg;

          if (eventName === 'station:connected') {
            if (payload?.pcId === activePcId) {
              setWsConnected(true);
              if (hadConnectedOnce) {
                // Re-sync queue after a reconnect so no QR uploads or approvals were missed
                void fetchStationJobs(activePcId)
                  .then((freshJobs) => {
                    if (!closedByCleanup) setJobs(freshJobs);
                  })
                  .catch(() => {
                    // ignore transient resync error
                  });
              }
              hadConnectedOnce = true;
            }
          } else if (eventName === 'station:not_found') {
            setWsConnected(false);
          } else if (eventName === 'job:created' || eventName === 'job_created') {
            const incoming = (payload.job || payload) as PrintJobRecord;
            if (incoming?.jobId && incoming.pcId === activePcId) {
              setJobs((prev) => [incoming, ...prev.filter((j) => j.jobId !== incoming.jobId)]);
              if (incoming.source === 'cloud') {
                showToast('info', `New QR print job ${incoming.jobId} received on ${incoming.pcId}`);
              }
            }
          } else if (
            eventName === 'job:updated' ||
            eventName === 'job_updated' ||
            eventName === 'job:approved' ||
            eventName === 'job:rejected'
          ) {
            const updated = (payload.job || payload) as PrintJobRecord;
            if (updated?.jobId && updated.pcId === activePcId) {
              setJobs((prev) => prev.map((j) => (j.jobId === updated.jobId ? updated : j)));
              setPreviewJob((curr) => (curr?.jobId === updated.jobId ? updated : curr));
              if (eventName === 'job:approved') {
                showToast('success', `Remote approval received for job ${updated.jobId}`);
              } else if (eventName === 'job:rejected') {
                showToast('info', `Job ${updated.jobId} was rejected remotely and will not print.`);
              }
            }
          } else if (eventName === 'job:deleted' || eventName === 'job_deleted') {
            const deletedId = payload.jobId;
            if (deletedId) {
              setJobs((prev) => prev.filter((j) => j.jobId !== deletedId));
            }
          } else if (eventName === 'queue:synced' && Array.isArray(payload)) {
            setJobs(payload as PrintJobRecord[]);
          } else if (eventName === 'station:updated' || eventName === 'station_updated') {
            const updatedStation = (payload.station || payload) as PcStationConfig;
            if (updatedStation?.pcId === activePcId) {
              setStation(updatedStation);
            }
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        wsRef.current = null;
        setWsConnected(false);
        if (heartbeatTimer) {
          window.clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        scheduleReconnect();
      };

      ws.onerror = () => {
        if (wsRef.current !== ws) return;
        setWsConnected(false);
      };
    };

    const ensureConnected = () => {
      if (closedByCleanup) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED) {
        reconnectAttempt = 0;
        if (reconnectTimer) window.clearTimeout(reconnectTimer);
        connectWs();
      } else if (
        wsRef.current.readyState === WebSocket.OPEN &&
        Date.now() - lastServerActivityAt > 25_000
      ) {
        wsRef.current.send(JSON.stringify({ type: 'heartbeat', pcId: activePcId }));
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        ensureConnected();
      }
    };

    connectWs();
    window.addEventListener('online', ensureConnected);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const markOfflineOnUnload = () => {
      try {
        void fetch(apiUrl(`/api/stations/${encodeURIComponent(activePcId)}/heartbeat`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ online: false }),
          keepalive: true,
        });
      } catch {
        // ignore
      }
    };

    window.addEventListener('pagehide', markOfflineOnUnload);

    return () => {
      closedByCleanup = true;
      window.removeEventListener('online', ensureConnected);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', markOfflineOnUnload);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (heartbeatTimer) window.clearInterval(heartbeatTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [activePcId, registrationMode, showToast]);

  // Strict, honest 3-layer Service Status Report
  const serviceStatus: ServiceStatusReport = useMemo(() => {
    if (!browserOnline) {
      return {
        online: false,
        checking: false,
        cause: 'pc_offline' as OfflineCause,
        headline: 'PRINTING SERVICE OFFLINE',
        detail:
          'This counter PC has no internet connection. Customers currently cannot submit files.',
        checkedAt: healthCheck.checkedAt,
      };
    }

    if (!healthCheck.checked) {
      return {
        online: false,
        checking: true,
        cause: 'checking' as OfflineCause,
        headline: 'VERIFYING SERVICE...',
        detail: 'Checking cloud database and upload service connectivity.',
        checkedAt: healthCheck.checkedAt,
      };
    }

    if (!healthCheck.ok) {
      return {
        online: false,
        checking: false,
        cause: 'cloud_offline' as OfflineCause,
        headline: 'PRINTING SERVICE OFFLINE',
        detail:
          healthCheck.error ||
          'Cloud print backend or database is unreachable. Customers currently cannot submit files.',
        checkedAt: healthCheck.checkedAt,
      };
    }

    if (!activePcId || registrationMode) {
      return {
        online: false,
        checking: false,
        cause: 'upload_service_unavailable' as OfflineCause,
        headline: 'SETUP REQUIRED',
        detail: 'Register this PC or bind an existing station to start accepting QR uploads.',
        latencyMs: healthCheck.latencyMs,
        checkedAt: healthCheck.checkedAt,
      };
    }

    if (station && !station.uploadsEnabled) {
      return {
        online: false,
        checking: false,
        cause: 'service_paused' as OfflineCause,
        headline: 'PRINTING SERVICE OFFLINE',
        detail:
          'QR upload service is manually paused on this PC. Customers currently cannot submit files.',
        latencyMs: healthCheck.latencyMs,
        checkedAt: healthCheck.checkedAt,
      };
    }

    if (!wsConnected) {
      return {
        online: false,
        checking: false,
        cause: 'upload_service_unavailable' as OfflineCause,
        headline: 'PRINTING SERVICE OFFLINE',
        detail:
          'Live upload channel to this counter PC is disconnected. Reconnecting automatically...',
        latencyMs: healthCheck.latencyMs,
        checkedAt: healthCheck.checkedAt,
      };
    }

    return {
      online: true,
      checking: false,
      cause: 'none' as OfflineCause,
      headline: 'ONLINE',
      detail: `Counter ${activePcId} verified connected (${healthCheck.latencyMs ?? 0} ms) and accepting QR uploads.`,
      latencyMs: healthCheck.latencyMs,
      checkedAt: healthCheck.checkedAt,
    };
  }, [activePcId, browserOnline, healthCheck, registrationMode, station, wsConnected]);

  // Permanent QR URL — never expires or changes across restarts / document wipes
  const permanentUploadUrl = useMemo(() => {
    if (!station) return '';
    return `${getPublicUploadOrigin()}/upload/${encodeURIComponent(
      station.pcId
    )}/${encodeURIComponent(station.uploadCode)}`;
  }, [station]);

  useEffect(() => {
    if (!permanentUploadUrl) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(permanentUploadUrl, {
      width: 480,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0D1117', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [permanentUploadUrl]);

  const handleCopyPermanentUrl = async () => {
    if (!permanentUploadUrl) return;
    await navigator.clipboard.writeText(permanentUploadUrl);
    setCopiedUrl(true);
    showToast('success', `Permanent QR link for ${activePcId} copied to clipboard.`);
    window.setTimeout(() => setCopiedUrl(false), 2000);
  };

  const handleToggleUploadsEnabled = async () => {
    if (!station || togglingUploads) return;
    setTogglingUploads(true);
    try {
      const nextEnabled = !station.uploadsEnabled;
      const updated = await saveStationSettings(station.pcId, {
        uploadsEnabled: nextEnabled,
      });
      setStation(updated);
      showToast(
        nextEnabled ? 'success' : 'info',
        nextEnabled
          ? `${station.pcId} is now ONLINE and accepting customer QR uploads.`
          : `${station.pcId} set to OFFLINE. Customers cannot upload until resumed.`
      );
      const list = await fetchStationsList();
      setStations(list);
    } catch (err: unknown) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Unable to update station availability.'
      );
    } finally {
      setTogglingUploads(false);
    }
  };

  const handleSavePrinters = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!station) return;
    setSavingPrinters(true);
    try {
      const updated = await saveStationSettings(station.pcId, {
        bwPrinter: bwPrinterDraft.trim(),
        colorPrinter: samePrinterDraft ? bwPrinterDraft.trim() : colorPrinterDraft.trim(),
        samePrinter: samePrinterDraft,
      });
      setStation(updated);
      showToast('success', `Printer routing saved for ${station.pcId}.`);
    } catch (err: unknown) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Unable to save printer settings.'
      );
    } finally {
      setSavingPrinters(false);
    }
  };

  const handleSwitchActiveStation = useCallback(
    (nextPcId: string) => {
      const cleaned = sanitizePcId(nextPcId);
      if (!isValidPcId(cleaned)) return;
      if (cleaned === activePcId && station && !registrationMode) return;
      resetStationScopedState();
      setRegistrationMode(false);
      setActivePcId(cleaned);
    },
    [activePcId, registrationMode, resetStationScopedState, station]
  );

  const handleRegisterThisPc = async (params: {
    pcId: string;
    displayName: string;
    shopName: string;
  }) => {
    setRegisteringPc(true);
    setRegistrationError(null);
    try {
      const data = await registerNewStation(params);
      const updatedIdentity = await persistLocalBoundPcId(data.station.pcId);
      setDeviceIdentity(updatedIdentity);
      setLocalBoundPcId(data.station.pcId);
      resetStationScopedState();
      setActivePcId(data.station.pcId);
      setStation(data.station);
      setJobs(data.jobs);
      setStations(data.stations);
      setBwPrinterDraft(data.station.bwPrinter);
      setColorPrinterDraft(data.station.colorPrinter);
      setSamePrinterDraft(data.station.samePrinter);
      setRegistrationMode(false);
      setActiveNav('queue');
      showToast(
        'success',
        `Registered permanent station ${data.station.pcId} for this PC with its own permanent QR code.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to register this PC.';
      setRegistrationError(msg);
      showToast('error', msg);
    } finally {
      setRegisteringPc(false);
    }
  };

  const handleBindExistingStationToThisPc = async (pcIdToBind: string) => {
    const cleaned = sanitizePcId(pcIdToBind);
    if (!isValidPcId(cleaned)) return;
    setRegisteringPc(true);
    setRegistrationError(null);
    try {
      const updatedIdentity = await persistLocalBoundPcId(cleaned);
      setDeviceIdentity(updatedIdentity);
      setLocalBoundPcId(cleaned);
      resetStationScopedState();
      setRegistrationMode(false);
      setActivePcId(cleaned);
      setActiveNav('queue');
      showToast(
        'success',
        `Bound this installation to existing permanent station ${cleaned}. Existing QR code and history preserved.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to bind station to this PC.';
      setRegistrationError(msg);
      showToast('error', msg);
    } finally {
      setRegisteringPc(false);
    }
  };

  const handleCreateAdditionalStation = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizePcId(newPcIdInput);
    if (!isValidPcId(cleaned)) {
      showToast('error', 'PC ID must be 2–24 letters, numbers, hyphens, or underscores.');
      return;
    }
    const label = newPcLabelInput.trim() || `${cleaned} Counter PC`;
    try {
      const data = await registerNewStation({
        pcId: cleaned,
        displayName: label,
        shopName: station?.shopName || 'PrintDesk Cyber Café',
      });
      setShowAddPcForm(false);
      setNewPcIdInput('');
      setNewPcLabelInput('');
      setStations(data.stations);
      resetStationScopedState();
      setRegistrationMode(false);
      setActivePcId(data.station.pcId);
      setStation(data.station);
      setJobs(data.jobs);
      setBwPrinterDraft(data.station.bwPrinter);
      setColorPrinterDraft(data.station.colorPrinter);
      setSamePrinterDraft(data.station.samePrinter);
      showToast('success', `Registered permanent station ${data.station.pcId}.`);
    } catch (err: unknown) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Unable to register permanent station.'
      );
    }
  };

  // Dedicated Clear History action (clears Completed / Failed / Cancelled history only)
  const handleConfirmClearHistory = async () => {
    if (!station) return;
    setConfirmClearHistory(false);
    try {
      const res = await clearCompletedQueue(station.pcId);
      setJobs(res.jobs);
      showToast(
        'success',
        `Cleared ${res.clearedJobs} printing history ${res.clearedJobs === 1 ? 'entry' : 'entries'}. Active queue and permanent QR untouched.`
      );
    } catch (err: unknown) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Unable to clear printing history.'
      );
    }
  };

  // Wipe temporary document files on disk while strictly preserving Printing History & Permanent QR!
  const handleClearAllDocuments = async () => {
    if (!station) return;
    setConfirmClearDocuments(false);
    try {
      const res = await clearAllStationDocumentsApi(station.pcId);
      setJobs(res.jobs);
      showToast(
        'success',
        `Wiped ${res.deletedFiles} temporary ${res.deletedFiles === 1 ? 'file' : 'files'}. Printing History metadata and ${station.pcId} permanent QR preserved.`
      );
    } catch (err: unknown) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Unable to wipe temporary files.'
      );
    }
  };

  const handleCancelJob = async (job: PrintJobRecord) => {
    try {
      const updated = await updateJobStatus(job.pcId, job.jobId, { status: 'cancelled' });
      setJobs((prev) => prev.map((j) => (j.jobId === updated.jobId ? updated : j)));
      showToast('info', `Cancelled job ${job.jobId} and moved it to Printing History.`);
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Failed to cancel job.');
    }
  };

  const handleConfirmRemoveJob = async () => {
    if (!confirmRemoveJob) return;
    const target = confirmRemoveJob;
    setConfirmRemoveJob(null);
    try {
      await deleteJob(target.pcId, target.jobId);
      setJobs((prev) => prev.filter((j) => j.jobId !== target.jobId));
      showToast('success', `Removed job ${target.jobId} and deleted its temporary files.`);
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Failed to delete job.');
    }
  };

  const handlePrintQrPoster = () => {
    if (!station || !permanentUploadUrl || !qrDataUrl) return;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.opacity = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) return;

    const escapeHtml = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    doc.open();
    doc.write(`<!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>PrintDesk Counter QR - ${escapeHtml(station.pcId)}</title>
          <style>
            @page { size: A5 portrait; margin: 12mm; }
            body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; text-align: center; padding: 12mm 6mm; }
            .card { border: 2px solid #0f172a; border-radius: 16px; padding: 24px; max-width: 120mm; margin: 0 auto; }
            h1 { margin: 0 0 6px; font-size: 22px; }
            .sub { color: #334155; font-size: 13px; margin: 0 0 16px; }
            .pc { display: inline-block; font-family: monospace; font-size: 15px; font-weight: 700; padding: 4px 12px; border: 1.5px solid #0f172a; border-radius: 6px; margin-bottom: 18px; }
            .qr { display: inline-block; padding: 14px; border: 1px solid #cbd5e1; border-radius: 12px; background: #fff; }
            .qr img { width: 220px; height: 220px; display: block; }
            .url { font-family: monospace; font-size: 10px; color: #475569; word-break: break-all; margin-top: 16px; }
            .steps { text-align: left; font-size: 12px; color: #1e293b; margin: 18px auto 0; max-width: 96mm; line-height: 1.6; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>${escapeHtml(station.shopName)}</h1>
            <p class="sub">Scan QR Code to Send Documents, Photos &amp; ID Cards for Printing</p>
            <div class="pc">STATION: ${escapeHtml(station.pcId)}</div>
            <div class="qr"><img src="${qrDataUrl}" alt="Counter QR Code" /></div>
            <div class="steps">
              1. Scan this permanent QR code with your phone camera.<br/>
              2. Select PDF, photo, or ID card front &amp; back.<br/>
              3. Choose B&amp;W or Color, copies, and tap Send Print Job.
            </div>
            <p class="url">${escapeHtml(permanentUploadUrl)}</p>
          </div>
        </body>
      </html>`);
    doc.close();
    window.setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => iframe.remove(), 1200);
    }, 150);
  };

  // Split jobs cleanly into Active Print Queue vs. Lower Printing History
  const activeQueueJobs = useMemo(
    () => jobs.filter((j) => !isHistoryStatus(j.status)),
    [jobs]
  );
  const historyJobs = useMemo(
    () => jobs.filter((j) => isHistoryStatus(j.status)),
    [jobs]
  );

  const metrics = useMemo(() => {
    const pending = activeQueueJobs.length;
    const cloudActive = activeQueueJobs.filter((j) => j.source === 'cloud').length;
    const localActive = activeQueueJobs.filter((j) => j.source === 'local').length;
    const totalCloud = jobs.filter((j) => j.source === 'cloud').length;
    return {
      pending,
      cloudActive,
      localActive,
      totalCloud,
      history: historyJobs.length,
    };
  }, [activeQueueJobs, historyJobs.length, jobs]);

  const filteredActiveJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeQueueJobs.filter((job) => {
      if (queueFilter === 'cloud' && job.source !== 'cloud') return false;
      if (queueFilter === 'local' && job.source !== 'local') return false;
      if (!q) return true;
      return (
        job.jobId.toLowerCase().includes(q) ||
        (job.customerName || '').toLowerCase().includes(q) ||
        (job.jobName || '').toLowerCase().includes(q) ||
        job.files.some((f) => f.originalFilename.toLowerCase().includes(q))
      );
    });
  }, [activeQueueJobs, queueFilter, searchQuery]);

  const renderActiveStatusText = (status: JobStatus) => {
    switch (status) {
      case 'pending_review':
        return <span className="text-amber-600 dark:text-amber-400 font-semibold">Pending Review</span>;
      case 'receiving':
        return <span className="text-blue-600 dark:text-blue-400 font-semibold">Receiving</span>;
      case 'printing':
        return <span className="text-blue-600 dark:text-blue-400 font-semibold">Printing</span>;
      default:
        return <span className="text-slate-500 font-medium">{status}</span>;
    }
  };

  const navigateSection = useCallback(
    (section: NavSection, targetSettingsTab?: SettingsTabKey) => {
      if (targetSettingsTab) {
        setSettingsTab(targetSettingsTab);
      }
      setActiveNav(section);
      if (activePcId && station) {
        setRegistrationMode(false);
      }
      setMobileMenuOpen(false);
    },
    [activePcId, station]
  );

  const openQuickImportModal = useCallback(() => {
    if (!station) return;
    setLocalImportModalState({
      open: true,
      mode: 'document',
      files: [],
    });
  }, [station]);

  // Bind global keyboard shortcuts to the exact same command handlers used by buttons
  useShortcutCommand('nav.queue', () => navigateSection('queue'));
  useShortcutCommand('nav.station_qr', () => navigateSection('station_qr'));
  useShortcutCommand('nav.local_import', () => navigateSection('local_import'));
  useShortcutCommand('nav.printers', () => navigateSection('printers'));
  useShortcutCommand('nav.settings', () => navigateSection('settings'));
  useShortcutCommand('action.search', () => {
    navigateSection('queue');
    window.requestAnimationFrame(() => {
      queueSearchInputRef.current?.focus();
      queueSearchInputRef.current?.select();
    });
  });
  useShortcutCommand('action.quick_import', openQuickImportModal);
  useShortcutCommand('action.refresh', () => {
    void loadStationWorkspace(activePcId);
  });
  useShortcutCommand('action.toggle_sidebar', toggleSidebar);
  useShortcutCommand('action.toggle_theme', () => {
    handleInstantThemeChange(theme === 'dark' ? 'light' : 'dark');
  });
  useShortcutCommand('action.dismiss', () => {
    if (previewJob) {
      setPreviewJob(null);
      return;
    }
    if (localImportModalState.open) {
      setLocalImportModalState({ open: false, mode: 'document', files: [] });
      return;
    }
    if (mobileMenuOpen) {
      setMobileMenuOpen(false);
      return;
    }
    if (showAddPcForm) {
      setShowAddPcForm(false);
    }
  });

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    shortcutId: ShortcutCommandId;
    count?: number;
  }> = [
    { id: 'queue', label: 'Dashboard & Queue', icon: Layers, shortcutId: 'nav.queue', count: metrics.pending },
    { id: 'station_qr', label: 'Stations & Counter QR', icon: QrCode, shortcutId: 'nav.station_qr' },
    { id: 'local_import', label: 'Local Import', icon: FolderUp, shortcutId: 'nav.local_import' },
    { id: 'printers', label: 'Printers', icon: Printer, shortcutId: 'nav.printers' },
    { id: 'settings', label: 'Settings', icon: Settings, shortcutId: 'nav.settings' },
  ];

  const navTitle: Record<NavSection, string> = {
    queue: 'Counter Dashboard',
    station_qr: 'Stations & Counter QR',
    local_import: 'Local File Import',
    printers: 'Printer Routing',
    settings: 'Station Settings',
  };

  const sidebarCollapsed = preferences.sidebarCollapsed;

  return (
    <div className="min-h-screen bg-[#F3F5F8] dark:bg-[#0D1117] pd-canvas-bg text-slate-900 dark:text-slate-100 flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Utility Sidebar — Supports Full Width & Compact Desktop Rail */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen shrink-0 bg-white dark:bg-[#111722] border-r border-slate-200 dark:border-[#243044] flex flex-col transition-all duration-200 ${
          sidebarCollapsed ? 'w-[252px] lg:w-[76px]' : 'w-[252px]'
        } ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* App Emblem + Desktop Collapse Rail Toggle */}
        <div
          className={`h-14 border-b border-slate-200 dark:border-[#243044] flex items-center justify-between gap-2 shrink-0 ${
            sidebarCollapsed ? 'px-4 lg:px-3 lg:justify-center' : 'px-4'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <PrintDeskLogo size="sm" />
            <div className={`min-w-0 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
              <div className="text-sm font-bold tracking-tight leading-none">PrintDesk</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {isElectronDesktopRuntime() ? 'Windows Desktop Utility' : 'Counter Print Station'}
              </div>
            </div>
          </div>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1C2536] transition-colors"
              title={`Collapse sidebar (${getCombo('action.toggle_sidebar')})`}
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1C2536]"
            aria-label="Close sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Active Counter PC Identity Switcher */}
        <div
          className={`p-3.5 border-b border-slate-200 dark:border-[#243044] space-y-2 ${
            sidebarCollapsed ? 'lg:hidden' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {localBoundPcId && activePcId === localBoundPcId ? 'This PC Station' : 'Active Station'}
            </span>
            <button
              type="button"
              onClick={() => setShowAddPcForm((v) => !v)}
              className="text-[11px] font-medium pd-accent-text hover:underline inline-flex items-center gap-0.5"
            >
              <Plus className="w-3 h-3" />
              Register PC
            </button>
          </div>

          {deviceIdentity && (
            <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1">
              <span className="truncate">
                {deviceIdentity.runtime === 'electron_native'
                  ? `Windows: ${deviceIdentity.hostname || 'Native'}`
                  : 'Browser Preview'}
              </span>
              <span className="shrink-0 text-slate-400">{deviceIdentity.deviceFingerprint}</span>
            </div>
          )}

          {stations.length > 0 && activePcId ? (
            <div className="relative">
              <Monitor className="w-3.5 h-3.5 pd-accent-text absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                aria-label="Select Counter PC Identity"
                value={activePcId}
                onChange={(e) => handleSwitchActiveStation(e.target.value)}
                className="w-full h-9 pl-8 pr-3 text-xs font-mono font-semibold rounded-lg bg-slate-50 dark:bg-[#182132] border border-slate-300 dark:border-[#2B3950] text-slate-900 dark:text-slate-100"
              >
                {stations.map((s) => (
                  <option key={s.pcId} value={s.pcId}>
                    {s.pcId}
                    {s.pcId === localBoundPcId ? ' (This PC)' : ''} · {s.pendingJobs} queued
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setRegistrationMode(true)}
              className="pd-btn-primary w-full h-9 px-3 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Register This PC
            </button>
          )}

          {localBoundPcId && activePcId && activePcId !== localBoundPcId && (
            <button
              type="button"
              onClick={() => handleSwitchActiveStation(localBoundPcId)}
              className="w-full h-7 px-2 text-[11px] font-medium rounded-md border pd-accent-nav-active hover:underline truncate"
            >
              Return to This PC ({localBoundPcId})
            </button>
          )}

          {showAddPcForm && (
            <form
              onSubmit={handleCreateAdditionalStation}
              className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044] space-y-2"
            >
              <input
                type="text"
                required
                placeholder="PC ID (e.g. COUNTER-03)"
                value={newPcIdInput}
                onChange={(e) => setNewPcIdInput(e.target.value.toUpperCase())}
                className="w-full h-8 px-2.5 text-xs font-mono rounded bg-white dark:bg-[#141B28] border border-slate-300 dark:border-[#2B3950]"
              />
              <input
                type="text"
                placeholder="Station Label (optional)"
                value={newPcLabelInput}
                onChange={(e) => setNewPcLabelInput(e.target.value)}
                className="w-full h-8 px-2.5 text-xs rounded bg-white dark:bg-[#141B28] border border-slate-300 dark:border-[#2B3950]"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowAddPcForm(false)}
                  className="px-2 py-1 text-[11px] text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="pd-btn-primary px-2.5 py-1 text-[11px] font-semibold rounded"
                >
                  Register
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto">
          {sidebarCollapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              className="hidden lg:flex w-full h-10 mb-1.5 rounded-lg items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#182132] transition-colors"
              title={`Expand sidebar (${getCombo('action.toggle_sidebar')})`}
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = !registrationMode && activeNav === item.id;
            const shortcutCombo = getCombo(item.shortcutId);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateSection(item.id)}
                title={`${item.label} (${shortcutCombo})`}
                className={`pd-btn-nav relative w-full h-10 rounded-lg flex items-center text-xs font-medium border ${
                  sidebarCollapsed
                    ? 'px-3 justify-between lg:px-0 lg:justify-center'
                    : 'px-3 justify-between'
                } ${
                  active
                    ? 'pd-accent-nav-active shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#182132] border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className={`truncate ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                    {item.label}
                  </span>
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span
                    className={`font-mono text-[11px] font-semibold pd-accent-text tabular-nums ${
                      sidebarCollapsed
                        ? 'lg:absolute lg:top-1 lg:right-1.5 lg:text-[9px]'
                        : ''
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Verified Service Status Card */}
        <div className="p-3 border-t border-slate-200 dark:border-[#243044]">
          {sidebarCollapsed && (
            <div className="hidden lg:flex flex-col items-center gap-2">
              <div
                className={`w-9 h-9 rounded-lg border flex items-center justify-center ${
                  serviceStatus.online
                    ? 'bg-emerald-50 dark:bg-[#0E241E] border-emerald-200 dark:border-emerald-700/60 text-emerald-600 dark:text-emerald-400'
                    : serviceStatus.checking
                      ? 'bg-slate-50 dark:bg-[#182132] border-slate-200 dark:border-[#2B3950] text-slate-500'
                      : 'bg-red-50 dark:bg-[#2A1318] border-red-200 dark:border-red-700/60 text-red-600 dark:text-red-400'
                }`}
                title={
                  serviceStatus.online
                    ? 'ONLINE · READY'
                    : serviceStatus.checking
                      ? 'CHECKING...'
                      : 'SERVICE OFFLINE'
                }
              >
                {serviceStatus.online ? (
                  <Wifi className="w-4 h-4" />
                ) : serviceStatus.checking ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <WifiOff className="w-4 h-4" />
                )}
              </div>
              {onNavigateAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigateAdmin();
                  }}
                  title="Admin Console (/admin)"
                  aria-label="Open Admin Console"
                  className="w-9 h-9 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#182132] flex items-center justify-center transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          <div className={sidebarCollapsed ? 'lg:hidden' : ''}>
          <div
            className={`p-3 rounded-xl border text-xs space-y-2 ${
              serviceStatus.online
                ? 'bg-emerald-50 dark:bg-[#0E241E] border-emerald-200 dark:border-emerald-700/60'
                : serviceStatus.checking
                  ? 'bg-slate-50 dark:bg-[#182132] border-slate-200 dark:border-[#2B3950]'
                  : 'bg-red-50 dark:bg-[#2A1318] border-red-200 dark:border-red-700/60'
            }`}
          >
            <div className="flex items-center gap-2">
              {serviceStatus.online ? (
                <Wifi className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : serviceStatus.checking ? (
                <Loader2 className="w-4 h-4 text-blue-500 animate-spin shrink-0" />
              ) : (
                <WifiOff className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              )}
              <span
                className={`font-bold tracking-tight text-[11px] uppercase ${
                  serviceStatus.online
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : serviceStatus.checking
                      ? 'text-slate-600 dark:text-slate-300'
                      : 'text-red-700 dark:text-red-400'
                }`}
              >
                {serviceStatus.online
                  ? 'ONLINE · READY'
                  : serviceStatus.checking
                    ? 'CHECKING...'
                    : 'SERVICE OFFLINE'}
              </span>
            </div>

            <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
              <div className="flex justify-between">
                <span>Counter PC</span>
                <span
                  className={
                    browserOnline
                      ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                      : 'text-red-600 dark:text-red-400 font-semibold'
                  }
                >
                  {browserOnline ? 'Connected' : 'Offline'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Cloud DB</span>
                <span
                  className={
                    healthCheck.ok
                      ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                      : healthCheck.checked
                        ? 'text-red-600 dark:text-red-400 font-semibold'
                        : 'text-slate-400'
                  }
                >
                  {healthCheck.ok
                    ? `${healthCheck.latencyMs ?? 0}ms`
                    : healthCheck.checked
                      ? 'Offline'
                      : 'Checking'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Upload Link</span>
                <span
                  className={
                    wsConnected && station?.uploadsEnabled
                      ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                      : 'text-red-600 dark:text-red-400 font-semibold'
                  }
                >
                  {!station?.uploadsEnabled
                    ? 'Paused'
                    : wsConnected
                      ? 'Active'
                      : 'Disconnected'}
                </span>
              </div>
            </div>

            {station && (
              <button
                type="button"
                disabled={togglingUploads || !healthCheck.ok}
                onClick={() => void handleToggleUploadsEnabled()}
                className={`w-full h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 ${
                  station.uploadsEnabled
                    ? 'bg-white dark:bg-[#141B28] border border-slate-300 dark:border-[#2B3950] text-slate-700 dark:text-slate-200 hover:border-red-400 hover:text-red-600 dark:hover:text-red-400'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                {station.uploadsEnabled ? (
                  <>
                    <PauseCircle className="w-3.5 h-3.5" />
                    Go Offline (Pause QR)
                  </>
                ) : (
                  <>
                    <PlayCircle className="w-3.5 h-3.5" />
                    Go Online (Accept QR)
                  </>
                )}
              </button>
            )}
          </div>

          {onNavigateAdmin && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onNavigateAdmin();
              }}
              className="mt-2.5 w-full h-8 px-2.5 rounded-lg text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#182132] inline-flex items-center justify-between transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                Admin Console
              </span>
              <span className="font-mono text-[10px] opacity-75">/admin</span>
            </button>
          )}
          </div>
        </div>
      </aside>

      {/* Main Utility Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Utility Header Bar — Solid, No Blur, Instant Light/Dark Toggle */}
        <header className="sticky top-0 z-30 h-14 bg-white dark:bg-[#111722] border-b border-slate-200 dark:border-[#243044] px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#182132]"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold truncate">
                <span>{registrationMode ? 'Device Registration' : navTitle[activeNav]}</span>
                <span className="text-slate-400" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono pd-accent-text">
                  {activePcId || 'UNREGISTERED PC'}
                </span>
                {station && (
                  <span className="hidden md:inline text-xs font-normal text-slate-500 dark:text-slate-400 truncate">
                    ({station.shopName})
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Explicit Text + Color Status Readout */}
            <div
              className={`hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-bold tracking-wide uppercase whitespace-nowrap ${
                serviceStatus.online
                  ? 'bg-emerald-50 dark:bg-[#0E241E] border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-400'
                  : serviceStatus.checking
                    ? 'bg-slate-100 dark:bg-[#182132] border-slate-300 dark:border-[#2B3950] text-slate-500 dark:text-slate-400'
                    : 'bg-red-50 dark:bg-[#2A1318] border-red-300 dark:border-red-700/70 text-red-700 dark:text-red-400'
              }`}
            >
              {serviceStatus.online ? (
                <Wifi className="w-3.5 h-3.5 shrink-0" />
              ) : serviceStatus.checking ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {serviceStatus.online
                  ? 'ONLINE'
                  : serviceStatus.checking
                    ? 'CHECKING'
                    : 'PRINTING SERVICE OFFLINE'}
              </span>
            </div>

            {/* Instant Light / Dark Mode Toggle */}
            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044]"
              role="group"
              aria-label="Theme switcher"
            >
              <button
                type="button"
                onClick={() => handleInstantThemeChange('light')}
                className={`inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  theme === 'light'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
                title={`Switch to Light Mode (${getCombo('action.toggle_theme')})`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Light</span>
              </button>
              <button
                type="button"
                onClick={() => handleInstantThemeChange('dark')}
                className={`inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  theme === 'dark'
                    ? 'pd-accent-bg text-white'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
                title={`Switch to Dark Mode (${getCombo('action.toggle_theme')})`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Dark</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="pd-btn-surface pd-btn-icon inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-[#2B3950] bg-white dark:bg-[#141B28] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1C2536] whitespace-nowrap"
              title={`Keyboard Shortcuts (${getCombo('shortcuts.help')})`}
              aria-label="Open keyboard shortcuts guide"
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">Shortcuts</span>
            </button>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadStationWorkspace(activePcId)}
              className="pd-btn-surface pd-btn-icon pd-icon-spin-hover inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 text-xs font-medium rounded-lg border border-slate-300 dark:border-[#2B3950] bg-white dark:bg-[#141B28] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1C2536] whitespace-nowrap"
              title={`Verify connection and refresh print queue (${getCombo('action.refresh')})`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden xl:inline">Refresh</span>
            </button>

            {/* Personalized Time-Based Operator Greeting — Top-Right Corner */}
            <OperatorGreeting
              username={operatorUsername}
              onUsernameChange={handleOperatorUsernameChange}
            />
          </div>
        </header>

        {/* Prominent Solid PRINTING SERVICE OFFLINE Alert Bar */}
        {!serviceStatus.online &&
          !serviceStatus.checking &&
          (!registrationMode || !healthCheck.ok || !browserOnline) && (
          <div
            role="alert"
            className="bg-red-700 dark:bg-[#7F1D1D] border-b border-red-800 dark:border-red-600 px-4 sm:px-6 py-2.5 text-white"
          >
            <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-red-200 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="text-xs font-extrabold tracking-wider uppercase">
                    PRINTING SERVICE OFFLINE
                  </div>
                  <p className="text-xs text-red-100 leading-snug">{serviceStatus.detail}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {serviceStatus.cause === 'service_paused' && station ? (
                  <button
                    type="button"
                    disabled={togglingUploads}
                    onClick={() => void handleToggleUploadsEnabled()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap"
                  >
                    <PlayCircle className="w-3.5 h-3.5" />
                    Resume Upload Service
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={refreshing}
                    onClick={() => void loadStationWorkspace(activePcId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-900 hover:bg-red-950 text-white border border-red-500 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    Retry Connection
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Solid Toast Notification */}
        {toast && (
          <div className="px-4 sm:px-6 pt-3">
            <div
              className={`max-w-7xl mx-auto px-4 py-2.5 rounded-lg border text-xs font-medium flex items-center justify-between gap-3 ${
                toast.type === 'error'
                  ? 'bg-red-50 dark:bg-[#2A1318] border-red-200 dark:border-red-700/60 text-red-700 dark:text-red-300'
                  : toast.type === 'success'
                    ? 'bg-emerald-50 dark:bg-[#0E241E] border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-300'
                    : 'bg-blue-50 dark:bg-[#13223A] border-blue-200 dark:border-blue-700/60 text-blue-700 dark:text-blue-300'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="opacity-70 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Main Content Canvas */}
        <main className="pd-workspace-main flex-1 p-4 sm:p-5 max-w-7xl w-full mx-auto">
          {!identityResolved || (bootstrapping && !station && !registrationMode) ? (
            <div className="py-24 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
              <Loader2 className="w-7 h-7 animate-spin pd-accent-text" />
              <p className="text-xs font-medium">
                {activePcId
                  ? `Connecting to counter station ${activePcId}...`
                  : 'Detecting local device identity...'}
              </p>
            </div>
          ) : registrationMode && deviceIdentity ? (
            <DeviceRegistrationPanel
              deviceIdentity={deviceIdentity}
              existingStations={stations}
              backendOnline={browserOnline && healthCheck.ok}
              backendError={healthCheck.error}
              submitting={registeringPc}
              errorMessage={registrationError}
              onRetryConnection={() => loadStationWorkspace(activePcId)}
              onRegisterNewPc={handleRegisterThisPc}
              onBindExistingStation={handleBindExistingStationToThisPc}
            />
          ) : !station ? (
            <div className="pd-card-3d pd-tilt-card max-w-lg mx-auto my-16 bg-white dark:bg-[#141B28] border border-red-300 dark:border-red-700/60 rounded-xl p-6 text-center space-y-4">
              <WifiOff className="w-8 h-8 text-red-600 dark:text-red-400 mx-auto" />
              <div className="space-y-1">
                <h2 className="text-sm font-bold uppercase tracking-wide text-red-600 dark:text-red-400">
                  PRINTING SERVICE OFFLINE
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {healthCheck.error ||
                    'Unable to reach the cloud database. Customers currently cannot submit files.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadStationWorkspace(activePcId)}
                className="pd-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Cloud Connection
              </button>
            </div>
          ) : (
            <>
              {/* VIEW 1: MAIN COUNTER DASHBOARD
                  Strict Priority Order:
                  1. Upper Dashboard: Permanent QR Code + PC Identity + Link + Online/Offline Status
                  2. Upper Dashboard (alongside QR): Live 12-Hour Clock & Full Date (toggleable in Settings)
                  3. Main Area: Print Queue (incoming customer QR & local jobs)
                  4. Lower Dashboard: Printing History (newest first + Clear History, toggleable in Settings) */}
              {activeNav === 'queue' && (
                <div className="space-y-5 pd-animate-enter">
                  {/* UPPER DASHBOARD BAND: Prominent Permanent QR (Left) + Live Date & Time (Right) */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                    {/* 1. Prominent Upper Permanent QR Code Card */}
                    <section
                      aria-label="Permanent Station QR Code"
                      className={`${
                        preferences.showClockWidget ? 'lg:col-span-7 xl:col-span-8' : 'lg:col-span-12'
                      } pd-card-3d pd-tilt-card pd-card-pad bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row items-center sm:items-stretch gap-5`}
                    >
                      {/* Scannable QR Display */}
                      <div className="shrink-0 flex flex-col items-center justify-center">
                        <div className="bg-white p-3 rounded-xl border border-slate-200 dark:border-slate-300 flex flex-col items-center justify-center">
                          {qrDataUrl ? (
                            <img
                              src={qrDataUrl}
                              alt={`Permanent QR code for ${station.pcId}`}
                              className="w-36 h-36 sm:w-40 sm:h-40 object-contain block"
                            />
                          ) : (
                            <div className="w-36 h-36 sm:w-40 sm:h-40 flex items-center justify-center text-slate-400">
                              <Loader2 className="w-6 h-6 animate-spin" />
                            </div>
                          )}
                        </div>
                        <span className="mt-2 text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                          Scan Anytime · Permanent QR
                        </span>
                      </div>

                      {/* Station Identity, Status, Permanent URL & Actions */}
                      <div className="flex-1 min-w-0 w-full flex flex-col justify-between gap-3.5">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                                {station.pcId}
                              </span>
                              <span className="text-slate-400" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 truncate">
                                {station.shopName}
                              </span>
                            </div>

                            {/* Real Verified Online / Offline Status Indicator */}
                            <div
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-bold uppercase tracking-wide whitespace-nowrap ${
                                serviceStatus.online
                                  ? 'bg-emerald-50 dark:bg-[#0E241E] border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-400'
                                  : serviceStatus.checking
                                    ? 'bg-slate-100 dark:bg-[#182132] border-slate-300 dark:border-[#2B3950] text-slate-500 dark:text-slate-300'
                                    : 'bg-red-50 dark:bg-[#2A1318] border-red-300 dark:border-red-700/70 text-red-700 dark:text-red-400'
                              }`}
                            >
                              {serviceStatus.online ? (
                                <Wifi className="w-3.5 h-3.5 shrink-0" />
                              ) : serviceStatus.checking ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                              ) : (
                                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>
                                {serviceStatus.online
                                  ? 'ONLINE'
                                  : serviceStatus.checking
                                    ? 'CHECKING'
                                    : 'PRINTING SERVICE OFFLINE'}
                              </span>
                            </div>
                          </div>

                          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                            Show this permanent QR code to customers so they can upload PDFs,
                            photos, and ID cards straight to{' '}
                            <strong className="font-mono text-slate-800 dark:text-slate-200">
                              {station.pcId}
                            </strong>
                            .
                          </p>
                        </div>

                        {/* Permanent Customer Upload URL + Copy Link */}
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                            Permanent Customer Upload URL
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              readOnly
                              value={permanentUploadUrl}
                              aria-label="Permanent Customer Upload URL"
                              className="w-full h-9 px-3 text-xs font-mono rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044] text-slate-700 dark:text-slate-200"
                            />
                            <button
                              type="button"
                              onClick={() => void handleCopyPermanentUrl()}
                              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-semibold shrink-0 whitespace-nowrap ${
                                copiedUrl
                                  ? 'pd-success-pop bg-emerald-600 text-white'
                                  : 'pd-btn-primary'
                              }`}
                            >
                              {copiedUrl ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  Copy Link
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Secondary QR Utility Buttons */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onOpenCustomerPreview(station.pcId, station.uploadCode)
                              }
                              className="pd-btn-surface inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 dark:border-[#2B3950] bg-white dark:bg-[#182132] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1F2B40] text-xs font-medium whitespace-nowrap"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Open Upload Page
                            </button>
                            <button
                              type="button"
                              onClick={handlePrintQrPoster}
                              className="pd-btn-surface inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 dark:border-[#2B3950] bg-white dark:bg-[#182132] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1F2B40] text-xs font-medium whitespace-nowrap"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Print QR Sticker
                            </button>
                          </div>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            Never expires
                          </span>
                        </div>
                      </div>
                    </section>

                    {/* 2. Live Date & Time Card (Alongside QR in Upper Dashboard) */}
                    {preferences.showClockWidget && (
                      <div className="lg:col-span-5 xl:col-span-4">
                        <LiveClockCard
                          station={station}
                          pendingCount={metrics.pending}
                          cloudCount={metrics.totalCloud}
                          historyCount={metrics.history}
                          onConfigurePrinters={() => navigateSection('printers')}
                        />
                      </div>
                    )}
                  </div>

                  {/* 3. MAIN AREA: ACTIVE PRINT QUEUE */}
                  <section
                    aria-label="Active Print Queue"
                    className="pd-card-3d pd-tilt-card pd-tilt-subtle bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl overflow-hidden"
                  >
                    {/* Queue Toolbar */}
                    <div className="p-4 border-b border-slate-200 dark:border-[#243044] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                          Incoming Print Queue
                        </h2>
                        <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#0D1117] p-1 rounded-lg border border-slate-200 dark:border-[#243044]">
                          {(
                            [
                              ['all', `Active (${metrics.pending})`],
                              ['cloud', `Cloud QR (${metrics.cloudActive})`],
                              ['local', `Local (${metrics.localActive})`],
                            ] as const
                          ).map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => setQueueFilter(key)}
                              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                                queueFilter === key
                                  ? 'bg-white dark:bg-[#1C2536] text-slate-900 dark:text-white shadow-xs'
                                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="relative flex-1 sm:w-56">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            ref={queueSearchInputRef}
                            type="text"
                            placeholder={`Search queue (${getCombo('action.search')})...`}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full h-8 pl-8 pr-2.5 text-xs rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950]"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={openQuickImportModal}
                          title={`Import local file (${getCombo('action.quick_import')})`}
                          className="pd-btn-primary inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold rounded-lg whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Import Local
                        </button>
                      </div>
                    </div>

                    {/* Queue Info & Temp File Cleanup Bar */}
                    <div className="px-4 py-2 bg-slate-50 dark:bg-[#0E131D] border-b border-slate-200 dark:border-[#243044] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        Isolated counter queue for{' '}
                        <strong className="font-mono text-slate-700 dark:text-slate-200">
                          {station.pcId}
                        </strong>{' '}
                        · Operator review required before printing
                      </span>
                      {jobs.some((j) => j.files.some((f) => !f.deletedAt)) && (
                        <button
                          type="button"
                          onClick={() => setConfirmClearDocuments(true)}
                          className="text-amber-700 dark:text-amber-400 hover:underline font-medium"
                        >
                          Wipe Temp Files (Keep History &amp; QR)
                        </button>
                      )}
                    </div>

                    {/* Active Queue Rows */}
                    {filteredActiveJobs.length === 0 ? (
                      <div className="py-12 px-6 text-center space-y-2.5">
                        <Inbox className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto" />
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                            No Incoming Jobs Waiting on {station.pcId}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                            {serviceStatus.online
                              ? 'New customer QR uploads appear here immediately for review and printing. You can also import local USB or desktop files.'
                              : 'Upload service is currently offline. Restore connectivity or resume QR uploads to receive customer jobs.'}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <ul className="divide-y divide-slate-200 dark:divide-[#243044]">
                        {filteredActiveJobs.map((job) => {
                          const hasActiveFiles = job.files.some((f) => !f.deletedAt);
                          const totalPages = job.files.reduce(
                            (sum, f) => sum + Math.max(1, f.pageCount || 1),
                            0
                          );
                          const TypeIcon =
                            job.jobType === 'id_card'
                              ? CreditCard
                              : job.jobType === 'photo'
                                ? ImageIcon
                                : FileText;

                          return (
                            <li
                              key={job.jobId}
                              className="px-4 py-3.5 hover:bg-slate-50 dark:hover:bg-[#192234] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044] flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400 mt-0.5">
                                  <TypeIcon className="w-4 h-4" />
                                </div>
                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                                    <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                                      {job.jobId}
                                    </span>
                                    <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[260px]">
                                      {job.jobName || job.files[0]?.originalFilename || 'Print Job'}
                                    </span>
                                    <span className="text-slate-400" aria-hidden="true">
                                      ·
                                    </span>
                                    {renderActiveStatusText(job.status)}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                    <span>{job.customerName || 'Walk-in Customer'}</span>
                                    <span aria-hidden="true">·</span>
                                    <span className="inline-flex items-center gap-1">
                                      {job.source === 'cloud' ? (
                                        <Cloud className="w-3 h-3 text-blue-500" />
                                      ) : (
                                        <HardDrive className="w-3 h-3 text-slate-400" />
                                      )}
                                      {job.source === 'cloud' ? 'QR Upload' : 'Local'}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>
                                      {totalPages} {totalPages === 1 ? 'page' : 'pages'} ·{' '}
                                      {job.printSettings.colorMode === 'color' ? 'Color' : 'B&W'} ·{' '}
                                      {job.printSettings.paperSize} · {job.printSettings.copies}{' '}
                                      {job.printSettings.copies === 1 ? 'copy' : 'copies'}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono">
                                      {formatTime12Hour(job.submittedAt)}
                                    </span>
                                  </div>
                                  {job.errorMessage && (
                                    <p className="text-[11px] text-red-600 dark:text-red-400">
                                      {job.errorMessage}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={!hasActiveFiles}
                                  onClick={() => setPreviewJob(job)}
                                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 whitespace-nowrap"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                  Preview &amp; Print
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCancelJob(job)}
                                  className="p-2 rounded-lg text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                                  title="Cancel job"
                                >
                                  <XCircle className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemoveJob(job)}
                                  className="p-2 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                                  title="Remove job and wipe temporary files"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>

                  {/* 4. LOWER DASHBOARD: PRINTING HISTORY */}
                  {preferences.showHistorySection && (
                    <PrintingHistorySection
                      pcId={station.pcId}
                      historyJobs={historyJobs}
                      onRequestClearHistory={() => setConfirmClearHistory(true)}
                      onRequestDeleteJob={(job) => setConfirmRemoveJob(job)}
                    />
                  )}
                </div>
              )}

              {/* VIEW 2: STATIONS & PERMANENT QR */}
              {activeNav === 'station_qr' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start pd-animate-enter">
                  <section className="lg:col-span-6 pd-card-3d pd-tilt-card bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-6 space-y-5">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                          Counter QR Placard · {station.pcId}
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Permanent link persisted across restarts, reboots, and document wipes.
                        </p>
                      </div>
                      <span
                        className={`text-xs font-bold uppercase ${
                          serviceStatus.online
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {serviceStatus.online ? 'ONLINE' : 'OFFLINE'}
                      </span>
                    </div>

                    <div className="bg-white p-6 rounded-xl border border-slate-200 flex flex-col items-center">
                      {qrDataUrl ? (
                        <img
                          src={qrDataUrl}
                          alt={`Permanent QR placard for ${station.pcId}`}
                          className="w-56 h-56 object-contain"
                        />
                      ) : (
                        <div className="w-56 h-56 flex items-center justify-center text-slate-400">
                          <Loader2 className="w-6 h-6 animate-spin" />
                        </div>
                      )}
                      <div className="mt-3 text-xs font-mono font-bold text-slate-900">
                        {station.shopName} · {station.pcId}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block">
                        Permanent Customer Upload URL
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={permanentUploadUrl}
                          className="w-full h-10 px-3 text-xs font-mono rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950] text-slate-700 dark:text-slate-200"
                        />
                        <button
                          type="button"
                          onClick={() => void handleCopyPermanentUrl()}
                          className="h-10 px-3.5 rounded-lg border border-slate-300 dark:border-[#2B3950] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap hover:bg-slate-100 dark:hover:bg-[#1C2536]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          {copiedUrl ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenCustomerPreview(station.pcId, station.uploadCode)
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Customer Upload Page
                      </button>
                      <button
                        type="button"
                        onClick={handlePrintQrPoster}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-[#2B3950] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1C2536] text-xs font-medium"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print Counter QR Poster
                      </button>
                    </div>
                  </section>

                  <section className="lg:col-span-6 pd-card-3d pd-tilt-card bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-6 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                          Registered Counter PCs
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Each installation registers its own permanent PC ID, QR code, printer assignments, queue, and history.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRegistrationMode(true)}
                        className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-300 dark:border-[#2B3950] bg-white dark:bg-[#0D1117] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1C2536] whitespace-nowrap shrink-0"
                      >
                        Device Setup
                      </button>
                    </div>

                    {deviceIdentity && (
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044] text-[11px] space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {deviceIdentity.runtime === 'electron_native'
                              ? `Native Windows PC (${deviceIdentity.hostname || 'Windows'})`
                              : 'Browser Preview Profile'}
                          </span>
                          <span className="font-mono text-blue-600 dark:text-blue-400">
                            {deviceIdentity.deviceFingerprint}
                          </span>
                        </div>
                        <p className="text-slate-500 dark:text-slate-400">
                          {deviceIdentity.runtime === 'electron_native'
                            ? `Local station binding: ${localBoundPcId || 'Not bound'} (saved in printdesk-device.json).`
                            : `Local browser binding: ${localBoundPcId || 'Not bound'}. Browser preview cannot inspect physical Windows hardware; native Windows installs bind automatically per PC.`}
                        </p>
                      </div>
                    )}

                    <ul className="divide-y divide-slate-200 dark:divide-[#243044] border border-slate-200 dark:border-[#243044] rounded-xl overflow-hidden">
                      {stations.map((s) => {
                        const isViewing = s.pcId === activePcId;
                        const isThisPc = s.pcId === localBoundPcId;
                        const effectiveOnline = s.isOnline && s.uploadsEnabled;
                        return (
                          <li
                            key={s.pcId}
                            className="p-3.5 flex items-center justify-between gap-3 bg-slate-50 dark:bg-[#0E131D]"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                                <span className="font-mono text-blue-600 dark:text-blue-400">
                                  {s.pcId}
                                </span>
                                <span className="truncate text-slate-800 dark:text-slate-200">
                                  {s.displayName}
                                </span>
                                {isThisPc && (
                                  <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-[#182742] border border-blue-200 dark:border-blue-500/40 text-[10px] font-bold uppercase text-blue-700 dark:text-blue-300">
                                    This PC
                                  </span>
                                )}
                                {isViewing && !isThisPc && (
                                  <span className="text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
                                    (Viewing)
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                <span
                                  className={
                                    effectiveOnline
                                      ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                      : 'text-red-600 dark:text-red-400 font-medium'
                                  }
                                >
                                  {effectiveOnline
                                    ? 'ONLINE'
                                    : !s.uploadsEnabled
                                      ? 'PAUSED'
                                      : 'OFFLINE'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{s.pendingJobs} pending jobs</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {!isThisPc && (
                                <button
                                  type="button"
                                  onClick={() => void handleBindExistingStationToThisPc(s.pcId)}
                                  className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-300 dark:border-[#2B3950] bg-white dark:bg-[#141B28] text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
                                >
                                  Bind to This PC
                                </button>
                              )}
                              {!isViewing && (
                                <button
                                  type="button"
                                  onClick={() => handleSwitchActiveStation(s.pcId)}
                                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-[#2B3950] bg-white dark:bg-[#141B28] hover:bg-slate-100 dark:hover:bg-[#1C2536] whitespace-nowrap"
                                >
                                  Switch View
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>

                    <form
                      onSubmit={handleCreateAdditionalStation}
                      className="pt-3 border-t border-slate-200 dark:border-[#243044] space-y-3"
                    >
                      <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Create Permanent Station
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          required
                          placeholder="Permanent PC ID (e.g. COUNTER-03)"
                          value={newPcIdInput}
                          onChange={(e) => setNewPcIdInput(e.target.value.toUpperCase())}
                          className="h-9 px-3 text-xs font-mono rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950]"
                        />
                        <input
                          type="text"
                          placeholder="Station Display Label"
                          value={newPcLabelInput}
                          onChange={(e) => setNewPcLabelInput(e.target.value)}
                          className="h-9 px-3 text-xs rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950]"
                        />
                      </div>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Create Permanent Station
                      </button>
                    </form>
                  </section>
                </div>
              )}

              {/* VIEW 3: LOCAL IMPORT */}
              {activeNav === 'local_import' && (
                <div className="max-w-3xl">
                  <LocalImportModal
                    open
                    inline
                    pcId={station.pcId}
                    uploadLimitMb={station.uploadLimitMb}
                    onJobCreated={(job) => {
                      setJobs((prev) => [job, ...prev.filter((j) => j.jobId !== job.jobId)]);
                      setPreviewJob(job);
                    }}
                  />
                </div>
              )}

              {/* VIEW 4: PRINTERS */}
              {activeNav === 'printers' && (
                <form
                  onSubmit={handleSavePrinters}
                  className="max-w-3xl pd-card-3d pd-tilt-card pd-tilt-subtle pd-animate-enter bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-6 space-y-5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                        Printer Routing for {station.pcId}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Route B&amp;W Xerox jobs and Color/Photo jobs independently to installed Windows printers.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void refreshPrinters()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-[#2B3950] hover:bg-slate-100 dark:hover:bg-[#1C2536] whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Detect Windows Printers
                    </button>
                  </div>

                  {printerNotice && (
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044] text-xs text-slate-600 dark:text-slate-400 flex items-start gap-2.5">
                      <Printer className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                      <span>{printerNotice}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Black &amp; White Printer
                      </span>
                      {printers.length > 0 ? (
                        <select
                          value={bwPrinterDraft}
                          onChange={(e) => setBwPrinterDraft(e.target.value)}
                          className="w-full h-10 px-3 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950]"
                        >
                          <option value="">Select B&amp;W printer...</option>
                          {printers.map((p) => (
                            <option key={p.name} value={p.name}>
                              {p.displayName} ({p.status})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          placeholder="e.g. HP LaserJet Pro M1136"
                          value={bwPrinterDraft}
                          onChange={(e) => setBwPrinterDraft(e.target.value)}
                          className="w-full h-10 px-3 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950]"
                        />
                      )}
                    </label>

                    <label className="space-y-1.5 block">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Color Printer
                      </span>
                      {printers.length > 0 ? (
                        <select
                          disabled={samePrinterDraft}
                          value={samePrinterDraft ? bwPrinterDraft : colorPrinterDraft}
                          onChange={(e) => setColorPrinterDraft(e.target.value)}
                          className="w-full h-10 px-3 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950] disabled:opacity-50"
                        >
                          <option value="">Select Color printer...</option>
                          {printers.map((p) => (
                            <option key={p.name} value={p.name}>
                              {p.displayName} ({p.status})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          disabled={samePrinterDraft}
                          placeholder="e.g. Epson EcoTank L3250"
                          value={samePrinterDraft ? bwPrinterDraft : colorPrinterDraft}
                          onChange={(e) => setColorPrinterDraft(e.target.value)}
                          className="w-full h-10 px-3 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950] disabled:opacity-50"
                        />
                      )}
                    </label>
                  </div>

                  <label className="inline-flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={samePrinterDraft}
                      onChange={(e) => setSamePrinterDraft(e.target.checked)}
                      className="w-4 h-4 rounded accent-blue-600"
                    />
                    <span>Same as B&amp;W printer (route all jobs to one printer)</span>
                  </label>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={savingPrinters}
                      className="pd-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg disabled:opacity-50"
                    >
                      {savingPrinters ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      Save Printer Routing
                    </button>
                  </div>
                </form>
              )}

              {/* VIEW 5: SETTINGS */}
              {activeNav === 'settings' && (
                <div className="pd-animate-enter">
                  <SettingsView
                    station={station}
                    deviceIdentity={deviceIdentity}
                    isLocalBoundStation={station.pcId === localBoundPcId}
                    printers={printers}
                    printerNotice={printerNotice}
                    theme={theme}
                    initialTab={settingsTab}
                    onThemeChange={handleInstantThemeChange}
                    operatorUsername={operatorUsername}
                    onOperatorUsernameChange={handleOperatorUsernameChange}
                    onStationUpdated={(updated) => {
                      setStation(updated);
                      setBwPrinterDraft(updated.bwPrinter);
                      setColorPrinterDraft(updated.colorPrinter);
                      setSamePrinterDraft(updated.samePrinter);
                      setStations((prev) =>
                        prev.map((s) =>
                          s.pcId === updated.pcId
                            ? { ...s, displayName: updated.displayName, shopName: updated.shopName }
                            : s
                        )
                      );
                    }}
                    onRefreshPrinters={refreshPrinters}
                    onRequestClearDocuments={() => setConfirmClearDocuments(true)}
                    onRequestChangeDeviceBinding={() => {
                      setRegistrationError(null);
                      setRegistrationMode(true);
                    }}
                  />
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Print Preview & Dispatch Modal */}
      {previewJob && station && (
        <PrintPreviewModal
          job={previewJob}
          station={station}
          printers={printers}
          onClose={() => setPreviewJob(null)}
          onJobUpdated={(updated) => {
            setJobs((prev) => prev.map((j) => (j.jobId === updated.jobId ? updated : j)));
            setPreviewJob(updated);
          }}
        />
      )}

      {/* Quick Local Import Modal */}
      {station && (
        <LocalImportModal
          open={localImportModalState.open}
          pcId={station.pcId}
          uploadLimitMb={station.uploadLimitMb}
          initialMode={localImportModalState.mode}
          initialFiles={localImportModalState.files}
          onClose={() =>
            setLocalImportModalState({ open: false, mode: 'document', files: [] })
          }
          onJobCreated={(job) => {
            setJobs((prev) => [job, ...prev.filter((j) => j.jobId !== job.jobId)]);
            setPreviewJob(job);
          }}
        />
      )}

      {/* Confirmation Dialogs */}
      <ConfirmDialog
        open={confirmClearDocuments}
        title={`Wipe Temporary Files on ${activePcId}?`}
        description={`This deletes uploaded temporary files from disk and clears unprinted pending jobs for ${activePcId}. Printing History metadata and your permanent PC identity (${activePcId}) & QR code will remain intact.`}
        confirmLabel="Wipe Temp Files"
        destructive
        onCancel={() => setConfirmClearDocuments(false)}
        onConfirm={() => void handleClearAllDocuments()}
      />

      <ConfirmDialog
        open={confirmClearHistory}
        title={`Clear Printing History on ${activePcId}?`}
        description={`This permanently removes all Completed, Failed, and Cancelled printing history records for ${activePcId}. Active pending queue jobs and your permanent QR code will NOT be affected.`}
        confirmLabel="Clear History"
        destructive
        onCancel={() => setConfirmClearHistory(false)}
        onConfirm={() => void handleConfirmClearHistory()}
      />

      <ConfirmDialog
        open={Boolean(confirmRemoveJob)}
        title={`Remove Job ${confirmRemoveJob?.jobId || ''}?`}
        description="This permanently removes the print job record and deletes any temporary files associated with it."
        confirmLabel="Remove Job"
        destructive
        onCancel={() => setConfirmRemoveJob(null)}
        onConfirm={() => void handleConfirmRemoveJob()}
      />

      {/* Interactive Keyboard Shortcuts Help Modal (Ctrl + /) */}
      <ShortcutHelpModal
        onOpenShortcutSettings={() => navigateSection('settings', 'shortcuts')}
      />
    </div>
  );
};
