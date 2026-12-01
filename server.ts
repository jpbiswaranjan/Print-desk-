import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { WebSocket, WebSocketServer } from 'ws';
import { sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import type { PrintSettingsData } from './src/db/schema.ts';
import {
  clearAllStationDocuments,
  clearCompletedStationJobs,
  countPendingJobsForStation,
  createPrintJobRecord,
  deleteJobAndFiles,
  deleteStationById,
  findJobByClientRequestId,
  getAdminSystemCounts,
  getJobWithFiles,
  getPrivateFileRecord,
  getStationById,
  listAllRecentJobs,
  listStationJobs,
  listStationsSummary,
  recordStationHeartbeat,
  registerStation,
  rotatePermanentUploadCode,
  runExpiredFileCleanup,
  updatePrintJobState,
  updateStationSettings,
  validatePublicStationAccess,
  wipeFilesForJobs,
} from './src/server/repository.ts';
import {
  extractAuthToken,
  requireAdmin,
  verifyAdminIdentity,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  ALLOWED_MIME_TYPES,
  ensureStorageRoot,
  readPrivateTempFile,
  sanitizeFilename,
  savePrivateTempFile,
} from './src/server/storage.ts';
import {
  DEFAULT_PRINT_SETTINGS,
  isValidPcId,
  sanitizePcId,
  type JobType,
  type PrintSettings,
} from './src/shared/types.ts';

import {
  logBackendConfigReport,
  validateBackendConfig,
} from './src/server/configValidation.ts';

const backendConfigReport = validateBackendConfig();

const rawPort = Number(process.env.PORT);
const PORT =
  Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535 ? rawPort : 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const MAX_PENDING_JOBS_PER_PC = 40;

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

function normalizeAllowedOrigin(raw: string): string | null {
  const trimmed = raw
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .trim()
    .replace(/\/+$/, '');
  if (!trimmed || trimmed === '*') return null;
  if (trimmed === 'app://printdesk') return trimmed;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.host ? parsed.origin : null;
  } catch {
    return null;
  }
}

const EXPLICIT_ALLOWED_ORIGINS = new Set<string>(['app://printdesk']);
if (!IS_PRODUCTION) {
  EXPLICIT_ALLOWED_ORIGINS.add('http://localhost:3000');
  EXPLICIT_ALLOWED_ORIGINS.add('http://localhost:5173');
}

const configuredOriginsRaw = [
  process.env.CORS_ALLOWED_ORIGINS || '',
  process.env.VERCEL_FRONTEND_URL || '',
  process.env.CLOUDFLARE_FRONTEND_URL || '',
]
  .join(',')
  .split(',')
  .map((item) => normalizeAllowedOrigin(item))
  .filter((origin): origin is string => Boolean(origin));

for (const origin of configuredOriginsRaw) {
  EXPLICIT_ALLOWED_ORIGINS.add(origin);
}

const HAS_STRICT_CORS_ALLOWLIST = configuredOriginsRaw.length > 0;
const VERCEL_ORIGIN_PATTERN = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.vercel\.app$/i;
const CLOUDFLARE_PAGES_ORIGIN_PATTERN = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.pages\.dev$/i;
const CLOUDFLARE_WORKERS_ORIGIN_PATTERN = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.workers\.dev$/i;

function isAllowedCrossOrigin(origin: string): boolean {
  const normalized = normalizeAllowedOrigin(origin);
  if (!normalized) return false;
  if (EXPLICIT_ALLOWED_ORIGINS.has(normalized)) return true;
  if (
    !HAS_STRICT_CORS_ALLOWLIST &&
    (VERCEL_ORIGIN_PATTERN.test(normalized) ||
      CLOUDFLARE_PAGES_ORIGIN_PATTERN.test(normalized) ||
      CLOUDFLARE_WORKERS_ORIGIN_PATTERN.test(normalized))
  ) {
    return true;
  }
  return false;
}

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  const origin = req.headers.origin;
  if (origin) {
    if (isAllowedCrossOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, x-upload-code, Authorization, X-Firebase-Auth, Cache-Control, Pragma'
      );
      res.setHeader('Access-Control-Max-Age', '86400');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    } else if (req.method === 'OPTIONS') {
      res.setHeader('Vary', 'Origin');
      return res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
    }
  }
  return next();
});

// Sliding-window rate limiter to prevent abuse of permanent upload links
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${req.path}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({
        error: 'Too many requests. Please wait a minute before trying again.',
      });
    }
    bucket.count += 1;
    return next();
  };
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (v.resetAt <= now) rateBuckets.delete(k);
  }
}, 5 * 60 * 1000).unref();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 20,
    fileSize: 100 * 1024 * 1024,
  },
});

// Active operator PC WebSocket connections keyed by registered station pcId
const stationSockets = new Map<string, Set<WebSocket>>();

function isStationSocketOnline(pcId: string): boolean {
  const safeId = sanitizePcId(pcId);
  const set = stationSockets.get(safeId);
  if (!set || set.size === 0) return false;
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) return true;
  }
  return false;
}

