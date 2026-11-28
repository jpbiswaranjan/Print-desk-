import { isValidPcId, sanitizePcId, type DeviceIdentityInfo } from '../shared/types';
import { isElectronDesktopRuntime } from './printEngine';

const BROWSER_INSTALL_ID_KEY = 'printdesk_browser_installation_id';
const BOUND_PC_ID_KEY = 'printdesk_local_bound_pc_id';
const LEGACY_ACTIVE_PC_KEY = 'printdesk_active_pc_id';

function randomToken(len: number): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(len);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < len; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < len; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function getOrCreateBrowserInstallId(): string {
  try {
    const existing = localStorage.getItem(BROWSER_INSTALL_ID_KEY);
    if (existing && existing.trim()) {
      return existing.trim();
    }
    const created = `brw_${randomToken(8).toLowerCase()}`;
    localStorage.setItem(BROWSER_INSTALL_ID_KEY, created);
    return created;
  } catch {
    return `brw_${randomToken(8).toLowerCase()}`;
  }
}

export function getLegacyActivePcIdHint(): string | null {
  try {
    const legacy = localStorage.getItem(LEGACY_ACTIVE_PC_KEY);
    if (legacy && isValidPcId(legacy)) {
      return sanitizePcId(legacy);
    }
  } catch {
    // ignore storage access issues
  }
  return null;
}

export function clearLegacyActivePcIdHint(): void {
  try {
    localStorage.removeItem(LEGACY_ACTIVE_PC_KEY);
  } catch {
    // ignore
  }
}

export async function resolveLocalDeviceIdentity(): Promise<DeviceIdentityInfo> {
  if (isElectronDesktopRuntime() && window.printDeskElectron?.getDeviceIdentity) {
    try {
      const nativeIdentity = await window.printDeskElectron.getDeviceIdentity();
      if (nativeIdentity.boundPcId && isValidPcId(nativeIdentity.boundPcId)) {
        try {
          localStorage.setItem(BOUND_PC_ID_KEY, sanitizePcId(nativeIdentity.boundPcId));
        } catch {
          // ignore mirror failure
        }
      }
      return nativeIdentity;
    } catch {
      // Fall through to hostname-only Electron fallback if IPC fails
    }
  }

  if (isElectronDesktopRuntime() && window.printDeskElectron?.getHostname) {
    try {
      const hostname = (await window.printDeskElectron.getHostname()) || 'COUNTER-PC';
      const hostId = sanitizePcId(hostname);
      const installId = getOrCreateBrowserInstallId();
      let boundPcId: string | null = null;
      try {
        const stored = localStorage.getItem(BOUND_PC_ID_KEY);
        if (stored && isValidPcId(stored)) boundPcId = sanitizePcId(stored);
      } catch {
        // ignore
      }
      return {
        runtime: 'electron_native',
        platform: window.printDeskElectron.platform || 'win32',
        hostname,
        deviceFingerprint: `PC-${installId.slice(-8).toUpperCase()}`,
        installationId: installId,
        identitySource: 'os_hostname_hardware',
        suggestedPcId: hostId.length >= 3 ? hostId : `PC-${randomToken(6)}`,
        boundPcId,
      };
    } catch {
      // Fall through to browser preview mode
    }
  }

  const installationId = getOrCreateBrowserInstallId();
  let boundPcId: string | null = null;
  try {
    const stored = localStorage.getItem(BOUND_PC_ID_KEY);
    if (stored && isValidPcId(stored)) {
      boundPcId = sanitizePcId(stored);
    }
  } catch {
    // ignore
  }

  const suffix = installationId.replace(/^brw_/i, '').slice(0, 6).toUpperCase();
  return {
    runtime: 'browser_preview',
    platform: typeof navigator !== 'undefined' ? navigator.platform || 'web' : 'web',
    hostname: null,
    deviceFingerprint: `WEB-${suffix}`,
    installationId,
    identitySource: 'browser_local_profile',
    suggestedPcId: `PC-${suffix}`,
    boundPcId,
  };
}

export async function persistLocalBoundPcId(pcId: string | null): Promise<DeviceIdentityInfo> {
  const cleaned = pcId && isValidPcId(pcId) ? sanitizePcId(pcId) : null;

  try {
    if (cleaned) {
      localStorage.setItem(BOUND_PC_ID_KEY, cleaned);
    } else {
      localStorage.removeItem(BOUND_PC_ID_KEY);
    }
    clearLegacyActivePcIdHint();
  } catch {
    // ignore storage access issues
  }

  if (isElectronDesktopRuntime() && window.printDeskElectron?.setBoundPcId) {
    try {
      return await window.printDeskElectron.setBoundPcId(cleaned);
    } catch {
      // Fall back to resolving updated identity
    }
  }

  const current = await resolveLocalDeviceIdentity();
  return {
    ...current,
    boundPcId: cleaned,
  };
}
