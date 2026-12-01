import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Database,
  Keyboard,
  Loader2,
  Moon,
  Palette,
  Printer,
  RefreshCw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  Trash2,
} from 'lucide-react';
import type { DeviceIdentityInfo, PcStationConfig, PrinterDevice } from '../shared/types';
import { checkBackendHealth, saveStationSettings, type HealthResponse } from '../services/api';
import { isElectronDesktopRuntime } from '../services/printEngine';
import { getTimeBasedGreeting } from './OperatorGreeting';
import { CustomizationPanel } from './CustomizationPanel';
import { ShortcutsSettingsPanel } from './ShortcutsSettingsPanel';

export type SettingsTabKey = 'station' | 'customization' | 'shortcuts';

interface SettingsViewProps {
  station: PcStationConfig;
  deviceIdentity: DeviceIdentityInfo | null;
  isLocalBoundStation: boolean;
  printers: PrinterDevice[];
  printerNotice?: string;
  theme: 'dark' | 'light';
  onThemeChange: (theme: 'dark' | 'light') => void;
  operatorUsername: string;
  onOperatorUsernameChange: (name: string) => void;
  onStationUpdated: (station: PcStationConfig) => void;
  onRefreshPrinters: () => Promise<void>;
  onRequestClearDocuments: () => void;
  onRequestChangeDeviceBinding: () => void;
  initialTab?: SettingsTabKey;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  station,
  deviceIdentity,
  isLocalBoundStation,
  printers,
  printerNotice,
  theme,
  onThemeChange,
  operatorUsername,
  onOperatorUsernameChange,
  onStationUpdated,
  onRefreshPrinters,
  onRequestClearDocuments,
  onRequestChangeDeviceBinding,
  initialTab = 'station',
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTabKey>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const [form, setForm] = useState({
    shopName: station.shopName,
    displayName: station.displayName,
    bwPrinter: station.bwPrinter,
    colorPrinter: station.colorPrinter,
    samePrinter: station.samePrinter,
    uploadLimitMb: station.uploadLimitMb,
    autoPrint: station.autoPrint,
    autoClearMinutes: station.autoClearMinutes,
    theme,
  });

  useEffect(() => {
    setForm({
      shopName: station.shopName,
      displayName: station.displayName,
      bwPrinter: station.bwPrinter,
      colorPrinter: station.colorPrinter,
      samePrinter: station.samePrinter,
      uploadLimitMb: station.uploadLimitMb,
      autoPrint: station.autoPrint,
      autoClearMinutes: station.autoClearMinutes,
      theme,
    });
  }, [station, theme]);

  const [usernameDraft, setUsernameDraft] = useState(operatorUsername);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [refreshingPrinters, setRefreshingPrinters] = useState(false);
  const [testingCloud, setTestingCloud] = useState(false);
  const [healthResult, setHealthResult] = useState<HealthResponse | null>(null);

