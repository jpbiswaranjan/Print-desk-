import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  FileText,
  Image as ImageIcon,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_PRINT_SETTINGS,
  formatBytes,
  type JobType,
  type PrintJobRecord,
  type PrintSettings,
} from '../shared/types';
import { importLocalJob } from '../services/api';
import { inspectPdfPageCount } from '../services/pdfEngine';

interface LocalImportModalProps {
  open: boolean;
  inline?: boolean;
  pcId: string;
  uploadLimitMb: number;
  initialMode?: JobType;
  initialFiles?: File[];
  onClose?: () => void;
  onJobCreated: (job: PrintJobRecord) => void;
}

export const LocalImportModal: React.FC<LocalImportModalProps> = ({
  open,
  inline = false,
  pcId,
  uploadLimitMb,
  initialMode = 'document',
  initialFiles = [],
  onClose,
  onJobCreated,
}) => {
  const [jobType, setJobType] = useState<JobType>(initialMode);
  const [customerName, setCustomerName] = useState('');
  const [files, setFiles] = useState<File[]>(initialFiles);
  const [frontFile, setFrontFile] = useState<File | null>(null);
  const [backFile, setBackFile] = useState<File | null>(null);
  const [settings, setSettings] = useState<PrintSettings>({
    ...DEFAULT_PRINT_SETTINGS,
    colorMode: initialMode === 'photo' ? 'color' : 'bw',
    paperSize: initialMode === 'photo' ? 'PHOTO_4X6' : 'A4',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNote, setSuccessNote] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialFiles.length > 0) {
      setFiles(initialFiles);
    }
  }, [initialFiles]);

  if (!open && !inline) return null;

  const maxBytes = uploadLimitMb * 1024 * 1024;
  const allowed = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

  const handleAddFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    setError(null);
    setSuccessNote(null);
    const next: File[] = [...files];
    for (const f of Array.from(incoming)) {
      if (!allowed.includes(f.type)) {
        setError(`Unsupported file "${f.name}". Allowed: PDF, JPG, PNG, WebP.`);
        continue;
      }
      if (f.size > maxBytes) {
        setError(`"${f.name}" exceeds the ${uploadLimitMb} MB file size limit.`);
        continue;
      }
      next.push(f);
    }
    setFiles(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessNote(null);

    let filesToSend: File[] = [];
    let slots: Array<'front' | 'back' | 'file'> = [];

    if (jobType === 'id_card') {
      const mode = settings.idCardMode || 'front_and_back';
      if (mode === 'front_and_back' && (!frontFile || !backFile)) {
        setError('Please select both Front and Back images for Front & Back ID printing.');
        return;
      }
      if (mode === 'front_only' && !frontFile) {
        setError('Please select a Front side image.');
        return;
      }
      if (mode === 'back_only' && !backFile) {
        setError('Please select a Back side image.');
        return;
      }
      if (frontFile && mode !== 'back_only') {
        filesToSend.push(frontFile);
        slots.push('front');
      }
      if (backFile && mode !== 'front_only') {
        filesToSend.push(backFile);
        slots.push('back');
      }
    } else {
      if (files.length === 0) {
        setError('Please select at least one PDF or image file.');
        return;
      }
      filesToSend = files;
      slots = files.map(() => 'file');
    }

    setSubmitting(true);
    try {
      const pageCounts: number[] = [];
      for (const f of filesToSend) {
        if (f.type === 'application/pdf') {
          try {
            pageCounts.push(await inspectPdfPageCount(f));
          } catch {
            pageCounts.push(1);
          }
        } else {
          pageCounts.push(1);
        }
      }

      const job = await importLocalJob(pcId, {
        files: filesToSend,
        slots,
        rotations: filesToSend.map(() => 0),
        pageCounts,
        customerName: customerName.trim() || 'Walk-in Counter',
        jobName: filesToSend[0]?.name || 'Local Print Job',
        jobType,
        printSettings: settings,
      });

      onJobCreated(job);
      setFiles([]);
      setFrontFile(null);
      setBackFile(null);
      setCustomerName('');
      setSuccessNote(`Added ${job.jobId} to ${pcId} queue for preview & printing.`);
      if (!inline && onClose) {
        onClose();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to import local job.');
    } finally {
      setSubmitting(false);
    }
  };

  const formBody = (
    <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 text-xs">
      {/* Job Mode Selector */}
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ['document', 'Document (PDF / Img)', FileText],
            ['photo', 'Photo Print', ImageIcon],
            ['id_card', 'ID / Card (CR80)', CreditCard],
          ] as const
        ).map(([mode, label, Icon]) => (
          <button
            key={mode}
            type="button"
            onClick={() => {
              setJobType(mode);
              setSettings((prev) => ({
                ...prev,
                colorMode: mode === 'photo' ? 'color' : prev.colorMode,
                paperSize: mode === 'photo' ? 'PHOTO_4X6' : 'A4',
              }));
            }}
            className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg border font-medium transition-colors whitespace-nowrap ${
              jobType === mode
                ? 'border-blue-500 bg-blue-600/12 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            {label}
          </button>
        ))}
      </div>

      <label className="block space-y-1.5">
        <span className="font-medium text-slate-700 dark:text-slate-300">
          Customer / Counter Label (optional)
        </span>
        <input
          type="text"
          placeholder={`e.g. Walk-in at ${pcId}`}
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
          className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
        />
      </label>

      {/* File Pickers */}
      {jobType === 'id_card' ? (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ['front_and_back', 'Front & Back'],
                ['front_only', 'Front Only'],
                ['back_only', 'Back Only'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setSettings({ ...settings, idCardMode: m })}
                className={`py-2 rounded-lg border font-medium ${
                  settings.idCardMode === m
                    ? 'border-blue-500 bg-blue-600/12 text-blue-600 dark:text-blue-400'
                    : 'border-slate-200 dark:border-slate-800 text-slate-500'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {settings.idCardMode !== 'back_only' && (
              <label className="p-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 bg-slate-50 dark:bg-[#0D1117] cursor-pointer flex flex-col items-center justify-center gap-1.5 text-center">
                <Upload className="w-4 h-4 text-blue-500" />
                <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-full">
                  {frontFile ? frontFile.name : 'Select Front Side Image'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => setFrontFile(e.target.files?.[0] || null)}
                />
              </label>
            )}
            {settings.idCardMode !== 'front_only' && (
              <label className="p-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 bg-slate-50 dark:bg-[#0D1117] cursor-pointer flex flex-col items-center justify-center gap-1.5 text-center">
                <Upload className="w-4 h-4 text-blue-500" />
                <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-full">
                  {backFile ? backFile.name : 'Select Back Side Image'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => setBackFile(e.target.files?.[0] || null)}
                />
              </label>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleAddFiles(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className="p-6 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 bg-slate-50 dark:bg-[#0D1117] cursor-pointer flex flex-col items-center justify-center gap-1.5 text-center transition-colors"
          >
            <Upload className="w-5 h-5 text-blue-500" />
            <p className="font-medium text-slate-800 dark:text-slate-200">
              Drag &amp; drop local files here, or click to browse
            </p>
            <p className="text-[11px] text-slate-500">
              PDF, JPG, PNG, WebP · up to {uploadLimitMb} MB per file · routes to {pcId}
            </p>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => handleAddFiles(e.target.files)}
            />
          </div>

          {files.length > 0 && (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              {files.map((f, idx) => (
                <li
                  key={`${f.name}-${idx}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-[#121826]"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {f.name}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">{formatBytes(f.size)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 rounded text-slate-400 hover:text-red-500 hover:bg-red-500/10"
                    title="Remove file"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Quick Settings */}
      <div className="grid grid-cols-3 gap-3">
        <label className="space-y-1">
          <span className="font-medium text-slate-600 dark:text-slate-300">Color</span>
          <select
            value={settings.colorMode}
            onChange={(e) =>
              setSettings({ ...settings, colorMode: e.target.value as 'bw' | 'color' })
            }
            className="w-full h-9 px-2 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
          >
            <option value="bw">B&amp;W</option>
            <option value="color">Color</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-medium text-slate-600 dark:text-slate-300">Copies</span>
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
            className="w-full h-9 px-2.5 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 font-mono text-slate-900 dark:text-slate-100"
          />
        </label>
        <label className="space-y-1">
          <span className="font-medium text-slate-600 dark:text-slate-300">Paper</span>
          <select
            value={settings.paperSize}
            onChange={(e) =>
              setSettings({
                ...settings,
                paperSize: e.target.value as PrintSettings['paperSize'],
              })
            }
            className="w-full h-9 px-2 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
          >
            <option value="A4">A4</option>
            <option value="A5">A5</option>
            <option value="PHOTO_4X6">4×6 Photo</option>
            <option value="PHOTO_5X7">5×7 Photo</option>
          </select>
        </label>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400">
          {error}
        </div>
      )}

      {successNote && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successNote}</span>
        </div>
      )}

      <div className="pt-2 flex items-center justify-end gap-2">
        {!inline && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold disabled:opacity-50"
        >
          {submitting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Plus className="w-3.5 h-3.5" />
          )}
          Add to {pcId} Queue
        </button>
      </div>
    </form>
  );

  if (inline) {
    return (
      <div className="bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Import Local Files to {pcId}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Queue USB, scanner, or desktop files through the exact same physical preview and printer routing pipeline.
          </p>
        </div>
        {formBody}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-xl bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl shadow-lg overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Import Local Print Job ({pcId})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Adds local files to this counter PC&apos;s print queue for preview and printing.
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        {formBody}
      </div>
    </div>
  );
};
