const { app, BrowserWindow, ipcMain, nativeImage, protocol } = require('electron');
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { URL } = require('node:url');

const DEFAULT_CLOUD_BACKEND_URL =
  'https://ais-pre-fpzx2ptnngnrvzeq5jeqf3-500724036445.asia-southeast1.run.app';
const APP_PROTOCOL_SCHEME = 'app';
const APP_PROTOCOL_ORIGIN = `${APP_PROTOCOL_SCHEME}://printdesk`;
const HAS_DEV_FLAG = (process.argv || []).includes('--dev');
const DEV_SERVER_URL = process.env.PRINTDESK_URL || (HAS_DEV_FLAG ? 'http://localhost:3000' : '');

// Register custom privileged scheme before app is ready so packaged dist/ loads
// cleanly with root-relative assets, stable localStorage origin, and zero localhost ports.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_PROTOCOL_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

let mainWindow = null;
let resolvedBackendUrl = DEFAULT_CLOUD_BACKEND_URL;
let allowedAppOrigin = APP_PROTOCOL_ORIGIN;

const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

function sanitizePcIdLocal(input) {
  return String(input || '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
}

function validateHttpOriginUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function getDeviceConfigPath() {
  return path.join(app.getPath('userData'), 'printdesk-device.json');
}

function getLocalTempStorageDir() {
  const tempDir = path.join(app.getPath('temp'), 'PrintDesk');
  try {
    fs.mkdirSync(tempDir, { recursive: true });
  } catch {
    // Non-fatal: Electron does not require local temp dir for cloud jobs
  }
  return tempDir;
}

const OFFICIAL_LOGO_REL_SEGMENTS = [
  'assets',
  'aistudio',
  'WhatsApp_Image_2026-11-28_at_3.20.57_PM_d30de5a4.jpeg',
];

function resolveAppWindowIcon() {
  const candidates = [
    path.join(__dirname, 'win', 'icon.ico'),
    path.join(__dirname, 'win', 'icon.png'),
    path.join(__dirname, '..', 'dist', ...OFFICIAL_LOGO_REL_SEGMENTS),
    path.join(__dirname, '..', 'public', ...OFFICIAL_LOGO_REL_SEGMENTS),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const img = nativeImage.createFromPath(candidate);
        if (img && !img.isEmpty()) {
          return img;
        }
      }
    } catch {
      // Try next candidate path
    }
  }
  return undefined;
}

function readWindowsMachineGuid() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve(null);
      return;
    }
    execFile(
      'reg.exe',
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
      { timeout: 3000 },
      (err, stdout) => {
        if (err || !stdout) {
          resolve(null);
          return;
        }
        const match = String(stdout).match(/MachineGuid\s+REG_SZ\s+([a-zA-Z0-9-]+)/i);
        resolve(match && match[1] ? match[1].trim() : null);
      }
    );
  });
}

function buildFallbackHardwareSeed() {
  const ifaces = os.networkInterfaces();
  const macs = [];
  for (const entries of Object.values(ifaces)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (entry && !entry.internal && entry.mac && entry.mac !== '00:00:00:00:00:00') {
        macs.push(entry.mac.toLowerCase());
      }
    }
  }
  macs.sort();
  return `${os.hostname()}|${process.platform}|${os.arch()}|${macs[0] || 'no-mac'}`;
}

