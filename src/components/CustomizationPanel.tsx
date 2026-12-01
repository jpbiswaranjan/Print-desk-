import React from 'react';
import { Check, Layout, Moon, RotateCcw, Sparkles, Sun } from 'lucide-react';
import {
  usePreferences,
  type AccentPalette,
  type BackgroundAppearance,
  type CardStyleMode,
  type DensityMode,
  type MotionIntensity,
} from '../context/PreferencesContext';

interface CustomizationPanelProps {
  onThemeSync?: (theme: 'dark' | 'light') => void;
}

const ACCENT_OPTIONS: Array<{
  id: AccentPalette;
  label: string;
  swatch: string;
}> = [
  { id: 'blue', label: 'Cobalt Blue', swatch: '#2563eb' },
  { id: 'indigo', label: 'Electric Indigo', swatch: '#4f46e5' },
  { id: 'teal', label: 'Cyan Teal', swatch: '#0d9488' },
  { id: 'emerald', label: 'Studio Emerald', swatch: '#059669' },
  { id: 'amber', label: 'Warm Amber', swatch: '#d97706' },
];

export const CustomizationPanel: React.FC<CustomizationPanelProps> = ({ onThemeSync }) => {
  const { preferences, updatePreferences, resetPreferences } = usePreferences();

  const handleThemePick = (next: 'dark' | 'light') => {
    updatePreferences({ theme: next });
    onThemeSync?.(next);
  };

  return (
    <div className="space-y-5 pd-animate-enter">
      {/* Theme & Accent */}
      <section className="pd-card-3d pd-tilt-card pd-tilt-subtle bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Theme &amp; Accent Color
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Personalize PrintDesk&apos;s visual palette. Changes apply instantly and stay saved on this browser.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              resetPreferences();
              onThemeSync?.('dark');
            }}
            className="pd-btn-surface h-8 px-3 rounded-lg border border-slate-300 dark:border-[#2B3950] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1C2536] inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Defaults
          </button>
        </div>

        {/* Light / Dark Mode */}
        <div className="pt-4 border-t border-slate-200 dark:border-[#243044] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Color Mode
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Choose PrintDesk&apos;s signature dark theme or crisp daylight mode.
            </p>
          </div>
          <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044] shrink-0">
            <button
              type="button"
              onClick={() => handleThemePick('dark')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                preferences.theme === 'dark'
                  ? 'pd-accent-bg text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              Dark Mode
            </button>
            <button
              type="button"
              onClick={() => handleThemePick('light')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                preferences.theme === 'light'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              Light Mode
            </button>
          </div>
        </div>

        {/* Accent Swatches */}
        <div className="pt-4 border-t border-slate-200 dark:border-[#243044] space-y-3">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Accent Color
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Applies to primary action buttons, focus rings, active navigation, and ambient depth highlights.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {ACCENT_OPTIONS.map((opt) => {
              const selected = preferences.accent === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updatePreferences({ accent: opt.id })}
                  className={`pd-btn-surface h-10 px-3 rounded-lg border text-xs font-medium flex items-center justify-between gap-2 transition-colors ${
                    selected
                      ? 'border-slate-900 dark:border-white bg-slate-50 dark:bg-[#1C2536] text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-[#243044] bg-white dark:bg-[#0E131D] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-[#344563]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/10 dark:border-white/15"
                      style={{ backgroundColor: opt.swatch }}
                    />
                    <span className="truncate">{opt.label}</span>
                  </span>
                  {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Surface Depth, Background & Motion */}
      <section className="pd-card-3d pd-tilt-card pd-tilt-subtle bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-5 space-y-5">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 pd-accent-text shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              3D Surfaces, Density &amp; Motion
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Tune surface elevation, backdrop lighting, spacing density, and animation intensity for your device.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-[#243044]">
          {/* Card Style */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Card Surface Style
            </div>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044]">
              {(
                [
                  ['elevated-3d', '3D Depth'],
                  ['glass', 'Glass'],
                  ['flat', 'Flat'],
                ] as Array<[CardStyleMode, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => updatePreferences({ cardStyle: id })}
                  className={`h-8 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    preferences.cardStyle === id
                      ? 'pd-accent-bg text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Background Style */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Background Appearance
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044]">
              {(
                [
                  ['ambient', 'Ambient Depth'],
                  ['clean', 'Clean Solid'],
                ] as Array<[BackgroundAppearance, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => updatePreferences({ backgroundStyle: id })}
                  className={`h-8 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    preferences.backgroundStyle === id
                      ? 'pd-accent-bg text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* UI Density */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              UI Density
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044]">
              {(
                [
                  ['comfortable', 'Comfortable'],
                  ['compact', 'Compact'],
                ] as Array<[DensityMode, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => updatePreferences({ density: id })}
                  className={`h-8 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    preferences.density === id
                      ? 'pd-accent-bg text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Animation Intensity */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Animation Intensity
            </div>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044]">
              {(
                [
                  ['full', 'Full'],
                  ['reduced', 'Reduced'],
                  ['minimal', 'Minimal'],
                ] as Array<[MotionIntensity, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => updatePreferences({ motionIntensity: id })}
                  className={`h-8 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    preferences.motionIntensity === id
                      ? 'pd-accent-bg text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Dashboard Layout & Widgets */}
      <section className="pd-card-3d pd-tilt-card pd-tilt-subtle bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Layout className="w-4 h-4 pd-accent-text shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Sidebar &amp; Dashboard Widgets
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Control which workspace widgets stay visible on your counter dashboard.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-[#243044] border border-slate-200 dark:border-[#243044] rounded-xl overflow-hidden">
          <label className="px-4 py-3 bg-slate-50/70 dark:bg-[#0E131D] flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Compact Desktop Sidebar Rail
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Keep the desktop sidebar collapsed for wider queue tables (also toggleable via Ctrl + B).
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.sidebarCollapsed}
              onChange={(e) => updatePreferences({ sidebarCollapsed: e.target.checked })}
              className="w-4 h-4 rounded accent-blue-600 shrink-0"
            />
          </label>

          <label className="px-4 py-3 bg-slate-50/70 dark:bg-[#0E131D] flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Show Live Clock &amp; Summary Card
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Displays the live 12-hour clock, date, and counter queue counts beside your permanent QR card.
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.showClockWidget}
              onChange={(e) => updatePreferences({ showClockWidget: e.target.checked })}
              className="w-4 h-4 rounded accent-blue-600 shrink-0"
            />
          </label>

          <label className="px-4 py-3 bg-slate-50/70 dark:bg-[#0E131D] flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Show Printing History Section
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Displays completed, failed, and cancelled print job history below the incoming queue.
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.showHistorySection}
              onChange={(e) => updatePreferences({ showHistorySection: e.target.checked })}
              className="w-4 h-4 rounded accent-blue-600 shrink-0"
            />
          </label>
        </div>
      </section>
    </div>
  );
};