function broadcastToStation(pcId: string, event: string, payload: unknown) {
  const safeId = sanitizePcId(pcId);
  const clients = stationSockets.get(safeId);
  if (!clients || clients.size === 0) return;
  const serialized = JSON.stringify({ event, payload, timestamp: new Date().toISOString() });
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function normalizePrintSettings(raw: Partial<PrintSettings> | undefined): PrintSettingsData {
  const s = { ...DEFAULT_PRINT_SETTINGS, ...(raw || {}) };
  const validPaper = ['A4', 'A5', 'PHOTO_4X6', 'PHOTO_5X7', 'CUSTOM'];
  const validPlacement = ['upper_half', 'center', 'lower_half', 'custom'];
  const validEnhance = ['original', 'crisp_bw', 'magic_color'];
  const validIdMode = ['front_and_back', 'front_only', 'back_only'];

  return {
    paperSize: validPaper.includes(s.paperSize) ? s.paperSize : 'A4',
    customWidthMm: s.customWidthMm
      ? Math.max(50, Math.min(450, Number(s.customWidthMm)))
      : undefined,
    customHeightMm: s.customHeightMm
      ? Math.max(50, Math.min(600, Number(s.customHeightMm)))
      : undefined,
    orientation: s.orientation === 'landscape' ? 'landscape' : 'portrait',
    colorMode: s.colorMode === 'color' ? 'color' : 'bw',
    copies: Math.max(1, Math.min(99, Math.round(Number(s.copies) || 1))),
    scaling: s.scaling === 'actual' ? 'actual' : 'fit',
    pageRange:
      typeof s.pageRange === 'string' && s.pageRange.trim()
        ? s.pageRange.trim().slice(0, 40)
        : 'all',
    placement: validPlacement.includes(s.placement) ? s.placement : 'upper_half',
    customOffsetYMm:
      s.customOffsetYMm !== undefined
        ? Math.max(0, Math.min(250, Number(s.customOffsetYMm)))
        : 20,
    enhancement: validEnhance.includes(s.enhancement) ? s.enhancement : 'original',
    idCardMode:
      s.idCardMode && validIdMode.includes(s.idCardMode) ? s.idCardMode : 'front_and_back',
    idCardPreset: 'cr80',
    marginMm:
      s.marginMm !== undefined ? Math.max(0, Math.min(30, Number(s.marginMm))) : 10,
  };
}

// ============================================================================
// Health Check (Real on-demand DB verification — never runs at startup)
// ============================================================================
app.get('/api/health', async (_req, res) => {
  const start = Date.now();
  const authService = backendConfigReport.publicStatus.firebaseConfigured
    ? 'ready'
    : 'unconfigured';
  try {
    await db.execute(sql`SELECT 1`);
    res.json({
      ok: true,
      database: 'connected',
      uploadService: 'ready',
      authService,
      latencyMs: Date.now() - start,
      configStatus: backendConfigReport.publicStatus,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Health check failed:', error);
    res.status(503).json({
      ok: false,
      database: 'offline',
      uploadService: 'unavailable',
      authService,
      latencyMs: Date.now() - start,
      configStatus: backendConfigReport.publicStatus,
      error: backendConfigReport.publicStatus.databaseConfigured
        ? 'Cloud database is currently unreachable.'
        : 'Cloud database configuration is incomplete on the server.',
      timestamp: new Date().toISOString(),
    });
  }
});

// ============================================================================
// Protected Admin Console Routes (Verified Server-Side via Firebase Auth)
// ============================================================================
app.get('/api/admin/me', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const token = extractAuthToken(req);
  if (!token) {
    return res.status(401).json({
      authenticated: false,
      isAdmin: false,
      code: 'UNAUTHENTICATED',
      error: 'Administrator sign-in required.',
    });
  }

  const verification = await verifyAdminIdentity(token);
  if (!verification.ok) {
    return res.status(verification.httpStatus).json({
      authenticated: false,
      isAdmin: false,
      code: verification.code,
      retryableWithRefresh: verification.retryableWithRefresh,
      error: verification.error,
    });
  }

  if (!verification.isAdmin) {
    return res.status(verification.httpStatus).json({
      authenticated: true,
      isAdmin: false,
      code: verification.code,
      uid: verification.decoded.uid,
      email: verification.decoded.email || null,
      name: verification.decoded.name || null,
      error: verification.error,
    });
  }

  return res.json({
    authenticated: true,
    isAdmin: true,
    code: 'AUTHORIZED',
    uid: verification.decoded.uid,
    email: verification.decoded.email || null,
    name: verification.decoded.name || null,
  });
});

app.get('/api/admin/overview', requireAdmin, async (req: AuthRequest, res) => {
  const start = Date.now();
  try {
    await db.execute(sql`SELECT 1`);
    const dbLatencyMs = Date.now() - start;
    const [stations, counts, recentJobs] = await Promise.all([
      listStationsSummary(isStationSocketOnline),
      getAdminSystemCounts(),
      listAllRecentJobs(40),
    ]);

    let activeWebSocketConnections = 0;
    for (const set of stationSockets.values()) {
      for (const ws of set) {
        if (ws.readyState === WebSocket.OPEN) activeWebSocketConnections += 1;
      }
    }

    return res.json({
      admin: {
        email: req.user?.email || null,
        name: req.user?.name || null,
      },
      health: {
        ok: true,
        database: 'connected',
        latencyMs: dbLatencyMs,
        activeWebSocketConnections,
        strictCorsConfigured: HAS_STRICT_CORS_ALLOWLIST,
        timestamp: new Date().toISOString(),
      },
      configDiagnostics: backendConfigReport.adminDiagnostics,
      counts: {
        ...counts,
        totalStations: stations.length,
        onlineStations: stations.filter((s) => s.isOnline).length,
      },
      stations,
      recentJobs,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unable to load admin overview.';
    return res.status(503).json({ code: 'BACKEND_UNAVAILABLE', error: message });
  }
});

app.post('/api/admin/stations/:pcId/toggle-uploads', requireAdmin, async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const enabled = Boolean(req.body?.uploadsEnabled);
    const updated = await updateStationSettings(pcId, isStationSocketOnline(pcId), {
      uploadsEnabled: enabled,
    });
    if (!updated) {
      return res.status(404).json({ error: 'PC station not found.' });
    }
    broadcastToStation(pcId, 'station:updated', updated);
    return res.json({ station: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to update station upload status.';
    return res.status(500).json({ error: message });
  }
});

app.post('/api/admin/stations/:pcId/rotate-qr', requireAdmin, async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const updated = await rotatePermanentUploadCode(pcId, isStationSocketOnline(pcId));
    if (!updated) {
      return res.status(404).json({ error: 'PC station not found.' });
    }
    broadcastToStation(pcId, 'station:updated', updated);
    return res.json({ station: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to rotate permanent QR code.';
    return res.status(500).json({ error: message });
  }
});

app.post('/api/admin/stations/:pcId/clear-documents', requireAdmin, async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const result = await clearAllStationDocuments(pcId);
    if (result.failedFiles > 0) {
      return res.status(500).json({
        error: `Failed to delete ${result.failedFiles} file(s): ${result.errors.join('; ')}`,
        result,
      });
    }
    const jobs = await listStationJobs(pcId);
    broadcastToStation(pcId, 'queue:synced', jobs);
    return res.json({ ok: true, result });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to wipe station documents.';
    return res.status(500).json({ error: message });
  }
});

app.delete('/api/admin/stations/:pcId', requireAdmin, async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const result = await deleteStationById(pcId);
    if (!result.deleted) {
      return res.status(result.error === 'Station not found.' ? 404 : 400).json({
        error: result.error || 'Failed to delete station.',
      });
    }
    const sockets = stationSockets.get(pcId);
    if (sockets) {
      for (const ws of sockets) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
      stationSockets.delete(pcId);
    }
    return res.json({ ok: true, pcId, deletedFiles: result.deletedFiles });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to delete counter station.';
    return res.status(500).json({ error: message });
  }
});

