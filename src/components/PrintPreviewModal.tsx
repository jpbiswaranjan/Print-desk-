import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  Printer,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  PAPER_SIZES_MM,
  parsePageRange,
  type PaperSizeKey,
  type PcStationConfig,
  type PrinterDevice,
  type PrintJobRecord,
  type PrintSettings,
} from '../shared/types';
import {
  deleteJobFilesOnly,
  fetchPrivateFileBlob,
  updateJobStatus,
} from '../services/api';
import { renderPdfPageToDataUrl } from '../services/pdfEngine';
import {
  executePrintJob,
  isElectronDesktopRuntime,
  resolveTargetPrinter,
  type RenderedSheetAsset,
} from '../services/printEngine';
import { PhysicalSheetPreview, type PreviewSheetItem } from './PhysicalSheetPreview';

interface PrintPreviewModalProps {
  job: PrintJobRecord;
  station: PcStationConfig;
  printers: PrinterDevice[];
  onClose: () => void;
  onJobUpdated: (updated: PrintJobRecord) => void;
}

export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  job,
  station,
  printers,
  onClose,
  onJobUpdated,
}) => {
  const [settings, setSettings] = useState<PrintSettings>({ ...job.printSettings });
  const [renderedPages, setRenderedPages] = useState<PreviewSheetItem[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [showOriginalCompare, setShowOriginalCompare] = useState(false);

  const [printing, setPrinting] = useState(false);
  const [awaitingBrowserConfirm, setAwaitingBrowserConfirm] = useState(false);
  const [printMessage, setPrintMessage] = useState<{
    type: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);
  const [wipingFiles, setWipingFiles] = useState(false);

  const activeFiles = useMemo(
    () => job.files.filter((f) => !f.deletedAt),
    [job.files]
  );

  const loadAndRenderFiles = useCallback(async () => {
    setLoadingFiles(true);
    setLoadError(null);
    try {
      if (activeFiles.length === 0) {
        setRenderedPages([]);
        setLoadError('Temporary files for this job have already been deleted for privacy.');
        return;
      }

      const assets: PreviewSheetItem[] = [];
      for (const file of activeFiles) {
        const blob = await fetchPrivateFileBlob(station.pcId, job.jobId, file.fileId);

        if (file.fileType === 'application/pdf') {
          try {
            // Render selected PDF pages using pdfjs-dist
            const pagesToRender = parsePageRange(settings.pageRange, file.pageCount || 1);
            for (const pNum of pagesToRender) {
              const rendered = await renderPdfPageToDataUrl(blob, pNum, 1.75);
              assets.push({
                id: `${file.fileId}_p${pNum}`,
                slot: file.slot,
                dataUrl: rendered.dataUrl,
                rotation: file.rotation,
                label: `${file.originalFilename} — Page ${pNum} of ${rendered.pageCount}`,
              });
            }
          } catch (pdfErr: unknown) {
            throw new Error(
              `PDF rendering error on "${file.originalFilename}": ${
                pdfErr instanceof Error ? pdfErr.message : 'Unable to parse PDF.'
              }`
            );
          }
        } else {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error(`Unable to read image ${file.originalFilename}`));
            reader.readAsDataURL(blob);
          });
          assets.push({
            id: file.fileId,
            slot: file.slot,
            dataUrl,
            rotation: file.rotation,
            label: file.originalFilename,
          });
        }
      }

      setRenderedPages(assets);
      setActivePageIndex(0);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load job files.');
    } finally {
      setLoadingFiles(false);
    }
  }, [activeFiles, job.jobId, settings.pageRange, station.pcId]);

  useEffect(() => {
    void loadAndRenderFiles();
  }, [loadAndRenderFiles]);

  const targetRoute = useMemo(
    () => resolveTargetPrinter(station, settings, printers),
    [station, settings, printers]
  );

  const handlePersistSettings = async (next: PrintSettings) => {
    setSettings(next);
    try {
      const updated = await updateJobStatus(station.pcId, job.jobId, { printSettings: next });
      onJobUpdated(updated);
    } catch {
      // Non-blocking; operator can still print with local preview settings
    }
  };

  const handlePrintNow = async () => {
    setPrintMessage(null);
    setPrinting(true);
    try {
      // Mark status as printing before invoking print engine
      const printingJob = await updateJobStatus(station.pcId, job.jobId, {
        status: 'printing',
        assignedPrinter: targetRoute.printerName || null,
        printSettings: settings,
      });
      onJobUpdated(printingJob);

      const assets: RenderedSheetAsset[] = renderedPages.map((p) => ({
        slot: p.slot,
        dataUrl: p.dataUrl,
        rotation: p.rotation,
        label: p.label,
      }));

      const result = await executePrintJob({
        jobTitle: job.jobName || job.jobId,
        jobType: job.jobType,
        settings,
        pages: assets,
        station,
        availablePrinters: printers,
      });

      if (!result.dispatched || result.error) {
        const failedJob = await updateJobStatus(station.pcId, job.jobId, {
          status: 'failed',
          errorMessage: result.error || 'Print engine reported an error.',
        });
        onJobUpdated(failedJob);
        setPrintMessage({
          type: 'error',
          text: result.error || 'Print failed.',
        });
        return;
      }

      if (result.confirmedComplete) {
        const completedJob = await updateJobStatus(station.pcId, job.jobId, {
          status: 'completed',
          assignedPrinter: result.printerUsed,
          errorMessage: null,
        });
        onJobUpdated(completedJob);
        setPrintMessage({
          type: 'success',
          text: `Printed successfully on ${result.printerUsed}.`,
        });
      } else {
        // Browser print dialog mode: do NOT falsely mark complete until operator confirms
        setAwaitingBrowserConfirm(true);
        setPrintMessage({
          type: 'info',
          text:
            result.warnings[result.warnings.length - 1] ||
            'Print dialog dispatched. Confirm completion once your printer finishes.',
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Print failed.';
      setPrintMessage({ type: 'error', text: msg });
      try {
        const failedJob = await updateJobStatus(station.pcId, job.jobId, {
          status: 'failed',
          errorMessage: msg,
        });
        onJobUpdated(failedJob);
      } catch {
        // ignore secondary failure
      }
    } finally {
      setPrinting(false);
    }
  };

  const handleConfirmBrowserOutcome = async (succeeded: boolean) => {
    const updated = await updateJobStatus(station.pcId, job.jobId, {
      status: succeeded ? 'completed' : 'failed',
      errorMessage: succeeded ? null : 'Operator reported print did not complete.',
    });
    onJobUpdated(updated);
    setAwaitingBrowserConfirm(false);
    setPrintMessage({
      type: succeeded ? 'success' : 'error',
      text: succeeded
        ? 'Job marked Completed. You can now delete temporary customer files for privacy.'
        : 'Job marked Failed. You can retry printing.',
    });
  };

  const handleWipeFiles = async () => {
    setWipingFiles(true);
    setPrintMessage(null);
    try {
      const res = await deleteJobFilesOnly(station.pcId, job.jobId);
      if (res.job) onJobUpdated(res.job);
      setRenderedPages([]);
      setPrintMessage({
        type: 'success',
        text: 'Temporary files permanently removed from storage. Job metadata retained.',
      });
    } catch (err: unknown) {
      setPrintMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Storage deletion failed. Please retry.',
      });
    } finally {
      setWipingFiles(false);
    }
  };

  const isIdCard = job.jobType === 'id_card';
  const hasPdf = activeFiles.some((f) => f.fileType === 'application/pdf');

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-6xl h-[92vh] bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl shadow-lg flex flex-col overflow-hidden">
        {/* Top Studio Bar */}
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <span className="font-mono text-blue-600 dark:text-blue-400">{job.jobId}</span>
              <span className="truncate">{job.jobName || 'Print Job Preview'}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              <span>{job.customerName || 'Walk-in Customer'}</span>
              <span aria-hidden="true">·</span>
              <span>{job.source === 'cloud' ? 'QR Cloud Upload' : 'Local Import'}</span>
              <span aria-hidden="true">·</span>
              <span>
                Target:{' '}
                <strong className="font-medium text-slate-700 dark:text-slate-200">
                  {targetRoute.printerName || 'Unassigned'}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg p-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
                className="p-1.5 rounded text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700"
                title="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
                className="p-1.5 rounded text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700"
                title="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="px-2 py-1 text-xs font-medium rounded text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 whitespace-nowrap"
              >
                Fit
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800"
              aria-label="Close print preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Studio Main Split */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* Left: Physical Sheet Canvas */}
          <div className="flex-1 bg-slate-100 dark:bg-[#090E1A] overflow-auto p-6 flex flex-col items-center justify-start relative">
            {loadingFiles ? (
              <div className="my-auto flex flex-col items-center gap-3 text-slate-500 dark:text-slate-400">
                <Loader2 className="w-7 h-7 animate-spin text-blue-500" />
                <p className="text-xs font-medium">Rendering physical print sheet...</p>
              </div>
            ) : loadError ? (
              <div className="my-auto max-w-md text-center space-y-3 p-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
                <AlertCircle className="w-7 h-7 text-amber-500 mx-auto" />
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Preview Unavailable
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400">{loadError}</p>
                {activeFiles.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void loadAndRenderFiles()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry Rendering
                  </button>
                )}
              </div>
            ) : (
              <>
                {!isIdCard && renderedPages.length > 1 && (
                  <div className="mb-4 flex items-center gap-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 shadow-sm">
                    <button
                      type="button"
                      disabled={activePageIndex === 0}
                      onClick={() => setActivePageIndex((i) => Math.max(0, i - 1))}
                      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
                      Sheet {activePageIndex + 1} / {renderedPages.length}
                    </span>
                    <button
                      type="button"
                      disabled={activePageIndex >= renderedPages.length - 1}
                      onClick={() =>
                        setActivePageIndex((i) => Math.min(renderedPages.length - 1, i + 1))
                      }
                      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <PhysicalSheetPreview
                  jobType={job.jobType}
                  settings={settings}
                  items={renderedPages}
                  activePageIndex={activePageIndex}
                  zoom={zoom}
                  showOriginalCompare={showOriginalCompare}
                />

                {settings.enhancement !== 'original' && (
                  <div className="mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      onMouseDown={() => setShowOriginalCompare(true)}
                      onMouseUp={() => setShowOriginalCompare(false)}
                      onMouseLeave={() => setShowOriginalCompare(false)}
                      onClick={() => setShowOriginalCompare((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                        showOriginalCompare
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {showOriginalCompare ? 'Showing Original Source' : 'Compare Original'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right: Operator Print Controls */}
          <aside className="w-full lg:w-[340px] border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex flex-col shrink-0">
            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {/* Printer Routing Banner */}
              <div
                className={`p-3 rounded-lg border text-xs ${
                  targetRoute.error
                    ? 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                    : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {settings.colorMode === 'color' ? 'Color Printer Route' : 'Black & White Route'}
                </div>
                <div className="mt-1">
                  {targetRoute.error ? (
                    targetRoute.error
                  ) : (
                    <>
                      Assigned: <span className="font-mono">{targetRoute.printerName}</span>
                      {!isElectronDesktopRuntime() && (
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          Browser mode opens OS print dialog with exact millimeter layout.
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Color & Copies */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="font-medium text-slate-700 dark:text-slate-300 block">
                    Color Mode
                  </label>
                  <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => void handlePersistSettings({ ...settings, colorMode: 'bw' })}
                      className={`py-1.5 rounded-md font-medium transition-colors ${
                        settings.colorMode === 'bw'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      B&amp;W
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePersistSettings({ ...settings, colorMode: 'color' })}
                      className={`py-1.5 rounded-md font-medium transition-colors ${
                        settings.colorMode === 'color'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      Color
                    </button>
                  </div>
                </div>

                <label className="space-y-1.5">
                  <span className="font-medium text-slate-700 dark:text-slate-300 block">
                    Copies
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={settings.copies}
                    onChange={(e) =>
                      void handlePersistSettings({
                        ...settings,
                        copies: Math.max(1, Math.min(99, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </label>
              </div>

              {/* Paper Size & Orientation */}
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1.5">
                  <span className="font-medium text-slate-700 dark:text-slate-300 block">
                    Paper Size
                  </span>
                  <select
                    value={settings.paperSize}
                    onChange={(e) =>
                      void handlePersistSettings({
                        ...settings,
                        paperSize: e.target.value as PaperSizeKey,
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  >
                    {Object.values(PAPER_SIZES_MM).map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label}
                      </option>
                    ))}
                    <option value="CUSTOM">Custom (mm)</option>
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="font-medium text-slate-700 dark:text-slate-300 block">
                    Orientation
                  </span>
                  <select
                    value={settings.orientation}
                    onChange={(e) =>
                      void handlePersistSettings({
                        ...settings,
                        orientation: e.target.value as 'portrait' | 'landscape',
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  >
                    <option value="portrait">Portrait</option>
                    <option value="landscape">Landscape</option>
                  </select>
                </label>
              </div>

              {settings.paperSize === 'CUSTOM' && (
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-slate-600 dark:text-slate-400">Width (mm)</span>
                    <input
                      type="number"
                      min={50}
                      max={450}
                      value={settings.customWidthMm || 210}
                      onChange={(e) =>
                        void handlePersistSettings({
                          ...settings,
                          customWidthMm: Number(e.target.value) || 210,
                        })
                      }
                      className="w-full h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-600 dark:text-slate-400">Height (mm)</span>
                    <input
                      type="number"
                      min={50}
                      max={600}
                      value={settings.customHeightMm || 297}
                      onChange={(e) =>
                        void handlePersistSettings({
                          ...settings,
                          customHeightMm: Number(e.target.value) || 297,
                        })
                      }
                      className="w-full h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono"
                    />
                  </label>
                </div>
              )}

              {/* Placement */}
              <div className="space-y-1.5">
                <label className="font-medium text-slate-700 dark:text-slate-300 block">
                  Page Placement
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['upper_half', 'Upper Half'],
                      ['center', 'Center of Page'],
                      ['lower_half', 'Lower Half'],
                      ['custom', 'Custom Offset'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => void handlePersistSettings({ ...settings, placement: val })}
                      className={`py-2 px-2.5 rounded-lg border text-left font-medium transition-colors ${
                        settings.placement === val
                          ? 'border-blue-500 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {settings.placement === 'custom' && (
                  <label className="block pt-1 space-y-1">
                    <span className="flex justify-between text-slate-500">
                      <span>Top Offset</span>
                      <span className="font-mono tabular-nums">{settings.customOffsetYMm ?? 20} mm</span>
                    </span>
                    <input
                      type="range"
                      min={5}
                      max={200}
                      value={settings.customOffsetYMm ?? 20}
                      onChange={(e) =>
                        void handlePersistSettings({
                          ...settings,
                          customOffsetYMm: Number(e.target.value),
                        })
                      }
                      className="w-full accent-blue-600"
                    />
                  </label>
                )}
              </div>

              {/* ID Card Side Selector or Document Scaling */}
              {isIdCard ? (
                <div className="space-y-1.5">
                  <label className="font-medium text-slate-700 dark:text-slate-300 block">
                    ID Card Sides (CR80 Preset)
                  </label>
                  <select
                    value={settings.idCardMode || 'front_and_back'}
                    onChange={(e) =>
                      void handlePersistSettings({
                        ...settings,
                        idCardMode: e.target.value as PrintSettings['idCardMode'],
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  >
                    <option value="front_and_back">Front &amp; Back</option>
                    <option value="front_only">Front Only</option>
                    <option value="back_only">Back Only</option>
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1.5">
                    <span className="font-medium text-slate-700 dark:text-slate-300 block">
                      Scaling
                    </span>
                    <select
                      value={settings.scaling}
                      onChange={(e) =>
                        void handlePersistSettings({
                          ...settings,
                          scaling: e.target.value as 'fit' | 'actual',
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    >
                      <option value="fit">Fit to Page</option>
                      <option value="actual">Actual Size</option>
                    </select>
                  </label>

                  <label className="space-y-1.5">
                    <span className="font-medium text-slate-700 dark:text-slate-300 block">
                      Margin (mm)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={settings.marginMm ?? 10}
                      onChange={(e) =>
                        void handlePersistSettings({
                          ...settings,
                          marginMm: Math.max(0, Math.min(30, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono"
                    />
                  </label>
                </div>
              )}

              {hasPdf && (
                <label className="space-y-1.5 block">
                  <span className="font-medium text-slate-700 dark:text-slate-300 block">
                    PDF Page Range (e.g. all, 1-3, 5)
                  </span>
                  <input
                    type="text"
                    value={settings.pageRange}
                    onChange={(e) => setSettings({ ...settings, pageRange: e.target.value })}
                    onBlur={() => void handlePersistSettings(settings)}
                    placeholder="all"
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono text-slate-900 dark:text-slate-100"
                  />
                </label>
              )}

              {/* Non-destructive Enhancement */}
              <div className="space-y-1.5">
                <label className="font-medium text-slate-700 dark:text-slate-300 block">
                  Rendering Enhancement (Non-Destructive)
                </label>
                <div className="grid grid-cols-3 gap-1.5">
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
                      onClick={() => void handlePersistSettings({ ...settings, enhancement: val })}
                      className={`py-2 px-2 rounded-lg border font-medium transition-colors whitespace-nowrap ${
                        settings.enhancement === val
                          ? 'border-blue-500 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed flex items-start gap-1.5 pt-0.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                  Original document text, QR codes, and numbers remain unaltered.
                </p>
              </div>

              {/* Status Feedback */}
              {printMessage && (
                <div
                  className={`p-3 rounded-lg border text-xs leading-relaxed ${
                    printMessage.type === 'error'
                      ? 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                      : printMessage.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : 'bg-blue-500/10 border-blue-500/30 text-blue-700 dark:text-blue-300'
                  }`}
                >
                  {printMessage.text}
                </div>
              )}

              {/* Explicit Browser Print Verification Buttons */}
              {awaitingBrowserConfirm && (
                <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-2">
                  <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                    Confirm Physical Print Result
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleConfirmBrowserOutcome(true)}
                      className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Printed OK
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleConfirmBrowserOutcome(false)}
                      className="py-2 px-3 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-red-600 hover:text-white text-slate-800 dark:text-slate-200 font-medium"
                    >
                      Print Failed
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Sticky Actions */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1424] space-y-2 shrink-0">
              <button
                type="button"
                disabled={printing || loadingFiles || renderedPages.length === 0 || Boolean(targetRoute.error)}
                onClick={() => void handlePrintNow()}
                className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {printing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Sending to Printer...
                  </>
                ) : (
                  <>
                    <Printer className="w-4 h-4" />
                    Print Job ({settings.copies} {settings.copies === 1 ? 'Copy' : 'Copies'})
                  </>
                )}
              </button>

              {activeFiles.length > 0 && (
                <button
                  type="button"
                  disabled={wipingFiles}
                  onClick={() => void handleWipeFiles()}
                  className="w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400 hover:border-red-500/30 text-xs font-medium transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {wipingFiles ? 'Deleting Temporary Files...' : 'Wipe Temporary Files Now'}
                </button>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
