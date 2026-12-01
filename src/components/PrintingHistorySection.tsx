import React, { useMemo } from 'react';
import {
  CheckCircle2,
  Cloud,
  CreditCard,
  FileText,
  HardDrive,
  History,
  Image as ImageIcon,
  Trash2,
  XCircle,
  AlertCircle,
} from 'lucide-react';
import type { PrintJobRecord } from '../shared/types';

interface PrintingHistorySectionProps {
  pcId: string;
  historyJobs: PrintJobRecord[];
  onRequestClearHistory: () => void;
  onRequestDeleteJob: (job: PrintJobRecord) => void;
}

function formatHistoryDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    });
  } catch {
    return '—';
  }
}

function formatHistoryExactTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  } catch {
    return '—';
  }
}

function getTotalPageCount(job: PrintJobRecord): number {
  if (!job.files || job.files.length === 0) return 1;
  return job.files.reduce((sum, f) => sum + Math.max(1, f.pageCount || 1), 0);
}

export const PrintingHistorySection: React.FC<PrintingHistorySectionProps> = ({
  pcId,
  historyJobs,
  onRequestClearHistory,
  onRequestDeleteJob,
}) => {
  const sortedHistory = useMemo(() => {
    return [...historyJobs].sort((a, b) => {
      const timeA = new Date(a.completedAt || a.submittedAt).getTime();
      const timeB = new Date(b.completedAt || b.submittedAt).getTime();
      return timeB - timeA;
    });
  }, [historyJobs]);

  const renderStatus = (status: PrintJobRecord['status']) => {
    if (status === 'completed') {
      return (
        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Completed
        </span>
      );
    }
    if (status === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          Failed
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 font-semibold">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        Cancelled
      </span>
    );
  };

  return (
    <section
      aria-label="Printing History"
      className="pd-card-3d pd-tilt-card pd-tilt-subtle bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#243044] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#0E131D] border border-slate-200 dark:border-[#243044] flex items-center justify-center pd-accent-text shrink-0">
            <History className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <span>Printing History</span>
              <span className="font-mono text-xs font-medium text-slate-500 dark:text-slate-400">
                ({sortedHistory.length})
              </span>
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Newest jobs on <span className="font-mono font-medium">{pcId}</span> · Metadata is retained even after temporary files are wiped.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={sortedHistory.length === 0}
          onClick={onRequestClearHistory}
          className="pd-btn-surface inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-red-300 dark:border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Clear History
        </button>
      </div>

      {/* Content */}
      {sortedHistory.length === 0 ? (
        <div className="py-10 px-6 text-center space-y-1.5">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            No printing history recorded on {pcId} yet
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Completed, failed, and cancelled print jobs will appear here with date, exact time, page count, copies, and color mode.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#0E131D] border-b border-slate-200 dark:border-[#243044] text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                <th className="py-2.5 px-4">Document / Job</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Exact Time</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Pages</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Copies</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Mode</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-[#243044]">
              {sortedHistory.map((job) => {
                const timestamp = job.completedAt || job.submittedAt;
                const pages = getTotalPageCount(job);
                const allFilesWiped =
                  job.files.length > 0 && job.files.every((f) => Boolean(f.deletedAt));
                const TypeIcon =
                  job.jobType === 'id_card'
                    ? CreditCard
                    : job.jobType === 'photo'
                      ? ImageIcon
                      : FileText;

                return (
                  <tr
                    key={job.jobId}
                    className="hover:bg-slate-50 dark:hover:bg-[#192234] transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="flex items-start gap-2.5 min-w-[180px]">
                        <TypeIcon className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[260px]">
                            {job.jobName || job.files[0]?.originalFilename || job.jobId}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className="font-mono">{job.jobId}</span>
                            <span aria-hidden="true">·</span>
                            <span>{job.customerName || 'Walk-in'}</span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1">
                              {job.source === 'cloud' ? (
                                <Cloud className="w-3 h-3 text-blue-500" />
                              ) : (
                                <HardDrive className="w-3 h-3 text-slate-400" />
                              )}
                              {job.source === 'cloud' ? 'QR' : 'Local'}
                            </span>
                            {allFilesWiped && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="italic text-slate-400">Files cleared</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatHistoryDate(timestamp)}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatHistoryExactTime(timestamp)}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {pages} {pages === 1 ? 'pg' : 'pgs'}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {job.printSettings.copies}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap font-medium text-slate-800 dark:text-slate-200">
                      {job.printSettings.colorMode === 'color' ? (
                        <span className="text-blue-600 dark:text-blue-400 font-semibold">Color</span>
                      ) : (
                        <span>B&amp;W</span>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">{renderStatus(job.status)}</td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onRequestDeleteJob(job)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50"
                        title="Delete this history entry"
                        aria-label={`Delete history entry ${job.jobId}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
