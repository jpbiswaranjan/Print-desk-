import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Keyboard, RotateCcw, Search } from 'lucide-react';
import {
  eventToShortcutCombo,
  formatShortcutTokens,
  useShortcuts,
  type ShortcutCategory,
  type ShortcutCommandId,
} from '../context/ShortcutContext';

const CATEGORIES: ShortcutCategory[] = ['Navigation', 'Workspace Actions', 'Interface'];

export const ShortcutsSettingsPanel: React.FC = () => {
  const {
    enabled,
    setEnabled,
    bindings,
    definitions,
    setHelpOpen,
    setRecording,
    updateBinding,
    resetBindings,
  } = useShortcuts();

  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<ShortcutCommandId | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null
  );

  useEffect(() => {
    setRecording(editingId !== null);
    return () => setRecording(false);
  }, [editingId, setRecording]);

  useEffect(() => {
    if (!editingId) return;

    const handleCapture = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        setEditingId(null);
        setFeedback(null);
        return;
      }

      const combo = eventToShortcutCombo(e);
      if (!combo) return;

      const result = updateBinding(editingId, combo);
      if (!result.ok) {
        setFeedback({ type: 'error', text: result.error || 'Invalid shortcut.' });
        return;
      }

      const label = definitions.find((d) => d.id === editingId)?.label || editingId;
      setEditingId(null);
      setFeedback({ type: 'success', text: `Updated "${label}" to ${combo}.` });
    };

    window.addEventListener('keydown', handleCapture, true);
    return () => window.removeEventListener('keydown', handleCapture, true);
  }, [definitions, editingId, updateBinding]);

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

  return (
    <div className="space-y-5 pd-animate-enter">
      <section className="pd-card-3d pd-tilt-card pd-tilt-subtle bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Keyboard className="w-4 h-4 pd-accent-text shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Keyboard Shortcuts Manager
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                View, search, and customize global shortcuts. Shortcuts trigger the exact same commands as their buttons.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="pd-btn-surface h-8 px-3 rounded-lg border border-slate-300 dark:border-[#2B3950] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1C2536] whitespace-nowrap"
            >
              Open Guide
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                resetBindings();
                setFeedback({ type: 'success', text: 'Restored all shortcuts to default keys.' });
              }}
              className="pd-btn-surface h-8 px-3 rounded-lg border border-slate-300 dark:border-[#2B3950] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1C2536] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Defaults
            </button>
          </div>
        </div>

        {/* Enable switch & Search */}
        <div className="pt-3 border-t border-slate-200 dark:border-[#243044] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search shortcuts..."
              className="w-full h-9 pl-8 pr-3 text-xs rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950] text-slate-900 dark:text-slate-100"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-4 h-4 rounded accent-blue-600"
            />
            <span>Enable global keyboard shortcuts</span>
          </label>
        </div>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`px-3.5 py-2.5 rounded-lg border text-xs font-medium flex items-center gap-2 ${
              feedback.type === 'error'
                ? 'bg-red-50 dark:bg-[#2A1318] border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300'
                : 'bg-emerald-50 dark:bg-[#0E241E] border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {feedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Categorized Shortcut Table */}
        <div className="space-y-5 pt-1">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No shortcuts match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            CATEGORIES.map((category) => {
              const items = filtered.filter((d) => d.category === category);
              if (items.length === 0) return null;
              return (
                <div key={category} className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {category}
                  </h3>
                  <ul className="divide-y divide-slate-200 dark:divide-[#243044] border border-slate-200 dark:border-[#243044] rounded-xl overflow-hidden">
                    {items.map((def) => {
                      const isEditing = editingId === def.id;
                      const tokens = formatShortcutTokens(bindings[def.id]);
                      const isModified = bindings[def.id] !== def.defaultCombo;
                      return (
                        <li
                          key={def.id}
                          className="px-4 py-3 bg-slate-50/50 dark:bg-[#0E131D] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {def.label}
                              </span>
                              {isModified && (
                                <span className="text-[10px] font-medium pd-accent-text">
                                  Custom
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {def.description}
                            </p>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            {isEditing ? (
                              <span className="px-2.5 py-1 rounded-md border border-blue-500/50 bg-blue-500/10 text-[11px] font-medium text-blue-700 dark:text-blue-300 whitespace-nowrap">
                                Press Ctrl/Alt + key... (Esc to cancel)
                              </span>
                            ) : (
                              <div className="flex items-center gap-1" aria-label={bindings[def.id]}>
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
                            )}

                            {def.customizable ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setFeedback(null);
                                  setEditingId(isEditing ? null : def.id);
                                }}
                                className="pd-btn-surface h-7 px-2.5 rounded-md border border-slate-300 dark:border-[#2B3950] bg-white dark:bg-[#141B28] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1C2536] whitespace-nowrap"
                              >
                                {isEditing ? 'Cancel' : 'Change'}
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500 w-[58px] text-right">
                                System
                              </span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
};
