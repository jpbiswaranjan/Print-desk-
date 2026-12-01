import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Search, Settings, X } from 'lucide-react';
import {
  formatShortcutTokens,
  useShortcuts,
  type ShortcutCategory,
} from '../context/ShortcutContext';

interface ShortcutHelpModalProps {
  onOpenShortcutSettings?: () => void;
}

const CATEGORIES: ShortcutCategory[] = ['Navigation', 'Workspace Actions', 'Interface'];

export const ShortcutHelpModal: React.FC<ShortcutHelpModalProps> = ({
  onOpenShortcutSettings,
}) => {
  const { enabled, setEnabled, bindings, definitions, helpOpen, setHelpOpen } = useShortcuts();
  const [query, setQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (helpOpen) {
      setQuery('');
      const raf = window.requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [helpOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return definitions;
    return definitions.filter(
      (def) =>
        def.label.toLowerCase().includes(q) ||
        def.description.toLowerCase().includes(q) ||
        def.category.toLowerCase().includes(q) ||
        bindings[def.id].toLowerCase().includes(q)
    );
  }, [bindings, definitions, query]);

  if (!helpOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcut-help-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setHelpOpen(false);
      }}
    >
      <div className="pd-animate-enter pd-card-3d w-full max-w-2xl max-h-[85vh] bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#243044] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#1C2536] border border-slate-200 dark:border-[#2B3950] flex items-center justify-center pd-accent-text shrink-0">
              <Keyboard className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="shortcut-help-title"
                className="text-sm font-bold text-slate-900 dark:text-white truncate"
              >
                Keyboard Shortcuts
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Navigate stations, import files, and control PrintDesk without leaving the keyboard.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setHelpOpen(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1C2536]"
            aria-label="Close shortcuts guide"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Status Strip */}
        <div className="px-5 py-3 bg-slate-50/70 dark:bg-[#111722] border-b border-slate-200 dark:border-[#243044] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search shortcuts or actions..."
              aria-label="Search keyboard shortcuts"
              className="w-full h-9 pl-8 pr-3 text-xs rounded-lg bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950] text-slate-900 dark:text-slate-100"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-4 h-4 rounded accent-blue-600"
            />
            <span>Shortcuts enabled</span>
          </label>
        </div>

        {/* Shortcuts List */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {!enabled && (
            <div className="px-3.5 py-2.5 rounded-lg bg-amber-50 dark:bg-[#2A2210] border border-amber-200 dark:border-amber-700/60 text-xs text-amber-800 dark:text-amber-300">
              Global keyboard shortcuts are currently paused. Enable them above to activate key bindings.
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No shortcuts match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            CATEGORIES.map((category) => {
              const items = filtered.filter((d) => d.category === category);
              if (items.length === 0) return null;
              return (
                <section key={category} className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {category}
                  </h3>
                  <ul className="divide-y divide-slate-200 dark:divide-[#243044] border border-slate-200 dark:border-[#243044] rounded-xl overflow-hidden">
                    {items.map((def) => {
                      const tokens = formatShortcutTokens(bindings[def.id]);
                      return (
                        <li
                          key={def.id}
                          className="px-3.5 py-2.5 bg-white dark:bg-[#0E131D] flex items-center justify-between gap-4"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {def.label}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {def.description}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0" aria-label={bindings[def.id]}>
                            {tokens.map((tok, idx) => (
                              <React.Fragment key={`${def.id}-${tok}-${idx}`}>
                                <kbd className="pd-kbd">{tok}</kbd>
                                {idx < tokens.length - 1 && (
                                  <span className="text-[10px] text-slate-400" aria-hidden="true">
                                    +
                                  </span>
                                )}
                              </React.Fragment>
                            ))}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50/70 dark:bg-[#111722] border-t border-slate-200 dark:border-[#243044] flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Shortcuts pause automatically while typing in text fields.
          </span>
          <div className="flex items-center gap-2">
            {onOpenShortcutSettings && (
              <button
                type="button"
                onClick={() => {
                  setHelpOpen(false);
                  onOpenShortcutSettings();
                }}
                className="pd-btn-surface h-8 px-3 rounded-lg border border-slate-300 dark:border-[#2B3950] bg-white dark:bg-[#141B28] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1C2536] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Settings className="w-3.5 h-3.5" />
                Customize Shortcuts
              </button>
            )}
            <button
              type="button"
              onClick={() => setHelpOpen(false)}
              className="pd-btn-primary h-8 px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
