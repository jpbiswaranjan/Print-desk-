import React, { useEffect, useState } from 'react';
import { Calendar, Clock, Printer } from 'lucide-react';
import type { PcStationConfig } from '../shared/types';

interface LiveClockCardProps {
  station: PcStationConfig;
  pendingCount: number;
  cloudCount: number;
  historyCount: number;
  onConfigurePrinters: () => void;
}

function formatLocalClock12Hour(date: Date): {
  timeDigits: string;
  period: string;
  fullDate: string;
} {
  const rawHours = date.getHours();
  const period = rawHours >= 12 ? 'PM' : 'AM';
  const hours12 = rawHours % 12 === 0 ? 12 : rawHours % 12;
  const hh = String(hours12).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');

  const fullDate = date.toLocaleDateString(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return {
    timeDigits: `${hh}:${mm}:${ss}`,
    period,
    fullDate,
  };
}

export const LiveClockCard: React.FC<LiveClockCardProps> = ({
  station,
  pendingCount,
  cloudCount,
  historyCount,
  onConfigurePrinters,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  const { timeDigits, period, fullDate } = formatLocalClock12Hour(now);

  return (
    <section
      aria-label="Local System Date and Time"
      className="bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-5 shadow-xs flex flex-col justify-between gap-4 h-full"
    >
      {/* Top Label */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <span>Local Counter Time</span>
        </div>
        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
          System Clock
        </span>
      </div>

      {/* Prominent 12-Hour Live Clock + Full Weekday & Date */}
      <div className="py-1">
        <div className="flex items-baseline gap-2">
          <span
            className="text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white leading-none"
            data-testid="live-clock-time"
          >
            {timeDigits}
          </span>
          <span className="text-base sm:text-lg font-bold font-mono text-blue-600 dark:text-blue-400">
            {period}
          </span>
        </div>
        <div className="mt-2.5 flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300">
          <Calendar className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
          <span data-testid="live-clock-date">{fullDate}</span>
        </div>
      </div>

      {/* Compact Station Summary & Printers Footer */}
      <div className="pt-3 border-t border-slate-200 dark:border-[#243044] space-y-2.5">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-slate-50 dark:bg-[#0E131D] border border-slate-200 dark:border-[#243044] px-2 py-2">
            <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
              Queue
            </div>
            <div className="text-base font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
              {pendingCount}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-[#0E131D] border border-slate-200 dark:border-[#243044] px-2 py-2">
            <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
              QR Jobs
            </div>
            <div className="text-base font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
              {cloudCount}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-[#0E131D] border border-slate-200 dark:border-[#243044] px-2 py-2">
            <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
              History
            </div>
            <div className="text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
              {historyCount}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5 truncate">
            <Printer className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate">
              B&amp;W:{' '}
              <strong className="font-mono font-medium text-slate-700 dark:text-slate-200">
                {station.bwPrinter || 'OS Dialog'}
              </strong>
            </span>
          </span>
          <button
            type="button"
            onClick={onConfigurePrinters}
            className="text-blue-600 dark:text-blue-400 hover:underline font-medium shrink-0"
          >
            Printers
          </button>
        </div>
      </div>
    </section>
  );
};