  useEffect(() => {
    setUsernameDraft(operatorUsername);
  }, [operatorUsername]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setErrorMsg(null);
    const cleanedName = usernameDraft.trim();
    if (!cleanedName) {
      setSaving(false);
      setErrorMsg('Display name cannot be empty.');
      return;
    }
    onOperatorUsernameChange(cleanedName);
    try {
      const updated = await saveStationSettings(station.pcId, {
        ...form,
        colorPrinter: form.samePrinter ? form.bwPrinter : form.colorPrinter,
      });
      onStationUpdated(updated);
      setSavedMsg(`Saved configuration for ${station.pcId}.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save station settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleCloudTest = async () => {
    setTestingCloud(true);
    try {
      const res = await checkBackendHealth();
      setHealthResult(res);
    } catch (err: unknown) {
      setHealthResult({
        ok: false,
        database: 'offline',
        timestamp: new Date().toISOString(),
        error: err instanceof Error ? err.message : 'Backend unreachable',
      });
    } finally {
      setTestingCloud(false);
    }
  };

  const handleCopyPcId = async () => {
    await navigator.clipboard.writeText(station.pcId);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1800);
  };

  return (
    <div className="max-w-4xl space-y-5 pd-animate-enter">
      {/* Settings Section Tabs */}
      <div
        role="tablist"
        aria-label="Settings sections"
        className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] pd-card-3d"
      >
        {(
          [
            { id: 'station', label: 'Station & Printers', icon: SlidersHorizontal },
            { id: 'customization', label: 'Appearance & 3D', icon: Palette },
            { id: 'shortcuts', label: 'Keyboard Shortcuts', icon: Keyboard },
          ] as const
        ).map((tab) => {
          const TabIcon = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(tab.id)}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
                selected
                  ? 'pd-accent-bg text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1C2536]'
              }`}
            >
              <TabIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'customization' && <CustomizationPanel onThemeSync={onThemeChange} />}

      {activeTab === 'shortcuts' && <ShortcutsSettingsPanel />}

      {activeTab === 'station' && (
        <>
          <form onSubmit={handleSave} className="space-y-5">
            {/* Permanent PC Identity */}
            <section className="pd-card-3d pd-tilt-card pd-tilt-subtle bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Station &amp; Device Identity
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Edit the station display label anytime without changing the permanent internal PC ID or QR code.
              </p>
            </div>
            {deviceIdentity && (
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wider ${
                    deviceIdentity.runtime === 'electron_native'
                      ? 'bg-emerald-50 dark:bg-[#0E241E] border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-400'
                      : 'bg-amber-50 dark:bg-[#2A2210] border-amber-200 dark:border-amber-700/60 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {deviceIdentity.runtime === 'electron_native'
                    ? `Windows Native · ${deviceIdentity.deviceFingerprint}`
                    : `Browser Preview · ${deviceIdentity.deviceFingerprint}`}
                </span>
                <button
                  type="button"
                  onClick={onRequestChangeDeviceBinding}
                  className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Change Device Registration
                </button>
              </div>
            )}
          </div>

          {deviceIdentity && (
            <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
              <span>
                {deviceIdentity.runtime === 'electron_native'
                  ? `Native Windows PC (${deviceIdentity.hostname || 'Windows'}) · Local binding saved in printdesk-device.json.`
                  : 'Browser preview mode: physical Windows hardware cannot be detected in a browser; binding is stored in this browser profile.'}
              </span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                {isLocalBoundStation
                  ? `Bound to this PC (${station.pcId})`
                  : `Viewing remote station (${station.pcId})`}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300 block">
                Permanent Internal PC ID (Immutable)
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={station.pcId}
                  className="w-full h-10 px-3 text-sm font-mono font-semibold rounded-lg bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-slate-800 text-blue-600 dark:text-blue-400"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyPcId()}
                  className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                  title="Copy PC ID"
                >
                  {copiedId ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Shop Name
              </span>
              <input
                type="text"
                required
                maxLength={80}
                value={form.shopName}
                onChange={(e) => setForm({ ...form, shopName: e.target.value })}
                className="w-full h-10 px-3 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Station Display Label (Editable)
              </span>
              <input
                type="text"
                required
                maxLength={60}
                value={form.displayName}
                onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                className="w-full h-10 px-3 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Operator Display Name (Dashboard Greeting)
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={40}
                  placeholder="e.g. Jpbiswaranjan"
                  value={usernameDraft}
                  onChange={(e) => setUsernameDraft(e.target.value)}
                  className="w-full h-10 px-3 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    const cleaned = usernameDraft.trim();
                    if (!cleaned) {
                      setSavedMsg(null);
                      setErrorMsg('Display name cannot be empty.');
                      return;
                    }
                    setErrorMsg(null);
                    onOperatorUsernameChange(cleaned);
                    setSavedMsg('Saved display name.');
                  }}
                  className="h-10 px-3.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141B28] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Apply Name
                </button>
              </div>
            </label>

            <div className="h-10 px-3 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Greeting preview</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {usernameDraft.trim()
                  ? `${getTimeBasedGreeting()}, ${usernameDraft.trim()}`
                  : getTimeBasedGreeting()}
              </span>
            </div>
          </div>
        </section>

        {/* Printer Assignment */}
        <section className="pd-card-3d pd-tilt-card pd-tilt-subtle bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Printer Assignment ({station.pcId})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isElectronDesktopRuntime()
                  ? 'Select from installed Windows printers on this counter PC.'
                  : 'Browser mode: enter exact Windows printer names for desktop sync, or run the Electron Windows desktop build for automatic spooler discovery.'}
              </p>
            </div>
            <button
              type="button"
              disabled={refreshingPrinters}
              onClick={async () => {
                setRefreshingPrinters(true);
                await onRefreshPrinters();
                setRefreshingPrinters(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingPrinters ? 'animate-spin' : ''}`} />
              Detect Printers
            </button>
          </div>

          {printerNotice && (
            <div className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5 flex items-start gap-2">
              <Printer className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
              <span>{printerNotice}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Black &amp; White Printer
              </span>
              {printers.length > 0 ? (
                <select
                  value={form.bwPrinter}
                  onChange={(e) => setForm({ ...form, bwPrinter: e.target.value })}
                  className="w-full h-10 px-3 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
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
                  value={form.bwPrinter}
                  onChange={(e) => setForm({ ...form, bwPrinter: e.target.value })}
                  className="w-full h-10 px-3 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              )}
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Color Printer
              </span>
              {printers.length > 0 ? (
                <select
                  disabled={form.samePrinter}
                  value={form.samePrinter ? form.bwPrinter : form.colorPrinter}
                  onChange={(e) => setForm({ ...form, colorPrinter: e.target.value })}
                  className="w-full h-10 px-3 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 disabled:opacity-50"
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
                  disabled={form.samePrinter}
                  placeholder="e.g. Epson EcoTank L3250"
                  value={form.samePrinter ? form.bwPrinter : form.colorPrinter}
                  onChange={(e) => setForm({ ...form, colorPrinter: e.target.value })}
                  className="w-full h-10 px-3 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                />
              )}
            </label>
          </div>

          <label className="inline-flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.samePrinter}
              onChange={(e) => setForm({ ...form, samePrinter: e.target.checked })}
              className="w-4 h-4 rounded accent-blue-600"
            />
            <span>Use same printer for both B&amp;W and Color jobs</span>
          </label>
        </section>

        {/* Upload Security, Retention & Workflow */}
        <section className="pd-card-3d pd-tilt-card pd-tilt-subtle bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Upload Protection, Document Retention &amp; Theme
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Permanent QR uploads are protected by live station heartbeat checks, file-signature verification, rate limiting, and automatic file expiration.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Max File Size per Upload (MB)
              </span>
              <input
                type="number"
                min={1}
                max={100}
                value={form.uploadLimitMb}
                onChange={(e) =>
                  setForm({
                    ...form,
                    uploadLimitMb: Math.max(1, Math.min(100, Number(e.target.value) || 25)),
                  })
                }
                className="w-full h-10 px-3 text-sm font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Auto-Delete Temporary Files After (minutes)
              </span>
              <input
                type="number"
                min={5}
                max={1440}
                value={form.autoClearMinutes}
                onChange={(e) =>
                  setForm({
                    ...form,
                    autoClearMinutes: Math.max(5, Math.min(1440, Number(e.target.value) || 30)),
                  })
                }
                className="w-full h-10 px-3 text-sm font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                Require Operator Review Before Printing (Auto-Print OFF by default)
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Keep Auto-Print disabled so you always inspect customer files, page counts, and paper placement first.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={form.autoPrint}
                onChange={(e) => setForm({ ...form, autoPrint: e.target.checked })}
                className="w-4 h-4 rounded accent-blue-600"
              />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {form.autoPrint ? 'Auto-Print ON' : 'Manual Review (Recommended)'}
              </span>
            </label>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-[#243044] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Appearance Theme (Dark &amp; Light Only)
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Switches instantly without restarting and restores automatically on startup.
              </p>
            </div>
            <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044]">
              <button
                type="button"
                onClick={() => {
                  setForm({ ...form, theme: 'dark' });
                  onThemeChange('dark');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  theme === 'dark'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Dark Mode
              </button>
              <button
                type="button"
                onClick={() => {
                  setForm({ ...form, theme: 'light' });
                  onThemeChange('light');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  theme === 'light'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                Light Mode
              </button>
            </div>
          </div>
        </section>

        {/* Save Bar */}
        <div className="flex items-center justify-between gap-4">
          <div>
            {savedMsg && (
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                {savedMsg}
              </span>
            )}
            {errorMsg && (
              <span className="text-xs font-medium text-red-600 dark:text-red-400">{errorMsg}</span>
            )}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="pd-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg disabled:opacity-50 whitespace-nowrap"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Station Settings
          </button>
        </div>
      </form>

      {/* Diagnostics & Document Cleanup */}
      <section className="pd-card-3d pd-tilt-card pd-tilt-subtle bg-white dark:bg-[#121826] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Cloud Backend &amp; Temporary Document Cleanup
            </h2>
            {healthResult ? (
              <p
                className={`text-xs font-mono ${
                  healthResult.ok
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {healthResult.ok
                  ? `ONLINE · PostgreSQL healthy · ${healthResult.latencyMs}ms`
                  : `OFFLINE · ${healthResult.error || 'Cloud backend unreachable'}`}
              </p>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Wiping temporary documents deletes uploaded files from disk while keeping Printing History metadata and {station.pcId}&apos;s permanent PC identity &amp; QR code intact.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={testingCloud}
              onClick={() => void handleCloudTest()}
              className="pd-btn-surface inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {testingCloud ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Database className="w-3.5 h-3.5" />
              )}
              Test Cloud Connection
            </button>
            <button
              type="button"
              onClick={onRequestClearDocuments}
              className="pd-btn-surface inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Wipe Temp Files (Keep History &amp; QR)
            </button>
          </div>
        </div>
      </section>
        </>
      )}
    </div>
  );
};
