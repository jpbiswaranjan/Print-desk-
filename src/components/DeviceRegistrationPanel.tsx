import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cpu,
  Globe,
  HardDrive,
  Link2,
  Loader2,
  Monitor,
  Plus,
  RefreshCw,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import {
  isValidPcId,
  sanitizePcId,
  type DeviceIdentityInfo,
  type PcStationSummary,
} from '../shared/types';

interface DeviceRegistrationPanelProps {
  deviceIdentity: DeviceIdentityInfo;
  existingStations: PcStationSummary[];
  backendOnline: boolean;
  backendError?: string;
  submitting: boolean;
  errorMessage?: string | null;
  onRetryConnection: () => Promise<void>;
  onRegisterNewPc: (params: {
    pcId: string;
    displayName: string;
    shopName: string;
  }) => Promise<void>;
  onBindExistingStation: (pcId: string) => Promise<void>;
}

function generateFreshPcId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 6; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let suffix = '';
  for (let i = 0; i < 6; i++) suffix += chars[bytes[i] % chars.length];
  return `PC-${suffix}`;
}

export const DeviceRegistrationPanel: React.FC<DeviceRegistrationPanelProps> = ({
  deviceIdentity,
  existingStations,
  backendOnline,
  backendError,
  submitting,
  errorMessage,
  onRetryConnection,
  onRegisterNewPc,
  onBindExistingStation,
}) => {
  const [pcIdInput, setPcIdInput] = useState<string>(deviceIdentity.suggestedPcId);
  const [displayNameInput, setDisplayNameInput] = useState<string>(
    deviceIdentity.hostname ? `${deviceIdentity.hostname} Counter PC` : 'Counter PC'
  );
  const [shopNameInput, setShopNameInput] = useState<string>('PrintDesk Cyber Café');
  const [localValidationError, setLocalValidationError] = useState<string | null>(null);

  useEffect(() => {
    setPcIdInput((prev) => prev || deviceIdentity.suggestedPcId);
    if (deviceIdentity.hostname) {
      setDisplayNameInput((prev) =>
        prev === 'Counter PC' ? `${deviceIdentity.hostname} Counter PC` : prev
      );
    }
  }, [deviceIdentity.hostname, deviceIdentity.suggestedPcId]);

  const isNative = deviceIdentity.runtime === 'electron_native';
  const cleanedId = sanitizePcId(pcIdInput);
  const alreadyRegisteredMatch = existingStations.find((s) => s.pcId === cleanedId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalValidationError(null);

    if (!isValidPcId(cleanedId)) {
      setLocalValidationError(
        'Permanent PC ID must be 2–24 characters using uppercase letters, numbers, hyphens, or underscores.'
      );
      return;
    }

    if (alreadyRegisteredMatch) {
      setLocalValidationError(
        `Station "${cleanedId}" is already registered. Use "Bind Existing Station" on the right to connect this PC to it, or choose a different PC ID.`
      );
      return;
    }

    await onRegisterNewPc({
      pcId: cleanedId,
      displayName: displayNameInput.trim() || `${cleanedId} Counter PC`,
      shopName: shopNameInput.trim() || 'PrintDesk Cyber Café',
    });
  };

  return (
    <div className="max-w-5xl mx-auto py-4 space-y-5">
      {/* Device Runtime & Identification Banner */}
      <section className="bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-5 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
              {isNative ? <Cpu className="w-5 h-5" /> : <Globe className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold text-slate-900 dark:text-white">
                  Register This Counter PC
                </h1>
                <span
                  className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wider ${
                    isNative
                      ? 'bg-emerald-50 dark:bg-[#0E241E] border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-400'
                      : 'bg-amber-50 dark:bg-[#2A2210] border-amber-200 dark:border-amber-700/60 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {isNative ? 'Windows Native Device Identity' : 'Browser Preview Mode'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                {isNative
                  ? 'PrintDesk identified this Windows installation using its local hardware identity and stores its permanent station binding in local AppData.'
                  : 'Browser preview cannot read your physical Windows hostname or MachineGuid. This browser profile stores a separate local profile identity so it never forces another PC’s station.'}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-200 dark:border-[#243044] text-xs">
          <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044]">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {isNative ? 'Detected PC Hostname' : 'Runtime Environment'}
            </div>
            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
              {isNative ? deviceIdentity.hostname || 'Windows PC' : 'Web Browser Preview'}
            </div>
          </div>

          <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044]">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {isNative ? 'Machine Fingerprint' : 'Browser Profile ID'}
            </div>
            <div className="font-mono font-semibold text-blue-600 dark:text-blue-400 mt-0.5 truncate">
              {deviceIdentity.deviceFingerprint}
            </div>
          </div>

          <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044]">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Identity Storage
            </div>
            <div className="font-mono text-[11px] font-medium text-slate-700 dark:text-slate-300 mt-0.5 truncate">
              {isNative ? 'printdesk-device.json (AppData)' : 'Browser LocalStorage'}
            </div>
          </div>
        </div>
      </section>

      {/* Offline Guard */}
      {!backendOnline && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-[#2A1318] border border-red-300 dark:border-red-700/70 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-red-700 dark:text-red-300">
            <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-bold uppercase tracking-wide">PRINTING SERVICE OFFLINE</div>
              <p className="mt-0.5">
                {backendError ||
                  'Cloud backend is unreachable. Registration requires a verified connection to issue a permanent QR code.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onRetryConnection()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry Connection
          </button>
        </div>
      )}

      {/* Setup Grid: Register New PC vs Bind Existing Station */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Register This PC as a New Permanent Station */}
        <section
          className={`${
            existingStations.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12'
          } bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-5 shadow-xs space-y-4`}
        >
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Monitor className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Create Permanent Station for This PC
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Issues a dedicated permanent QR code, isolated print queue, printer routing, and printing history saved specifically to this installation.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="register-pc-id"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Permanent Internal PC ID
                </label>
                <button
                  type="button"
                  onClick={() => setPcIdInput(generateFreshPcId())}
                  className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Generate Unique ID
                </button>
              </div>
              <input
                id="register-pc-id"
                type="text"
                required
                maxLength={24}
                placeholder="e.g. COUNTER-01 or DESKTOP-PC"
                value={pcIdInput}
                onChange={(e) => {
                  setPcIdInput(e.target.value.toUpperCase());
                  setLocalValidationError(null);
                }}
                className="w-full h-10 px-3 text-sm font-mono font-semibold rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950] text-slate-900 dark:text-slate-100"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Permanent internal identifier (letters, numbers, hyphens, underscores). You can rename the station label anytime later without changing this ID or QR code.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="space-y-1.5 block">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Station Display Label (Editable Anytime)
                </span>
                <input
                  type="text"
                  required
                  maxLength={60}
                  placeholder="e.g. Front Desk Counter PC"
                  value={displayNameInput}
                  onChange={(e) => setDisplayNameInput(e.target.value)}
                  className="w-full h-10 px-3 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950] text-slate-900 dark:text-slate-100"
                />
              </label>

              <label className="space-y-1.5 block">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Shop Name
                </span>
                <input
                  type="text"
                  required
                  maxLength={80}
                  placeholder="e.g. PrintDesk Cyber Café"
                  value={shopNameInput}
                  onChange={(e) => setShopNameInput(e.target.value)}
                  className="w-full h-10 px-3 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border border-slate-300 dark:border-[#2B3950] text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            {(localValidationError || errorMessage) && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-[#2A1318] border border-red-200 dark:border-red-700/60 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{localValidationError || errorMessage}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Saved locally on this device · Permanent QR generated automatically</span>
              </div>
              <button
                type="submit"
                disabled={submitting || !backendOnline}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                Register This PC
              </button>
            </div>
          </form>
        </section>

        {/* Right: Existing Stations Migration / Binding (Only if real DB stations already exist) */}
        {existingStations.length > 0 && (
          <section className="lg:col-span-5 bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-xl p-5 shadow-xs space-y-3.5 flex flex-col">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Link2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Bind Existing Station (Preserve Data)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Existing station records were found in your database. Only bind an existing station if this physical PC is that counter station—all QR stickers, queues, and history stay intact.
              </p>
            </div>

            <ul className="divide-y divide-slate-200 dark:divide-[#243044] border border-slate-200 dark:border-[#243044] rounded-lg overflow-hidden flex-1">
              {existingStations.map((s) => {
                const effectiveOnline = s.isOnline && s.uploadsEnabled;
                return (
                  <li
                    key={s.pcId}
                    className="p-3 flex items-center justify-between gap-2.5 bg-slate-50 dark:bg-[#0E131D]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-semibold">
                        <HardDrive className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span className="font-mono text-blue-600 dark:text-blue-400">
                          {s.pcId}
                        </span>
                        <span className="truncate text-slate-700 dark:text-slate-300 font-normal">
                          {s.displayName}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                        <span
                          className={
                            effectiveOnline
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          {effectiveOnline ? 'ONLINE' : 'OFFLINE'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{s.pendingJobs} pending</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={submitting || !backendOnline}
                      onClick={() => void onBindExistingStation(s.pcId)}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-[#2B3950] bg-white dark:bg-[#141B28] text-slate-800 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      Bind to This PC
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
};