app.post('/api/admin/cleanup-expired', requireAdmin, async (_req, res) => {
  try {
    const result = await runExpiredFileCleanup();
    return res.json({ ok: true, ...result });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Expired file cleanup failed.';
    return res.status(500).json({ error: message });
  }
});

// ============================================================================
// Verified Windows Desktop Installer Downloads (Strictly Allowlisted)
// ============================================================================
const ALLOWED_DESKTOP_ARTIFACTS = new Set([
  'PrintDesk-Setup.exe',
  'PrintDesk-Portable.exe',
]);

function resolveDesktopArtifactPath(filename: string): { filePath: string; size: number } | null {
  if (!ALLOWED_DESKTOP_ARTIFACTS.has(filename)) return null;
  const candidateDirs = [
    path.resolve('/tmp/printdesk-release'),
    path.resolve(process.cwd(), 'release'),
  ];
  for (const dir of candidateDirs) {
    const resolvedPath = path.resolve(dir, filename);
    if (!resolvedPath.startsWith(dir + path.sep)) continue;
    try {
      const stat = fs.statSync(resolvedPath);
      if (stat.isFile()) {
        return { filePath: resolvedPath, size: stat.size };
      }
    } catch {
      // Try next candidate directory
    }
  }
  return null;
}

app.get('/downloads', (_req, res) => {
  const setup = resolveDesktopArtifactPath('PrintDesk-Setup.exe');
  const portable = resolveDesktopArtifactPath('PrintDesk-Portable.exe');
  const formatMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>PrintDesk Windows Downloads</title>
  <style>
    body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0b1120;color:#e2e8f0;margin:0;padding:32px 16px;}
    .wrap{max-width:680px;margin:0 auto;}
    h1{margin:0 0 8px;font-size:24px;}
    p.sub{margin:0 0 24px;color:#94a3b8;font-size:14px;line-height:1.5;}
    .card{background:#111827;border:1px solid #1e293b;border-radius:14px;padding:20px;margin-bottom:16px;}
    .row{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;}
    .name{font-weight:700;font-size:16px;color:#f8fafc;}
    .meta{color:#94a3b8;font-size:13px;margin-top:4px;}
    .actions{display:flex;gap:10px;margin-top:14px;flex-wrap:wrap;}
    button,a.btn{appearance:none;border:0;border-radius:10px;padding:10px 16px;font-size:14px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;}
    button.primary{background:#2563eb;color:#fff;}
    button.primary:disabled{opacity:.6;cursor:wait;}
    a.secondary{background:#1e293b;color:#e2e8f0;}
    .status{margin-top:10px;font-size:13px;color:#38bdf8;min-height:18px;}
    .back{display:inline-block;margin-top:8px;color:#94a3b8;font-size:13px;text-decoration:none;}
  </style>
</head>
<body>
  <div class="wrap">
    <h1>PrintDesk Windows 10/11 (64-bit) Downloads</h1>
    <p class="sub">Download verified Windows binaries directly from this authenticated session without leaving the app preview.</p>

    <div class="card">
      <div class="row">
        <div>
          <div class="name">PrintDesk-Setup.exe</div>
          <div class="meta">${setup ? `Windows NSIS Installer &bull; ${formatMb(setup.size)} (${setup.size.toLocaleString()} bytes)` : 'Not currently generated in this runtime'}</div>
        </div>
      </div>
      <div class="actions">
        <button class="primary" ${setup ? '' : 'disabled'} onclick="chunkDownload('PrintDesk-Setup.exe', ${setup ? setup.size : 0}, 'status-setup', this)">Download Installer (.exe)</button>
        ${setup ? '<a class="btn secondary" href="/downloads/PrintDesk-Setup.exe" download="PrintDesk-Setup.exe">Direct Stream Link</a>' : ''}
      </div>
      <div class="status" id="status-setup"></div>
    </div>

    <div class="card">
      <div class="row">
        <div>
          <div class="name">PrintDesk-Portable.exe</div>
          <div class="meta">${portable ? `Standalone Portable Executable &bull; ${formatMb(portable.size)} (${portable.size.toLocaleString()} bytes)` : 'Not currently generated in this runtime'}</div>
        </div>
      </div>
      <div class="actions">
        <button class="primary" ${portable ? '' : 'disabled'} onclick="chunkDownload('PrintDesk-Portable.exe', ${portable ? portable.size : 0}, 'status-portable', this)">Download Portable (.exe)</button>
        ${portable ? '<a class="btn secondary" href="/downloads/PrintDesk-Portable.exe" download="PrintDesk-Portable.exe">Direct Stream Link</a>' : ''}
      </div>
      <div class="status" id="status-portable"></div>
    </div>

    <a class="back" href="/">&larr; Return to PrintDesk</a>
  </div>

  <script>
    async function chunkDownload(filename, totalSize, statusId, btn) {
      const statusEl = document.getElementById(statusId);
      btn.disabled = true;
      const chunkSize = 8 * 1024 * 1024;
      const parts = [];
      let downloaded = 0;
      try {
        while (downloaded < totalSize) {
          const end = Math.min(downloaded + chunkSize - 1, totalSize - 1);
          statusEl.textContent = 'Downloading ' + (downloaded / 1048576).toFixed(1) + ' / ' + (totalSize / 1048576).toFixed(1) + ' MB...';
          const resp = await fetch('/downloads/' + encodeURIComponent(filename), {
            headers: { Range: 'bytes=' + downloaded + '-' + end },
            credentials: 'same-origin'
          });
          if (resp.status !== 206 && resp.status !== 200) {
            throw new Error('Server returned HTTP ' + resp.status);
          }
          const buf = await resp.arrayBuffer();
          parts.push(buf);
          downloaded += buf.byteLength;
          if (resp.status === 200) break;
        }
        statusEl.textContent = 'Preparing ' + filename + ' (' + (downloaded / 1048576).toFixed(1) + ' MB)...';
        const blob = new Blob(parts, { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        statusEl.textContent = 'Download started (' + downloaded.toLocaleString() + ' bytes verified).';
      } catch (err) {
        statusEl.textContent = 'Download failed: ' + (err && err.message ? err.message : String(err));
      } finally {
        btn.disabled = false;
      }
    }
  </script>
</body>
</html>`);
});

function handleDesktopArtifactDownload(req: Request, res: Response) {
  const filename = path.basename(String(req.params.filename || ''));
  const artifact = resolveDesktopArtifactPath(filename);
  if (!artifact) {
    return res.status(404).json({
      error: ALLOWED_DESKTOP_ARTIFACTS.has(filename)
        ? `${filename} has not been generated in this runtime yet.`
        : 'Requested installer artifact not found.',
    });
  }

  const { filePath, size } = artifact;
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Accel-Buffering', 'no');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'HEAD') {
    res.setHeader('Content-Length', String(size));
    return res.status(200).end();
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.setHeader('Content-Range', `bytes */${size}`);
      return res.status(416).end();
    }
    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(Number.parseInt(match[2], 10), size - 1) : size - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start > end || start >= size) {
      res.setHeader('Content-Range', `bytes */${size}`);
      return res.status(416).end();
    }

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
    res.setHeader('Content-Length', String(end - start + 1));

    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    return stream.pipe(res);
  }

  res.status(200);
  res.setHeader('Content-Length', String(size));
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
  return stream.pipe(res);
}

app.head('/downloads/:filename', handleDesktopArtifactDownload);
app.get('/downloads/:filename', handleDesktopArtifactDownload);

// ============================================================================
// Operator PC Station Routes (No Operator Login Required — Scoped by PC ID)
// ============================================================================
app.get('/api/stations', async (_req, res) => {
  try {
    const stations = await listStationsSummary(isStationSocketOnline);
    res.json({ stations });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unable to load PC stations.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/stations/register', async (req, res) => {
  try {
    const rawPcId = String(req.body?.pcId || '');
    const pcId = sanitizePcId(rawPcId);
    if (!isValidPcId(pcId)) {
      return res.status(400).json({
        error: 'PC ID must be 2–24 characters using letters, numbers, hyphens, or underscores.',
      });
    }

    const displayName =
      typeof req.body?.displayName === 'string' && req.body.displayName.trim()
        ? req.body.displayName.trim()
        : `${pcId} Counter PC`;
    const shopName =
      typeof req.body?.shopName === 'string' && req.body.shopName.trim()
        ? req.body.shopName.trim()
        : 'PrintDesk Cyber Café';

    const result = await registerStation({
      pcId,
      displayName,
      shopName,
      liveSocketConnected: isStationSocketOnline(pcId),
    });

    if (!result.created) {
      return res.status(409).json({
        code: 'STATION_ALREADY_EXISTS',
        error: `Station "${pcId}" is already registered. Bind to the existing station or choose a different PC ID.`,
        station: result.station,
      });
    }

    const jobs = await listStationJobs(pcId);
    const stations = await listStationsSummary(isStationSocketOnline);
    res.status(201).json({ station: result.station, jobs, stations });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unable to register PC station.';
    res.status(503).json({ error: message });
  }
});

app.get('/api/stations/:pcId/bootstrap', async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    if (!isValidPcId(pcId)) {
      return res.status(400).json({ error: 'Invalid PC station ID.' });
    }
    const station = await getStationById(pcId, isStationSocketOnline(pcId));
    if (!station) {
      return res.status(404).json({
        code: 'STATION_NOT_FOUND',
        error: `PC station "${pcId}" is not registered.`,
      });
    }
    const jobs = await listStationJobs(pcId);
    const stations = await listStationsSummary(isStationSocketOnline);
    res.json({ station, jobs, stations });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unable to load PC station.';
    res.status(503).json({ error: message });
  }
});

app.post('/api/stations/:pcId/heartbeat', async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    if (!isValidPcId(pcId)) {
      return res.status(400).json({ error: 'Invalid PC station ID.' });
    }
    const existing = await getStationById(pcId, false);
    if (!existing) {
      return res.status(404).json({
        code: 'STATION_NOT_FOUND',
        error: `PC station "${pcId}" is not registered.`,
      });
    }
    const online = req.body?.online !== false;
    await recordStationHeartbeat(pcId, online);
    const station = await getStationById(pcId, online && isStationSocketOnline(pcId));
    res.json({ ok: true, station: station || existing });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Heartbeat failed.';
    res.status(503).json({ error: message });
  }
});

app.patch('/api/stations/:pcId/settings', async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const updated = await updateStationSettings(
      pcId,
      isStationSocketOnline(pcId),
      req.body || {}
    );
    if (!updated) {
      return res.status(404).json({ error: 'PC station not found.' });
    }
    broadcastToStation(pcId, 'station:updated', updated);
    res.json({ station: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to save station settings.';
    res.status(500).json({ error: message });
  }
});

// Emergency QR link rotation is strictly admin-authorized
app.post('/api/stations/:pcId/rotate-qr', requireAdmin, async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const updated = await rotatePermanentUploadCode(pcId, isStationSocketOnline(pcId));
    if (!updated) {
      return res.status(404).json({ error: 'PC station not found.' });
    }
    broadcastToStation(pcId, 'station:updated', updated);
    res.json({ station: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to rotate QR code.';
    res.status(500).json({ error: message });
  }
});

app.get('/api/stations/:pcId/jobs', async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const jobs = await listStationJobs(pcId);
    res.json({ jobs });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load print queue.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/stations/:pcId/jobs/local', upload.array('files', 20), async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    if (!isValidPcId(pcId)) {
      return res.status(400).json({ error: 'Invalid PC station ID.' });
    }
    const station = await getStationById(pcId, isStationSocketOnline(pcId));
    if (!station) {
      return res.status(404).json({ error: `PC station "${pcId}" is not registered.` });
    }
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      return res.status(400).json({ error: 'Select at least one file to import.' });
    }

    const maxBytes = station.uploadLimitMb * 1024 * 1024;
    for (const file of files) {
      if (!ALLOWED_MIME_TYPES[file.mimetype]) {
        return res.status(400).json({
          error: `Unsupported file type (${file.originalname}). Allowed: PDF, JPG, PNG, WebP.`,
        });
      }
      if (file.size > maxBytes) {
        return res.status(413).json({
          error: `${file.originalname} exceeds the ${station.uploadLimitMb} MB file size limit.`,
        });
      }
    }

    let parsedMeta: {
      customerName?: string;
      jobName?: string;
      jobType?: JobType;
      printSettings?: Partial<PrintSettings>;
      slots?: string[];
      rotations?: number[];
      pageCounts?: number[];
    } = {};

    if (typeof req.body?.metadata === 'string') {
      try {
        parsedMeta = JSON.parse(req.body.metadata);
      } catch {
        return res.status(400).json({ error: 'Invalid job metadata format.' });
      }
    }

    const jobId = `JOB-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const jobType: JobType =
      parsedMeta.jobType === 'id_card' || parsedMeta.jobType === 'photo'
        ? parsedMeta.jobType
        : 'document';
    const settings = normalizePrintSettings(parsedMeta.printSettings);
    const expiresAt = new Date(Date.now() + Math.max(15, station.autoClearMinutes) * 60 * 1000);

    const savedFiles = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const stored = await savePrivateTempFile({
        shopId: pcId,
        jobId,
        mimeType: f.mimetype,
        buffer: f.buffer,
      });
      const rawSlot = parsedMeta.slots?.[i];
      const slot: 'front' | 'back' | 'file' =
        rawSlot === 'front' || rawSlot === 'back' ? rawSlot : 'file';
      savedFiles.push({
        fileId: stored.fileId,
        storagePath: stored.relativePath,
        originalFilename: sanitizeFilename(f.originalname),
        fileType: f.mimetype,
        fileSize: f.size,
        slot,
        pageCount: Math.max(1, Number(parsedMeta.pageCounts?.[i]) || 1),
        rotation: Number(parsedMeta.rotations?.[i]) || 0,
        expiresAt,
      });
    }

    const job = await createPrintJobRecord({
      jobId,
      pcId,
      source: 'local',
      customerName: parsedMeta.customerName || 'Walk-in Counter',
      jobName: parsedMeta.jobName || savedFiles[0]?.originalFilename || 'Local Job',
      jobType,
      printSettings: settings,
      files: savedFiles,
    });

    broadcastToStation(pcId, 'job:created', job);
    res.status(201).json({ job });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to import local job.';
    res.status(500).json({ error: message });
  }
});

// Stream private temporary file scoped strictly to PC + Job + File ID
app.get('/api/stations/:pcId/jobs/:jobId/files/:fileId', async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const fileRecord = await getPrivateFileRecord(
      pcId,
      String(req.params.jobId),
      String(req.params.fileId)
    );
    if (!fileRecord) {
      return res.status(404).json({ error: 'File not found.' });
    }
    if (fileRecord.deletedAt) {
      return res.status(410).json({ error: 'Temporary file has been cleared for privacy.' });
    }

    const buffer = await readPrivateTempFile(fileRecord.storagePath);
    res.setHeader('Content-Type', fileRecord.fileType);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${fileRecord.originalFilename.replace(/"/g, '')}"`
    );
    res.send(buffer);
  } catch (error: unknown) {
    const err = error as NodeJS.ErrnoException;
    if (err?.code === 'ENOENT') {
      return res.status(410).json({ error: 'Temporary file is no longer in storage.' });
    }
    res.status(500).json({ error: 'Unable to read temporary file.' });
  }
});

app.patch('/api/stations/:pcId/jobs/:jobId/status', async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const validStatuses = [
      'receiving',
      'pending_review',
      'printing',
      'completed',
      'failed',
      'cancelled',
    ];
    const status = req.body?.status;
    if (status && !validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Invalid job status.' });
    }

    const updated = await updatePrintJobState(pcId, String(req.params.jobId), {
      status,
      errorMessage: req.body?.errorMessage,
      assignedPrinter: req.body?.assignedPrinter,
      printSettings: req.body?.printSettings
        ? normalizePrintSettings(req.body.printSettings)
        : undefined,
    });

    if (!updated) {
      return res.status(404).json({ error: 'Print job not found.' });
    }

    broadcastToStation(pcId, 'job:updated', updated);
    res.json({ job: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to update job.';
    res.status(500).json({ error: message });
  }
});

app.delete('/api/stations/:pcId/jobs/:jobId/files', async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const job = await getJobWithFiles(pcId, String(req.params.jobId));
    if (!job) {
      return res.status(404).json({ error: 'Print job not found.' });
    }

    const result = await wipeFilesForJobs([job.jobId]);
    if (result.failedCount > 0) {
      return res.status(500).json({
        error: `Storage deletion failed for ${result.failedCount} file(s): ${result.errors.join('; ')}`,
        result,
      });
    }

    const refreshed = await getJobWithFiles(pcId, job.jobId);
    if (refreshed) {
      broadcastToStation(pcId, 'job:updated', refreshed);
    }
    res.json({ ok: true, result, job: refreshed });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Storage deletion failed.';
    res.status(500).json({ error: message });
  }
});

app.delete('/api/stations/:pcId/jobs/:jobId', async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const jobId = String(req.params.jobId);
    const result = await deleteJobAndFiles(pcId, jobId);
    if (!result.deleted) {
      return res.status(result.error === 'Job not found.' ? 404 : 500).json({
        error: result.error || 'Failed to delete job.',
      });
    }
    broadcastToStation(pcId, 'job:deleted', { jobId });
    res.json({ ok: true, jobId });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to delete job.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/stations/:pcId/clear-completed', async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const result = await clearCompletedStationJobs(pcId);
    if (result.failedFiles > 0) {
      return res.status(500).json({
        error: `Failed to delete ${result.failedFiles} file(s): ${result.errors.join('; ')}`,
        result,
      });
    }
    const jobs = await listStationJobs(pcId);
    broadcastToStation(pcId, 'queue:synced', jobs);
    res.json({ ok: true, result, jobs });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to clear completed jobs.';
    res.status(500).json({ error: message });
  }
});

// Clears temporary documents ONLY — permanently preserves pcId and QR uploadCode!
app.post('/api/stations/:pcId/clear-documents', async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const result = await clearAllStationDocuments(pcId);
    if (result.failedFiles > 0) {
      return res.status(500).json({
        error: `Failed to delete ${result.failedFiles} file(s): ${result.errors.join('; ')}`,
        result,
      });
    }
    const jobs = await listStationJobs(pcId);
    broadcastToStation(pcId, 'queue:synced', jobs);
    res.json({ ok: true, result, jobs });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to clear documents.';
    res.status(500).json({ error: message });
  }
});

// ============================================================================
// Customer Permanent QR Upload Routes (No Customer Accounts — Heartbeat Gated)
// ============================================================================
app.get('/api/public/station/:pcId/:uploadCode', rateLimit(60, 60 * 1000), async (req, res) => {
  try {
    const pcId = sanitizePcId(String(req.params.pcId));
    const uploadCode = String(req.params.uploadCode || '');
    const check = await validatePublicStationAccess(
      pcId,
      uploadCode,
      isStationSocketOnline(pcId)
    );

    if (!check.found) {
      return res.status(404).json({
        available: false,
        cause: 'invalid_link',
        error: 'Invalid print station QR code. Please scan the counter QR code again.',
      });
    }

    if (!check.available) {
      return res.status(503).json({
        available: false,
        cause: check.cause,
        pcId: check.station!.pcId,
        displayName: check.station!.displayName,
        shopName: check.station!.shopName,
        error: 'Printing service is currently offline. Please try again later or contact the shop operator.',
      });
    }

    res.json({
      available: true,
      cause: 'none',
      pcId: check.station!.pcId,
      displayName: check.station!.displayName,
      shopName: check.station!.shopName,
      uploadLimitMb: check.station!.uploadLimitMb,
    });
  } catch {
    res.status(503).json({
      available: false,
      cause: 'cloud_offline',
      error: 'Printing service is currently offline. Please try again later or contact the shop operator.',
    });
  }
});

app.post(
  '/api/public/upload',
  rateLimit(15, 5 * 60 * 1000),
  upload.array('files', 20),
  async (req, res) => {
    try {
      const pcId = sanitizePcId(String(req.body?.pcId || ''));
      const uploadCode = String(req.headers['x-upload-code'] || req.body?.uploadCode || '');
      const check = await validatePublicStationAccess(
        pcId,
        uploadCode,
        isStationSocketOnline(pcId)
      );

      if (!check.found) {
        return res.status(403).json({
          cause: 'invalid_link',
          error: 'Invalid station QR code. Please scan the counter QR code again.',
        });
      }

      if (!check.available || !check.station) {
        return res.status(503).json({
          cause: check.cause,
          error: 'Printing service is currently offline. Please try again later or contact the shop operator.',
        });
      }

      // Queue abuse cap per permanent PC link
      const pendingCount = await countPendingJobsForStation(pcId);
      if (pendingCount >= MAX_PENDING_JOBS_PER_PC) {
        return res.status(429).json({
          error: 'This counter queue is currently full. Please notify the shop operator.',
        });
      }

      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        return res.status(400).json({ error: 'Please attach at least one file before submitting.' });
      }

      const maxBytes = check.station.uploadLimitMb * 1024 * 1024;
      for (const file of files) {
        if (!ALLOWED_MIME_TYPES[file.mimetype]) {
          return res.status(400).json({
            error: `Unsupported file "${file.originalname}". Allowed: PDF, JPG, PNG, WebP.`,
          });
        }
        if (file.size > maxBytes) {
          return res.status(413).json({
            error: `"${file.originalname}" exceeds the ${check.station.uploadLimitMb} MB file size limit.`,
          });
        }
      }

      let parsedMeta: {
        clientRequestId?: string;
        customerName?: string;
        jobName?: string;
        jobType?: JobType;
        printSettings?: Partial<PrintSettings>;
        slots?: string[];
        rotations?: number[];
        pageCounts?: number[];
      } = {};

      if (typeof req.body?.metadata === 'string') {
        try {
          parsedMeta = JSON.parse(req.body.metadata);
        } catch {
          return res.status(400).json({ error: 'Invalid print preferences payload.' });
        }
      }

      // Idempotent duplicate protection
      if (parsedMeta.clientRequestId) {
        const existing = await findJobByClientRequestId(pcId, parsedMeta.clientRequestId);
        if (existing) {
          return res.status(200).json({
            ok: true,
            duplicate: true,
            jobId: existing.jobId,
            pcId,
            submittedAt: existing.submittedAt,
          });
        }
      }

      const jobType: JobType =
        parsedMeta.jobType === 'id_card' || parsedMeta.jobType === 'photo'
          ? parsedMeta.jobType
          : 'document';
      const settings = normalizePrintSettings(parsedMeta.printSettings);

      if (jobType === 'id_card') {
        const slots = parsedMeta.slots || [];
        if (settings.idCardMode === 'front_and_back') {
          if (!slots.includes('front') || !slots.includes('back')) {
            return res.status(400).json({
              error: 'Both Front and Back images are required for Front & Back ID card printing.',
            });
          }
        } else if (settings.idCardMode === 'front_only' && !slots.includes('front')) {
          return res.status(400).json({
            error: 'Front side image is required for Front Only ID card printing.',
          });
        } else if (settings.idCardMode === 'back_only' && !slots.includes('back')) {
          return res.status(400).json({
            error: 'Back side image is required for Back Only ID card printing.',
          });
        }
      }

      const jobId = `JOB-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const retentionMinutes = Math.max(15, check.station.autoClearMinutes || 30);
      const expiresAt = new Date(Date.now() + retentionMinutes * 60 * 1000);

      const savedFiles = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const stored = await savePrivateTempFile({
          shopId: pcId,
          jobId,
          mimeType: f.mimetype,
          buffer: f.buffer,
        });
        const rawSlot = parsedMeta.slots?.[i];
        const slot: 'front' | 'back' | 'file' =
          rawSlot === 'front' || rawSlot === 'back' ? rawSlot : 'file';
        savedFiles.push({
          fileId: stored.fileId,
          storagePath: stored.relativePath,
          originalFilename: sanitizeFilename(f.originalname),
          fileType: f.mimetype,
          fileSize: f.size,
          slot,
          pageCount: Math.max(1, Number(parsedMeta.pageCounts?.[i]) || 1),
          rotation: Number(parsedMeta.rotations?.[i]) || 0,
          expiresAt,
        });
      }

      const job = await createPrintJobRecord({
        jobId,
        pcId,
        source: 'cloud',
        clientRequestId: parsedMeta.clientRequestId || null,
        customerName: parsedMeta.customerName || null,
        jobName: parsedMeta.jobName || null,
        jobType,
        printSettings: settings,
        files: savedFiles,
      });

      broadcastToStation(pcId, 'job:created', job);

      res.status(201).json({
        ok: true,
        jobId: job.jobId,
        pcId: job.pcId,
        submittedAt: job.submittedAt,
        fileCount: job.fileCount,
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : 'Printing service is currently offline. Please try again later or contact the shop operator.';
      res.status(503).json({ error: message });
    }
  }
);

app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Uploaded file exceeds maximum allowed size.' });
    }
    return res.status(400).json({ error: `Upload error: ${err.message}` });
  }
  return next(err);
});

// ============================================================================
// HTTP + WebSocket Server (Per-PC Presence + Heartbeat + Realtime Queue)
// ============================================================================
async function startServer() {
  await ensureStorageRoot();

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(
      request.url || '/',
      `http://${request.headers.host || 'localhost'}`
    ).pathname;
    if (pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (ws) => {
    let boundPcId: string | null = null;

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'register_station' && typeof msg.pcId === 'string') {
          // Detach previous station if switching PCs on same socket
          if (boundPcId && boundPcId !== sanitizePcId(msg.pcId)) {
            const oldSet = stationSockets.get(boundPcId);
            if (oldSet) {
              oldSet.delete(ws);
              if (oldSet.size === 0) {
                stationSockets.delete(boundPcId);
                void recordStationHeartbeat(boundPcId, false);
              }
            }
          }

          const pcId = sanitizePcId(msg.pcId);
          if (!isValidPcId(pcId)) {
            ws.send(
              JSON.stringify({
                event: 'station:error',
                payload: { error: 'Invalid station ID.' },
                timestamp: new Date().toISOString(),
              })
            );
            return;
          }

          const existingStation = await getStationById(pcId, true);
          if (!existingStation) {
            ws.send(
              JSON.stringify({
                event: 'station:not_found',
                payload: { pcId, error: 'Station is not registered.' },
                timestamp: new Date().toISOString(),
              })
            );
            return;
          }

          boundPcId = pcId;
          await recordStationHeartbeat(pcId, true);

          let set = stationSockets.get(pcId);
          if (!set) {
            set = new Set();
            stationSockets.set(pcId, set);
          }
          set.add(ws);

          ws.send(
            JSON.stringify({
              event: 'station:connected',
              payload: { pcId, online: true },
              timestamp: new Date().toISOString(),
            })
          );
        } else if (msg.type === 'heartbeat' && boundPcId) {
          await recordStationHeartbeat(boundPcId, true);
          ws.send(
            JSON.stringify({
              event: 'heartbeat:ack',
              payload: { pcId: boundPcId, online: true },
              timestamp: new Date().toISOString(),
            })
          );
        }
      } catch (err) {
        console.error('WebSocket station error:', err);
      }
    });

    ws.on('close', () => {
      if (boundPcId) {
        const set = stationSockets.get(boundPcId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            stationSockets.delete(boundPcId);
            // Immediately mark this PC offline when its operator app closes/disconnects
            void recordStationHeartbeat(boundPcId, false);
          }
        }
      }
    });
  });

  setInterval(() => {
    if (stationSockets.size > 0) {
      void runExpiredFileCleanup();
    }
  }, 5 * 60 * 1000).unref();

  if (!IS_PRODUCTION) {
    let viteMiddleware: express.RequestHandler | null = null;
    const viteReady = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          allowedHosts: true,
          ws: { server },
        },
        appType: 'spa',
      })
    );
    viteReady
      .then((vite) => {
        viteMiddleware = vite.middlewares;
      })
      .catch((err) => {
        console.error('Vite middleware initialization failed:', err);
      });

    app.use((req, res, next) => {
      if (viteMiddleware) {
        return viteMiddleware(req, res, next);
      }
      viteReady
        .then((vite) => {
          viteMiddleware = vite.middlewares;
          viteMiddleware(req, res, next);
        })
        .catch(next);
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/downloads')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PrintDesk server running at http://0.0.0.0:${PORT}`);
    logBackendConfigReport(backendConfigReport);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