function readLocalDeviceConfig() {
  const cfgPath = getDeviceConfigPath();
  try {
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch {
    // Corrupted or unreadable config; will regenerate non-destructively
  }
  return {};
}

function writeLocalDeviceConfig(nextConfig) {
  const cfgPath = getDeviceConfigPath();
  const dir = path.dirname(cfgPath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = `${cfgPath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(nextConfig, null, 2), 'utf8');
  fs.renameSync(tempPath, cfgPath);
}

function resolveConfiguredBackendUrl() {
  const envOverride = validateHttpOriginUrl(process.env.PRINTDESK_BACKEND_URL);
  if (envOverride) return envOverride;

  const devOrigin = validateHttpOriginUrl(DEV_SERVER_URL);
  if (devOrigin && !app.isPackaged) return devOrigin;

  const existing = readLocalDeviceConfig();
  const saved = validateHttpOriginUrl(existing.backendUrl);
  if (saved) return saved;

  return DEFAULT_CLOUD_BACKEND_URL;
}

function isAuthorizedIpcEvent(event) {
  try {
    const senderUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
    if (!senderUrl) return false;
    const parsed = new URL(senderUrl);
    return parsed.origin === allowedAppOrigin;
  } catch {
    return false;
  }
}

async function resolveNativeDeviceIdentity() {
  const existing = readLocalDeviceConfig();
  const hostname = os.hostname() || 'COUNTER-PC';
  const machineGuid = await readWindowsMachineGuid();

  const fingerprintSeed = machineGuid
    ? `win-guid:${machineGuid}`
    : `os-host:${buildFallbackHardwareSeed()}`;
  const fingerprintHash = crypto
    .createHash('sha256')
    .update(fingerprintSeed)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();

  const deviceFingerprint = `${process.platform === 'win32' ? 'WIN' : 'PC'}-${fingerprintHash}`;
  const installationId =
    typeof existing.installationId === 'string' && existing.installationId.trim()
      ? existing.installationId.trim()
      : `inst_${crypto.randomBytes(6).toString('hex')}`;

  const boundPcId =
    typeof existing.boundPcId === 'string' && sanitizePcIdLocal(existing.boundPcId).length >= 2
      ? sanitizePcIdLocal(existing.boundPcId)
      : null;

  const hostDerived = sanitizePcIdLocal(hostname);
  const suggestedPcId =
    hostDerived.length >= 3 ? hostDerived : `PC-${fingerprintHash.slice(0, 6)}`;

  const updated = {
    installationId,
    deviceFingerprint,
    hostname,
    platform: process.platform,
    identitySource: machineGuid ? 'windows_machine_guid' : 'os_hostname_hardware',
    boundPcId,
    backendUrl: validateHttpOriginUrl(existing.backendUrl) || undefined,
    updatedAt: new Date().toISOString(),
  };

  try {
    writeLocalDeviceConfig(updated);
  } catch {
    // Continue even if userData is temporarily read-only
  }

  return {
    runtime: 'electron_native',
    platform: process.platform,
    hostname,
    deviceFingerprint,
    installationId,
    identitySource: updated.identitySource,
    suggestedPcId,
    boundPcId,
    configPath: getDeviceConfigPath(),
  };
}

function registerDistProtocol() {
  protocol.handle(APP_PROTOCOL_SCHEME, (request) => {
    try {
      const parsed = new URL(request.url);
      if (parsed.hostname !== 'printdesk') {
        return new Response('Not Found', { status: 404 });
      }

      const rawPath = decodeURIComponent(parsed.pathname || '/');
      const relativePath = rawPath === '/' ? 'index.html' : rawPath.replace(/^\/+/, '');
      let resolvedPath = path.resolve(DIST_DIR, relativePath);

      // Strict path confinement inside DIST_DIR
      if (resolvedPath !== DIST_DIR && !resolvedPath.startsWith(DIST_DIR + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }

      if (!fs.existsSync(resolvedPath) || fs.statSync(resolvedPath).isDirectory()) {
        // SPA fallback to index.html only for non-asset routes
        if (path.extname(relativePath)) {
          return new Response('Not Found', { status: 404 });
        }
        resolvedPath = path.join(DIST_DIR, 'index.html');
      }

      const ext = path.extname(resolvedPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const data = fs.readFileSync(resolvedPath);
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch {
      return new Response('Internal Error', { status: 500 });
    }
  });
}

function createMainWindow() {
  resolvedBackendUrl = resolveConfiguredBackendUrl();

  const useDevServer = Boolean(!app.isPackaged && validateHttpOriginUrl(DEV_SERVER_URL));
  const entryUrl = useDevServer ? validateHttpOriginUrl(DEV_SERVER_URL) : `${APP_PROTOCOL_ORIGIN}/`;
  allowedAppOrigin = new URL(entryUrl).origin;

  const windowIcon = resolveAppWindowIcon();
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#0D1117',
    title: 'PrintDesk — Cyber Café Print Management',
    icon: windowIcon,
    autoHideMenuBar: true,
    resizable: true,
    minimizable: true,
    maximizable: true,
    closable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      additionalArguments: [`--printdesk-backend-url=${resolvedBackendUrl}`],
    },
  });

  // Prevent unauthorized popups or external top-level navigation
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const targetOrigin = new URL(targetUrl).origin;
      if (targetOrigin !== allowedAppOrigin) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  mainWindow.loadURL(entryUrl);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function normalizePowerShellPrinterStatus(item) {
  if (!item) return 'unknown';
  if (item.WorkOffline === true || String(item.WorkOffline).toLowerCase() === 'true') {
    return 'offline';
  }
  const statusNum = Number(item.PrinterStatus);
  const statusStr = String(item.PrinterStatus || '').toLowerCase();
  const stateNum = Number(item.PrinterState || 0);

  // Windows PrintSpooler flags: 7 / 128 = Offline, 2 / 4 / 5 / 16 / 64 = Error / PaperOut / Jam, 4 / 1024 = Printing/Busy
  if (statusNum === 7 || statusStr.includes('offline') || (stateNum & 128) !== 0) {
    return 'offline';
  }
  if (
    statusNum === 2 ||
    statusNum === 5 ||
    statusStr.includes('error') ||
    statusStr.includes('jam') ||
    statusStr.includes('paperout') ||
    statusStr.includes('dooropen') ||
    (stateNum & 2) !== 0
  ) {
    return 'error';
  }
  if (statusNum === 4 || statusStr.includes('printing') || statusStr.includes('busy')) {
    return 'busy';
  }
  return 'online';
}

function queryWindowsPrinterStatuses() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve(new Map());
      return;
    }
    const psScript = [
      '$map = @{}',
      'try {',
      '  Get-Printer -ErrorAction Stop | ForEach-Object {',
      '    $map[$_.Name] = @{ Name = $_.Name; PrinterStatus = $_.PrinterStatus; DriverName = $_.DriverName; PortName = $_.PortName; WorkOffline = $false }',
      '  }',
      '} catch {}',
      'try {',
      '  Get-CimInstance Win32_Printer -ErrorAction Stop | ForEach-Object {',
      '    if ($map.ContainsKey($_.Name)) {',
      '      $map[$_.Name].WorkOffline = [bool]$_.WorkOffline',
      '      $map[$_.Name].PrinterState = $_.PrinterState',
      '    } else {',
      '      $map[$_.Name] = @{ Name = $_.Name; PrinterStatus = $_.PrinterStatus; PrinterState = $_.PrinterState; DriverName = $_.DriverName; PortName = $_.PortName; WorkOffline = [bool]$_.WorkOffline }',
      '    }',
      '  }',
      '} catch {}',
      '$map.Values | ConvertTo-Json -Compress',
    ].join('; ');

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 5000 },
      (err, stdout) => {
        const map = new Map();
        if (err || !stdout) {
          resolve(map);
          return;
        }
        try {
          const trimmed = stdout.trim();
          if (!trimmed) {
            resolve(map);
            return;
          }
          const parsed = JSON.parse(trimmed);
          const list = Array.isArray(parsed) ? parsed : [parsed];
          for (const item of list) {
            if (!item || !item.Name) continue;
            map.set(String(item.Name), {
              status: normalizePowerShellPrinterStatus(item),
              driverName: item.DriverName ? String(item.DriverName) : '',
              portName: item.PortName ? String(item.PortName) : '',
            });
          }
        } catch {
          // Fallback to Electron getPrintersAsync status if JSON parse fails
        }
        resolve(map);
      }
    );
  });
}

async function listNativePrinters() {
  if (!mainWindow || mainWindow.isDestroyed()) return [];
  const electronPrinters = await mainWindow.webContents.getPrintersAsync();
  const winDetails = await queryWindowsPrinterStatuses();

  return electronPrinters.map((p) => {
    const ps = winDetails.get(p.name);
    let status = ps?.status || 'unknown';
    if (!ps) {
      if (p.status === 0) status = 'online';
      else if (p.status === 1 || p.status === 4) status = 'busy';
      else if (p.status === 2 || p.status === 7) status = 'offline';
      else status = 'online';
    }
    const detailParts = [p.description, ps?.driverName, ps?.portName].filter(Boolean);
    return {
      name: p.name,
      displayName: p.displayName || p.name,
      status,
      isDefault: Boolean(p.isDefault),
      description: detailParts.join(' • '),
    };
  });
}

ipcMain.handle('printdesk:get-app-config', async (event) => {
  if (!isAuthorizedIpcEvent(event)) throw new Error('Unauthorized IPC caller.');
  return {
    backendUrl: resolvedBackendUrl,
    tempStorageDir: getLocalTempStorageDir(),
    isPackaged: app.isPackaged,
    appVersion: app.getVersion(),
  };
});

ipcMain.handle('printdesk:get-hostname', async (event) => {
  if (!isAuthorizedIpcEvent(event)) throw new Error('Unauthorized IPC caller.');
  return os.hostname();
});

ipcMain.handle('printdesk:get-device-identity', async (event) => {
  if (!isAuthorizedIpcEvent(event)) throw new Error('Unauthorized IPC caller.');
  return resolveNativeDeviceIdentity();
});

ipcMain.handle('printdesk:set-bound-pc-id', async (event, pcId) => {
  if (!isAuthorizedIpcEvent(event)) throw new Error('Unauthorized IPC caller.');
  if (pcId !== null && pcId !== undefined && typeof pcId !== 'string') {
    throw new Error('Invalid PC station ID payload.');
  }
  const existing = readLocalDeviceConfig();
  const current = await resolveNativeDeviceIdentity();
  const cleaned = pcId ? sanitizePcIdLocal(pcId) : null;
  const next = {
    installationId: current.installationId,
    deviceFingerprint: current.deviceFingerprint,
    hostname: current.hostname,
    platform: current.platform,
    identitySource: current.identitySource,
    boundPcId: cleaned && cleaned.length >= 2 ? cleaned : null,
    backendUrl: validateHttpOriginUrl(existing.backendUrl) || undefined,
    updatedAt: new Date().toISOString(),
  };
  writeLocalDeviceConfig(next);
  return {
    ...current,
    boundPcId: next.boundPcId,
  };
});

ipcMain.handle('printdesk:get-printers', async (event) => {
  if (!isAuthorizedIpcEvent(event)) throw new Error('Unauthorized IPC caller.');
  return listNativePrinters();
});

ipcMain.handle('printdesk:print-document', async (event, request) => {
  if (!isAuthorizedIpcEvent(event)) {
    return { ok: false, error: 'Unauthorized print request.' };
  }
  if (!request || typeof request !== 'object' || typeof request.htmlDocument !== 'string') {
    return { ok: false, error: 'Invalid print payload.' };
  }
  if (request.htmlDocument.length === 0 || request.htmlDocument.length > 50 * 1024 * 1024) {
    return { ok: false, error: 'Print payload size is invalid.' };
  }
  if (/<script\b/i.test(request.htmlDocument)) {
    return { ok: false, error: 'Blocked unsafe script content in print payload.' };
  }

  const printerName =
    typeof request.printerName === 'string' ? request.printerName.trim().slice(0, 256) : '';

  // Verify the target Windows printer exists and is not offline/errored before spooling
  if (printerName) {
    const currentPrinters = await listNativePrinters();
    const matched = currentPrinters.find((p) => p.name === printerName);
    if (!matched) {
      return {
        ok: false,
        error: `Windows printer "${printerName}" was not found. Check the USB/network connection and refresh printers.`,
      };
    }
    if (matched.status === 'offline' || matched.status === 'error') {
      return {
        ok: false,
        error: `Printer "${matched.displayName}" is currently ${matched.status}. Check power, cable, and paper, then retry.`,
      };
    }
  }

  const copies = Math.max(1, Math.min(99, Math.round(Number(request.copies) || 1)));
  const widthMicrons =
    typeof request.widthMicrons === 'number' && Number.isFinite(request.widthMicrons)
      ? Math.max(30_000, Math.min(600_000, Math.round(request.widthMicrons)))
      : null;
  const heightMicrons =
    typeof request.heightMicrons === 'number' && Number.isFinite(request.heightMicrons)
      ? Math.max(30_000, Math.min(600_000, Math.round(request.heightMicrons)))
      : null;

  const printWin = new BrowserWindow({
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      javascript: false,
      webSecurity: true,
    },
  });

  try {
    const encoded = `data:text/html;charset=utf-8,${encodeURIComponent(request.htmlDocument)}`;
    await printWin.loadURL(encoded);

    const result = await new Promise((resolve) => {
      printWin.webContents.print(
        {
          silent: Boolean(request.silent),
          printBackground: true,
          deviceName: printerName || undefined,
          copies,
          color: Boolean(request.color),
          landscape: Boolean(request.landscape),
          margins: { marginType: 'none' },
          pageSize:
            widthMicrons && heightMicrons
              ? { width: widthMicrons, height: heightMicrons }
              : 'A4',
        },
        (success, failureReason) => {
          if (success) {
            resolve({ ok: true });
          } else {
            resolve({
              ok: false,
              error: failureReason || 'Windows print spooler failed to complete the job.',
            });
          }
        }
      );
    });

    return result;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unexpected printing error.',
    };
  } finally {
    if (!printWin.isDestroyed()) {
      printWin.close();
    }
  }
});

// Single-instance lock prevents duplicate Electron processes and saves RAM on 8 GB laptops
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.printdesk.operator');
  }

  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerDistProtocol();
    createMainWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
