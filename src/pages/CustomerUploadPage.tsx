import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Crop,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  RotateCw,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  DEFAULT_PRINT_SETTINGS,
  formatBytes,
  PAPER_SIZES_MM,
  type EnhancementMode,
  type IdCardMode,
  type JobType,
  type PaperSizeKey,
  type PrintSettings,
} from '../shared/types';
import {
  checkPublicStationStatus,
  submitCustomerUploadJob,
  type PublicStationStatusResponse,
} from '../services/api';
import { inspectPdfPageCount, renderPdfPageToDataUrl } from '../services/pdfEngine';
import { PhysicalSheetPreview, type PreviewSheetItem } from '../components/PhysicalSheetPreview';
import { ImageCropModal } from '../components/ImageCropModal';
import { PrintDeskLogo } from '../components/PrintDeskLogo';

interface CustomerUploadPageProps {
  pcId: string;
  uploadCode: string;
  onReturnToOperator?: () => void;
}

interface LocalUploadItem {
  id: string;
  file: File;
  previewUrl: string;
  rotation: number;
  pageCount: number;
}

function generateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

const ALLOWED_DOC_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
];
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

const OFFLINE_CUSTOMER_MESSAGE =
  'Printing service is currently offline. Please try again later or contact the shop operator.';

export const CustomerUploadPage: React.FC<CustomerUploadPageProps> = ({
  pcId,
  uploadCode,
  onReturnToOperator,
}) => {
  const [initialChecking, setInitialChecking] = useState(true);
  const [rechecking, setRechecking] = useState(false);
  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [stationStatus, setStationStatus] = useState<PublicStationStatusResponse | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [jobName, setJobName] = useState('');
  const [mode, setMode] = useState<'id_card' | 'document'>('document');
  const [settings, setSettings] = useState<PrintSettings>({
    ...DEFAULT_PRINT_SETTINGS,
    placement: 'upper_half',
  });

  // ID Card slots
  const [frontSlot, setFrontSlot] = useState<LocalUploadItem | null>(null);
  const [backSlot, setBackSlot] = useState<LocalUploadItem | null>(null);
  const [cropTarget, setCropTarget] = useState<'front' | 'back' | null>(null);

  // Document / Photo multi-file list
  const [docItems, setDocItems] = useState<LocalUploadItem[]>([]);
  const [showOriginalCompare, setShowOriginalCompare] = useState(false);

  const [fileError, setFileError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    jobId: string;
    pcId: string;
    submittedAt: string;
  } | null>(null);

  const clientRequestIdRef = useRef<string>(generateRequestId());
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const replaceDocIndexRef = useRef<number | null>(null);

  const verifyStationAvailability = useCallback(
    async (silent = false) => {
      if (!silent) setRechecking(true);
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setBrowserOnline(false);
        setStationStatus({
          available: false,
          cause: 'cloud_offline',
          pcId,
          error: OFFLINE_CUSTOMER_MESSAGE,
        });
        setInitialChecking(false);
        setRechecking(false);
        return;
      }

      setBrowserOnline(true);
      try {
        const res = await checkPublicStationStatus(pcId, uploadCode);
        setStationStatus(res);
      } catch {
        setStationStatus({
          available: false,
          cause: 'cloud_offline',
          pcId,
          error: OFFLINE_CUSTOMER_MESSAGE,
        });
      } finally {
        setInitialChecking(false);
        setRechecking(false);
      }
    },
    [pcId, uploadCode]
  );

  // Initial check + automatic background polling (every 10s) + online/offline event listeners
  useEffect(() => {
    void verifyStationAvailability(false);

    const interval = window.setInterval(() => {
      void verifyStationAvailability(true);
    }, 10_000);

    const handleOnline = () => {
      setBrowserOnline(true);
      void verifyStationAvailability(true);
    };
    const handleOffline = () => {
      setBrowserOnline(false);
      setStationStatus((prev) => ({
        ...(prev || {}),
        available: false,
        cause: 'cloud_offline',
        pcId,
        error: OFFLINE_CUSTOMER_MESSAGE,
      }));
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [pcId, verifyStationAvailability]);

  const isServiceOnline = browserOnline && Boolean(stationStatus?.available);
  const uploadLimitMb = stationStatus?.uploadLimitMb || 25;
  const maxBytes = uploadLimitMb * 1024 * 1024;

  const offlineCauseLabel = useMemo(() => {
    if (!browserOnline) return 'No Internet Connection';
    switch (stationStatus?.cause) {
      case 'pc_offline':
        return `Counter PC (${pcId}) Offline`;
      case 'service_paused':
        return 'Upload Service Paused by Shop Operator';
      case 'invalid_link':
        return 'Invalid or Reset QR Code';
      case 'cloud_offline':
      default:
        return 'Cloud Print Service Offline';
    }
  }, [browserOnline, pcId, stationStatus?.cause]);

  const buildLocalUploadItem = async (file: File): Promise<LocalUploadItem> => {
    let previewUrl = '';
    let pageCount = 1;

    if (file.type === 'application/pdf') {
      try {
        pageCount = await inspectPdfPageCount(file);
        const firstPage = await renderPdfPageToDataUrl(file, 1, 1.1);
        previewUrl = firstPage.dataUrl;
      } catch {
        pageCount = 1;
        previewUrl = '';
      }
    } else {
      previewUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });
    }

    return {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      file,
      previewUrl,
      rotation: 0,
      pageCount,
    };
  };

  const handleSelectIdSlot = async (slot: 'front' | 'back', file: File | null) => {
    if (!file) return;
    setFileError(null);
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setFileError('ID card slots accept JPG, PNG, or WebP images.');
      return;
    }
    if (file.size > maxBytes) {
      setFileError(`File "${file.name}" exceeds the ${uploadLimitMb} MB upload limit.`);
      return;
    }
    const item = await buildLocalUploadItem(file);
    if (slot === 'front') setFrontSlot(item);
    else setBackSlot(item);
  };

  const handleSelectDocs = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setFileError(null);
    const created: LocalUploadItem[] = [];
    for (const f of Array.from(fileList)) {
      if (!ALLOWED_DOC_TYPES.includes(f.type)) {
        setFileError(`"${f.name}" is not supported. Allowed: PDF, JPG, PNG, WebP.`);
        continue;
      }
      if (f.size > maxBytes) {
        setFileError(`"${f.name}" exceeds the ${uploadLimitMb} MB shop limit.`);
        continue;
      }
      created.push(await buildLocalUploadItem(f));
    }

    if (replaceDocIndexRef.current !== null && created[0]) {
      const idx = replaceDocIndexRef.current;
      replaceDocIndexRef.current = null;
      setDocItems((prev) => prev.map((it, i) => (i === idx ? created[0] : it)));
    } else if (created.length > 0) {
      setDocItems((prev) => [...prev, ...created]);
    }
  };

  const previewItems = useMemo<PreviewSheetItem[]>(() => {
    if (mode === 'id_card') {
      const list: PreviewSheetItem[] = [];
      if (frontSlot) {
        list.push({
          id: frontSlot.id,
          slot: 'front',
          dataUrl: frontSlot.previewUrl,
          rotation: frontSlot.rotation,
          label: frontSlot.file.name,
        });
      }
      if (backSlot) {
        list.push({
          id: backSlot.id,
          slot: 'back',
          dataUrl: backSlot.previewUrl,
          rotation: backSlot.rotation,
          label: backSlot.file.name,
        });
      }
      return list;
    }

    return docItems
      .filter((d) => Boolean(d.previewUrl))
      .map((d) => ({
        id: d.id,
        slot: 'file' as const,
        dataUrl: d.previewUrl,
        rotation: d.rotation,
        label: d.file.name,
      }));
  }, [mode, frontSlot, backSlot, docItems]);

  const validationError = useMemo<string | null>(() => {
    if (!isServiceOnline) {
      return OFFLINE_CUSTOMER_MESSAGE;
    }
    if (mode === 'id_card') {
      const idMode = settings.idCardMode || 'front_and_back';
      if (idMode === 'front_and_back' && (!frontSlot || !backSlot)) {
        return 'Upload both Front and Back sides before submitting.';
      }
      if (idMode === 'front_only' && !frontSlot) {
        return 'Upload the Front side image before submitting.';
      }
      if (idMode === 'back_only' && !backSlot) {
        return 'Upload the Back side image before submitting.';
      }
      return null;
    }
    if (docItems.length === 0) {
      return 'Select at least one document or photo to print.';
    }
    return null;
  }, [isServiceOnline, mode, settings.idCardMode, frontSlot, backSlot, docItems]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || validationError || !isServiceOnline) return;

    setSubmitError(null);
    setSubmitting(true);
    setUploadProgress(5);

    try {
      // Re-verify live availability right before uploading to prevent stale submissions
      const liveCheck = await checkPublicStationStatus(pcId, uploadCode);
      setStationStatus(liveCheck);
      if (!liveCheck.available) {
        throw new Error(liveCheck.error || OFFLINE_CUSTOMER_MESSAGE);
      }

      const filesToSend: File[] = [];
      const slots: Array<'front' | 'back' | 'file'> = [];
      const rotations: number[] = [];
      const pageCounts: number[] = [];

      if (mode === 'id_card') {
        const idMode = settings.idCardMode || 'front_and_back';
        if (frontSlot && idMode !== 'back_only') {
          filesToSend.push(frontSlot.file);
          slots.push('front');
          rotations.push(frontSlot.rotation);
          pageCounts.push(1);
        }
        if (backSlot && idMode !== 'front_only') {
          filesToSend.push(backSlot.file);
          slots.push('back');
          rotations.push(backSlot.rotation);
          pageCounts.push(1);
        }
      } else {
        for (const item of docItems) {
          filesToSend.push(item.file);
          slots.push('file');
          rotations.push(item.rotation);
          pageCounts.push(item.pageCount);
        }
      }

      const detectedJobType: JobType =
        mode === 'id_card'
          ? 'id_card'
          : filesToSend.every((f) => f.type.startsWith('image/')) &&
              (settings.paperSize === 'PHOTO_4X6' || settings.paperSize === 'PHOTO_5X7')
            ? 'photo'
            : 'document';

      const res = await submitCustomerUploadJob({
        pcId,
        uploadCode,
        clientRequestId: clientRequestIdRef.current,
        files: filesToSend,
        slots,
        rotations,
        pageCounts,
        customerName: customerName.trim() || undefined,
        jobName: jobName.trim() || filesToSend[0]?.name || undefined,
        jobType: detectedJobType,
        printSettings: settings,
        onProgress: (pct) => setUploadProgress(pct),
      });

      setSubmittedResult({
        jobId: res.jobId,
        pcId: res.pcId,
        submittedAt: res.submittedAt,
      });
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : OFFLINE_CUSTOMER_MESSAGE);
      void verifyStationAvailability(true);
    } finally {
      setSubmitting(false);
    }
  };

  const resetForAnotherJob = () => {
    setSubmittedResult(null);
    setFrontSlot(null);
    setBackSlot(null);
    setDocItems([]);
    setJobName('');
    setUploadProgress(0);
    setSubmitError(null);
    clientRequestIdRef.current = generateRequestId();
  };

  const hasPdfDoc = docItems.some((d) => d.file.type === 'application/pdf');

  // Initial verification spinner (never assume online!)
  if (initialChecking) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col items-center justify-center p-6 text-center">
        <Loader2 className="w-8 h-8 animate-spin text-blue-500 mb-3" />
        <p className="text-sm font-semibold">Checking PrintDesk Station ({pcId})...</p>
        <p className="text-xs text-slate-400 mt-1">
          Verifying live counter PC and cloud upload service availability.
        </p>
      </div>
    );
  }

  // Invalid / reset QR link screen
  if (stationStatus?.cause === 'invalid_link') {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-5">
        <div className="w-full max-w-md bg-[#121826] border border-red-500/40 rounded-2xl p-6 text-center space-y-4 shadow-2xl">
          <div className="w-12 h-12 rounded-xl bg-red-500/15 text-red-400 flex items-center justify-center mx-auto">
            <WifiOff className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-bold tracking-wider uppercase text-red-400">
              PRINTING SERVICE OFFLINE · {offlineCauseLabel}
            </div>
            <h1 className="text-base font-semibold text-white">
              QR Code No Longer Active
            </h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              {stationStatus.error || OFFLINE_CUSTOMER_MESSAGE}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void verifyStationAvailability(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rechecking ? 'animate-spin' : ''}`} />
              Check Again
            </button>
            {onReturnToOperator && (
              <button
                type="button"
                onClick={onReturnToOperator}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Station
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Confirmed upload receipt screen
  if (submittedResult) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-5">
        <div className="w-full max-w-md bg-[#121826] border border-slate-800 rounded-2xl p-7 text-center space-y-5 shadow-2xl">
          <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h1 className="text-lg font-semibold text-white">Print Job Received</h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Your files have been delivered to counter station{' '}
              <strong className="font-mono text-white">{submittedResult.pcId}</strong>. Please wait
              for the shop operator to review and print your job.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-[#0B0F17] border border-slate-800 text-xs space-y-1">
            <div className="text-slate-400">Reference Job ID</div>
            <div className="text-base font-mono font-semibold text-blue-400">
              {submittedResult.jobId}
            </div>
            <div className="text-[11px] text-slate-400">
              {stationStatus?.shopName || 'PrintDesk Shop'} · Counter {submittedResult.pcId}
            </div>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={resetForAnotherJob}
              className="w-full sm:w-auto px-5 py-2.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white"
            >
              Send Another Print Job
            </button>
            {onReturnToOperator && (
              <button
                type="button"
                onClick={onReturnToOperator}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Return to Operator Queue
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 pb-24 lg:pb-10">
      {/* Compact Sticky Header with Live Verified Online/Offline Indicator */}
      <header className="sticky top-0 z-30 min-h-[56px] bg-[#141B28] border-b border-[#243044] px-4 py-2 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <PrintDeskLogo size="sm" />
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight truncate">
              PrintDesk <span className="font-normal text-slate-500">·</span>{' '}
              <span className="font-semibold text-blue-400">
                {stationStatus?.shopName || 'Print Counter'}
              </span>{' '}
              <span className="font-mono text-xs text-slate-400">({pcId})</span>
            </div>
            <div
              className={`flex items-center gap-1.5 text-[11px] font-semibold ${
                isServiceOnline ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {isServiceOnline ? (
                <>
                  <Wifi className="w-3 h-3 shrink-0" />
                  <span>ONLINE · Ready to Accept Print Files</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3 h-3 shrink-0" />
                  <span>PRINTING SERVICE OFFLINE · {offlineCauseLabel}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void verifyStationAvailability(false)}
            disabled={rechecking}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 whitespace-nowrap"
            title="Re-check service status"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${rechecking ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Check Status</span>
          </button>
          {onReturnToOperator && (
            <button
              type="button"
              onClick={onReturnToOperator}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Operator View
            </button>
          )}
        </div>
      </header>

      {/* Prominent Red Offline Banner — Automatically hides once verified ONLINE */}
      {!isServiceOnline && (
        <div
          role="alert"
          className="bg-red-950/90 border-b border-red-500/50 px-4 py-4"
        >
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/20 border border-red-500/40 text-red-400 flex items-center justify-center shrink-0">
                <WifiOff className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-bold tracking-wide uppercase text-red-200">
                  PRINTING SERVICE OFFLINE — {offlineCauseLabel}
                </div>
                <p className="text-xs text-red-100/90 leading-relaxed">
                  {stationStatus?.error || OFFLINE_CUSTOMER_MESSAGE}
                </p>
                <p className="text-[11px] text-red-300/80">
                  This page automatically checks every 10 seconds and will unlock as soon as counter{' '}
                  <span className="font-mono font-semibold">{pcId}</span> comes back online.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={rechecking}
              onClick={() => void verifyStationAvailability(false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-500 text-white shrink-0 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rechecking ? 'animate-spin' : ''}`} />
              Retry Connection
            </button>
          </div>
        </div>
      )}

      {/* Main Responsive Layout */}
      <main className="max-w-6xl mx-auto px-4 py-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleSubmit} className="lg:col-span-7 space-y-5">
          {/* Customer Info */}
          <section className="bg-[#121826] border border-slate-800 rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-semibold text-white">Customer Details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 block">
                <span className="text-xs text-slate-400">Your Name (optional)</span>
                <input
                  type="text"
                  placeholder="e.g. Rahul"
                  maxLength={80}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full h-11 px-3 text-sm rounded-lg bg-[#0B0F17] border border-slate-700 text-white placeholder:text-slate-500"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-xs text-slate-400">Job Label (optional)</span>
                <input
                  type="text"
                  placeholder="e.g. Aadhaar Xerox or Resume"
                  maxLength={100}
                  value={jobName}
                  onChange={(e) => setJobName(e.target.value)}
                  className="w-full h-11 px-3 text-sm rounded-lg bg-[#0B0F17] border border-slate-700 text-white placeholder:text-slate-500"
                />
              </label>
            </div>
          </section>

          {/* Print Type Selector */}
          <section className="bg-[#121826] border border-slate-800 rounded-xl p-4 space-y-4">
            <h2 className="text-sm font-semibold text-white">1. Choose Print Type</h2>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setMode('id_card');
                  setSettings((prev) => ({
                    ...prev,
                    paperSize: 'A4',
                    placement: 'upper_half',
                    idCardMode: prev.idCardMode || 'front_and_back',
                  }));
                }}
                className={`min-h-[60px] p-3 rounded-xl border text-left transition-colors flex items-center gap-3 ${
                  mode === 'id_card'
                    ? 'border-blue-500 bg-blue-600/15 text-blue-300'
                    : 'border-slate-800 bg-[#0B0F17] text-slate-300 hover:border-slate-700'
                }`}
              >
                <CreditCard className="w-5 h-5 shrink-0" />
                <div>
                  <div className="text-xs font-semibold">ID / Card Printing</div>
                  <div className="text-[11px] opacity-75">Front &amp; back on A4</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMode('document')}
                className={`min-h-[60px] p-3 rounded-xl border text-left transition-colors flex items-center gap-3 ${
                  mode === 'document'
                    ? 'border-blue-500 bg-blue-600/15 text-blue-300'
                    : 'border-slate-800 bg-[#0B0F17] text-slate-300 hover:border-slate-700'
                }`}
              >
                <FileText className="w-5 h-5 shrink-0" />
                <div>
                  <div className="text-xs font-semibold">Document / Photo</div>
                  <div className="text-[11px] opacity-75">PDF, JPG, PNG files</div>
                </div>
              </button>
            </div>

            {mode === 'id_card' ? (
              <div className="space-y-4 pt-1">
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['front_and_back', 'Front & Back'],
                      ['front_only', 'Front Only'],
                      ['back_only', 'Back Only'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setSettings({ ...settings, idCardMode: val as IdCardMode })}
                      className={`min-h-[44px] px-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                        settings.idCardMode === val
                          ? 'border-blue-500 bg-blue-600 text-white'
                          : 'border-slate-800 bg-[#0B0F17] text-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {settings.idCardMode !== 'back_only' && (
                    <IdCardSlot
                      label="Front Side"
                      required
                      item={frontSlot}
                      onSelect={(file) => void handleSelectIdSlot('front', file)}
                      onRotate={() =>
                        setFrontSlot((prev) =>
                          prev ? { ...prev, rotation: (prev.rotation + 90) % 360 } : prev
                        )
                      }
                      onCrop={() => setCropTarget('front')}
                      onRemove={() => setFrontSlot(null)}
                    />
                  )}
                  {settings.idCardMode !== 'front_only' && (
                    <IdCardSlot
                      label="Back Side"
                      required
                      item={backSlot}
                      onSelect={(file) => void handleSelectIdSlot('back', file)}
                      onRotate={() =>
                        setBackSlot((prev) =>
                          prev ? { ...prev, rotation: (prev.rotation + 90) % 360 } : prev
                        )
                      }
                      onCrop={() => setCropTarget('back')}
                      onRemove={() => setBackSlot(null)}
                    />
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    replaceDocIndexRef.current = null;
                    docInputRef.current?.click();
                  }}
                  className="w-full py-6 px-4 rounded-xl border-2 border-dashed border-slate-700 hover:border-blue-500 bg-[#0B0F17] flex flex-col items-center justify-center gap-2 text-center transition-colors"
                >
                  <Upload className="w-6 h-6 text-blue-400" />
                  <span className="text-sm font-semibold text-white">
                    Tap to Select Documents or Photos
                  </span>
                  <span className="text-xs text-slate-400">
                    PDF, JPG, JPEG, PNG, WebP · Max {uploadLimitMb} MB per file
                  </span>
                </button>
                <input
                  ref={docInputRef}
                  type="file"
                  multiple
                  accept=".pdf,image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    void handleSelectDocs(e.target.files);
                    e.target.value = '';
                  }}
                />

                {docItems.length > 0 && (
                  <ul className="space-y-2">
                    {docItems.map((item, idx) => (
                      <li
                        key={item.id}
                        className="flex items-center gap-3 p-2.5 rounded-xl bg-[#0B0F17] border border-slate-800"
                      >
                        <div className="w-12 h-12 rounded-lg bg-slate-900 border border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                          {item.previewUrl ? (
                            <img
                              src={item.previewUrl}
                              alt={item.file.name}
                              className="w-full h-full object-cover"
                              style={{ transform: `rotate(${item.rotation}deg)` }}
                            />
                          ) : (
                            <ImageIcon className="w-5 h-5 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">
                            {item.file.name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                            {formatBytes(item.file.size)} · {item.pageCount}{' '}
                            {item.pageCount === 1 ? 'page' : 'pages'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setDocItems((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, rotation: (it.rotation + 90) % 360 } : it
                                )
                              )
                            }
                            className="p-2 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
                            title="Rotate"
                          >
                            <RotateCw className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              replaceDocIndexRef.current = idx;
                              docInputRef.current?.click();
                            }}
                            className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
                          >
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDocItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10"
                            title="Remove"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {fileError && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                {fileError}
              </div>
            )}
          </section>

          {/* Print Preferences */}
          <section className="bg-[#121826] border border-slate-800 rounded-xl p-4 space-y-4">
            <h2 className="text-sm font-semibold text-white">2. Print Preferences</h2>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-slate-300 block">Color</span>
                <div className="grid grid-cols-2 p-1 rounded-lg bg-[#0B0F17] border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setSettings({ ...settings, colorMode: 'bw' })}
                    className={`min-h-[38px] text-xs font-medium rounded-md transition-colors ${
                      settings.colorMode === 'bw'
                        ? 'bg-slate-800 text-white shadow-sm'
                        : 'text-slate-400'
                    }`}
                  >
                    B&amp;W
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettings({ ...settings, colorMode: 'color' })}
                    className={`min-h-[38px] text-xs font-medium rounded-md transition-colors ${
                      settings.colorMode === 'color'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-400'
                    }`}
                  >
                    Color
                  </button>
                </div>
              </div>

              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-slate-300 block">Copies</span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={settings.copies}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      copies: Math.max(1, Math.min(99, Number(e.target.value) || 1)),
                    })
                  }
                  className="w-full h-11 px-3 text-sm font-mono tabular-nums rounded-lg bg-[#0B0F17] border border-slate-700 text-white"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-slate-300">Paper Size</span>
                <select
                  value={settings.paperSize}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      paperSize: e.target.value as PaperSizeKey,
                    })
                  }
                  className="w-full h-11 px-3 text-sm rounded-lg bg-[#0B0F17] border border-slate-700 text-white"
                >
                  {Object.values(PAPER_SIZES_MM).map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                  <option value="CUSTOM">Custom Size (mm)</option>
                </select>
              </label>

              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-slate-300">Orientation</span>
                <select
                  value={settings.orientation}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      orientation: e.target.value as 'portrait' | 'landscape',
                    })
                  }
                  className="w-full h-11 px-3 text-sm rounded-lg bg-[#0B0F17] border border-slate-700 text-white"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </label>
            </div>

            {settings.paperSize === 'CUSTOM' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs text-slate-400">Width (mm)</span>
                  <input
                    type="number"
                    min={50}
                    max={450}
                    value={settings.customWidthMm || 210}
                    onChange={(e) =>
                      setSettings({ ...settings, customWidthMm: Number(e.target.value) || 210 })
                    }
                    className="w-full h-10 px-3 text-sm font-mono rounded-lg bg-[#0B0F17] border border-slate-700 text-white"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-xs text-slate-400">Height (mm)</span>
                  <input
                    type="number"
                    min={50}
                    max={600}
                    value={settings.customHeightMm || 297}
                    onChange={(e) =>
                      setSettings({ ...settings, customHeightMm: Number(e.target.value) || 297 })
                    }
                    className="w-full h-10 px-3 text-sm font-mono rounded-lg bg-[#0B0F17] border border-slate-700 text-white"
                  />
                </label>
              </div>
            )}

            {mode === 'document' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1.5 block">
                  <span className="text-xs font-medium text-slate-300">Scaling</span>
                  <select
                    value={settings.scaling}
                    onChange={(e) =>
                      setSettings({ ...settings, scaling: e.target.value as 'fit' | 'actual' })
                    }
                    className="w-full h-11 px-3 text-sm rounded-lg bg-[#0B0F17] border border-slate-700 text-white"
                  >
                    <option value="fit">Fit to Page</option>
                    <option value="actual">Actual Size</option>
                  </select>
                </label>

                {hasPdfDoc && (
                  <label className="space-y-1.5 block">
                    <span className="text-xs font-medium text-slate-300">
                      PDF Pages (e.g. all, 1-3, 5)
                    </span>
                    <input
                      type="text"
                      value={settings.pageRange}
                      onChange={(e) => setSettings({ ...settings, pageRange: e.target.value })}
                      placeholder="all"
                      className="w-full h-11 px-3 text-sm font-mono rounded-lg bg-[#0B0F17] border border-slate-700 text-white"
                    />
                  </label>
                )}
              </div>
            )}

            {/* Xerox Page Placement */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-300 block">Xerox Page Placement</span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    ['upper_half', 'Upper Half'],
                    ['center', 'Center'],
                    ['lower_half', 'Lower Half'],
                    ['custom', 'Custom'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setSettings({ ...settings, placement: val })}
                    className={`min-h-[42px] px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                      settings.placement === val
                        ? 'border-blue-500 bg-blue-600/15 text-blue-300'
                        : 'border-slate-800 bg-[#0B0F17] text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {settings.placement === 'custom' && (
                <label className="block pt-1 space-y-1">
                  <span className="text-xs flex justify-between text-slate-400">
                    <span>Top Offset</span>
                    <span className="font-mono">{settings.customOffsetYMm ?? 20} mm</span>
                  </span>
                  <input
                    type="range"
                    min={5}
                    max={190}
                    value={settings.customOffsetYMm ?? 20}
                    onChange={(e) =>
                      setSettings({ ...settings, customOffsetYMm: Number(e.target.value) })
                    }
                    className="w-full accent-blue-600"
                  />
                </label>
              )}
            </div>

            {/* Non-Destructive Enhancement */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-300 block">
                Document Enhancement (Optional)
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['original', 'Original'],
                    ['crisp_bw', 'Crisp B&W'],
                    ['magic_color', 'Magic Color'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() =>
                      setSettings({ ...settings, enhancement: val as EnhancementMode })
                    }
                    className={`min-h-[42px] px-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                      settings.enhancement === val
                        ? 'border-blue-500 bg-blue-600/15 text-blue-300'
                        : 'border-slate-800 bg-[#0B0F17] text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-400 flex items-start gap-1.5 pt-1 leading-relaxed">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                Rendering adjustment only — your original file, text, QR codes, and ID numbers are
                never altered.
              </p>
            </div>
          </section>

          {submitError && (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/40 text-xs text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          {submitting && (
            <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/30 space-y-2">
              <div className="flex justify-between text-xs font-medium text-blue-300">
                <span>Uploading securely to counter {pcId}...</span>
                <span className="font-mono tabular-nums">{uploadProgress}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-500 transition-all duration-150"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Desktop Submit Button */}
          <div className="hidden lg:block">
            <button
              type="submit"
              disabled={!isServiceOnline || submitting || Boolean(validationError)}
              className="w-full h-12 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              {!isServiceOnline ? (
                <>
                  <WifiOff className="w-4 h-4" />
                  PRINTING SERVICE OFFLINE
                </>
              ) : submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Uploading ({uploadProgress}%)...
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  Send Print Job to {pcId}
                </>
              )}
            </button>
            {validationError && (
              <p className="text-xs text-slate-400 text-center mt-2">{validationError}</p>
            )}
          </div>

          {/* Mobile Sticky Bottom CTA */}
          <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 p-3 bg-[#141B28] border-t border-[#243044]">
            <button
              type="submit"
              disabled={!isServiceOnline || submitting || Boolean(validationError)}
              className={`w-full h-12 rounded-xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-lg disabled:opacity-50 ${
                !isServiceOnline ? 'bg-red-700' : 'bg-blue-600 hover:bg-blue-500'
              }`}
            >
              {!isServiceOnline ? (
                <>
                  <WifiOff className="w-4 h-4" />
                  PRINTING SERVICE OFFLINE
                </>
              ) : submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Uploading ({uploadProgress}%)...
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  Send Print Job to {pcId}
                </>
              )}
            </button>
          </div>
        </form>

        {/* Live Updating A4 / Sheet Preview Column */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20 bg-[#121826] border border-slate-800 rounded-xl p-5 flex flex-col items-center space-y-4">
          <div className="w-full flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">Live Sheet Preview</h2>
              <p className="text-xs text-slate-400">
                Updates live as you change paper, placement, or card sides.
              </p>
            </div>
            {settings.enhancement !== 'original' && (
              <button
                type="button"
                onClick={() => setShowOriginalCompare((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border whitespace-nowrap ${
                  showOriginalCompare
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'border-slate-700 text-slate-300'
                }`}
              >
                <Eye className="w-3 h-3" />
                {showOriginalCompare ? 'Original' : 'Compare'}
              </button>
            )}
          </div>

          <div className="w-full py-5 px-3 rounded-xl bg-[#080C14] flex justify-center overflow-x-auto">
            <PhysicalSheetPreview
              jobType={mode === 'id_card' ? 'id_card' : 'document'}
              settings={settings}
              items={previewItems}
              compact
              showOriginalCompare={showOriginalCompare}
            />
          </div>

          <p className="text-[11px] text-slate-400 text-center leading-relaxed">
            Your files are stored privately for counter <span className="font-mono">{pcId}</span>{' '}
            and automatically removed after retention expiry.
          </p>
        </aside>
      </main>

      {/* Crop Modal for Front / Back ID card slots */}
      {cropTarget && (cropTarget === 'front' ? frontSlot : backSlot) && (
        <ImageCropModal
          file={(cropTarget === 'front' ? frontSlot : backSlot)!.file}
          title={cropTarget === 'front' ? 'Crop Front ID Side' : 'Crop Back ID Side'}
          lockCr80Aspect
          onCancel={() => setCropTarget(null)}
          onConfirm={async (croppedFile) => {
            const target = cropTarget;
            setCropTarget(null);
            await handleSelectIdSlot(target, croppedFile);
          }}
        />
      )}
    </div>
  );
};

interface IdCardSlotProps {
  label: string;
  required?: boolean;
  item: LocalUploadItem | null;
  onSelect: (file: File | null) => void;
  onRotate: () => void;
  onCrop: () => void;
  onRemove: () => void;
}

const IdCardSlot: React.FC<IdCardSlotProps> = ({
  label,
  item,
  onSelect,
  onRotate,
  onCrop,
  onRemove,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="rounded-xl border border-slate-800 bg-[#0B0F17] p-3 space-y-2.5">
      <div className="flex items-center justify-between text-xs font-semibold text-white">
        <span>{label}</span>
        {item && (
          <span className="text-[11px] font-mono text-slate-400">
            {formatBytes(item.file.size)}
          </span>
        )}
      </div>

      {item ? (
        <>
          <div className="h-32 rounded-lg bg-black/80 overflow-hidden flex items-center justify-center p-1">
            <img
              src={item.previewUrl}
              alt={`${label} preview`}
              className="max-h-full max-w-full object-contain"
              style={{ transform: `rotate(${item.rotation}deg)` }}
            />
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={onRotate}
              className="min-h-[36px] rounded-lg border border-slate-700 text-slate-200 flex items-center justify-center hover:bg-slate-800"
              title="Rotate"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onCrop}
              className="min-h-[36px] rounded-lg border border-slate-700 text-slate-200 flex items-center justify-center hover:bg-slate-800"
              title="Crop"
            >
              <Crop className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="min-h-[36px] rounded-lg border border-slate-700 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
            >
              Swap
            </button>
            <button
              type="button"
              onClick={onRemove}
              className="min-h-[36px] rounded-lg border border-red-500/30 text-red-400 flex items-center justify-center hover:bg-red-500/10"
              title="Remove"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="w-full h-32 rounded-lg border border-dashed border-slate-700 hover:border-blue-500 flex flex-col items-center justify-center gap-1.5 text-slate-400 transition-colors"
        >
          <Upload className="w-5 h-5 text-blue-400" />
          <span className="text-xs font-medium text-slate-200">Upload {label}</span>
          <span className="text-[11px]">Camera or Gallery</span>
        </button>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          onSelect(e.target.files?.[0] || null);
          e.target.value = '';
        }}
      />
    </div>
  );
};
