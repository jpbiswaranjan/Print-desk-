import type {
  JobStatus,
  JobType,
  PcStationConfig,
  PcStationSummary,
  PrintJobRecord,
  PrintSettings,
} from '../shared/types';
import { getBackendConfigErrorMessage } from '../config/envValidation';

function readValidatedOrigin(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return '';
  try {
    return new URL(trimmed).origin;
  } catch {
    return '';
  }
}

/**
 * Resolves the PrintDesk backend origin:
 * - On Vercel (or any separately hosted frontend): uses VITE_PRINTDESK_BACKEND_URL
 *   pointing to the existing Google Cloud Run backend.
 * - On same-origin hosting (local dev or Cloud Run monolith without override): ''.
 * - In Electron desktop backup mode (app:// or file://): uses the desktop bridge URL.
 */
export function getApiOrigin(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const configuredBackend = readValidatedOrigin(env?.VITE_PRINTDESK_BACKEND_URL);
  if (configuredBackend) {
    return configuredBackend;
  }

  if (typeof window === 'undefined') return '';
  const proto = window.location.protocol;
  if (proto === 'http:' || proto === 'https:') {
    return '';
  }

  const bridgeUrl = readValidatedOrigin(window.printDeskElectron?.backendUrl);
  if (bridgeUrl) {
    return bridgeUrl;
  }
  return '';
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${getApiOrigin()}${normalized}`;
}

export function getWebSocketUrl(): string {
  const apiOrigin = getApiOrigin();
  if (apiOrigin) {
    const parsed = new URL(apiOrigin);
    const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProto}//${parsed.host}/ws`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

export function getPublicUploadOrigin(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const configuredPublicOrigin = readValidatedOrigin(env?.VITE_PUBLIC_APP_URL);
  if (configuredPublicOrigin) {
    return configuredPublicOrigin;
  }
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol;
    if (proto === 'http:' || proto === 'https:') {
      return window.location.origin;
    }
  }
  const apiOrigin = getApiOrigin();
  if (apiOrigin) return apiOrigin;
  return typeof window !== 'undefined' ? window.location.origin : '';
}

export interface StationBootstrapResponse {
  station: PcStationConfig;
  jobs: PrintJobRecord[];
  stations: PcStationSummary[];
}

export interface PublicConfigStatus {
  databaseConfigured: boolean;
  firebaseConfigured: boolean;
  adminConfigured: boolean;
  corsStrictMode: boolean;
  configErrorsCount: number;
  configWarningsCount: number;
}

export interface HealthResponse {
  ok: boolean;
  database: string;
  uploadService?: string;
  latencyMs?: number;
  configStatus?: PublicConfigStatus;
  timestamp: string;
  error?: string;
}

export interface PublicStationStatusResponse {
  available: boolean;
  cause: 'none' | 'invalid_link' | 'pc_offline' | 'service_paused' | 'cloud_offline';
  pcId?: string;
  displayName?: string;
  shopName?: string;
  uploadLimitMb?: number;
  error?: string;
}

async function parseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Server returned invalid response (${res.status}).`);
  }
  if (!res.ok) {
    const errMsg =
      typeof data === 'object' &&
      data &&
      'error' in data &&
      typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed with status ${res.status}`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function checkBackendHealth(): Promise<HealthResponse> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(apiUrl('/api/health'), {
      cache: 'no-store',
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    try {
      return JSON.parse(text) as HealthResponse;
    } catch {
      const htmlFallback =
        contentType.includes('text/html') || text.trim().startsWith('<!');
      const configError = getBackendConfigErrorMessage();
      return {
        ok: false,
        database: 'offline',
        uploadService: 'unavailable',
        timestamp: new Date().toISOString(),
        error:
          configError ||
          (htmlFallback && !getApiOrigin()
            ? 'Cloud backend URL is not configured. Set VITE_PRINTDESK_BACKEND_URL to your Google Cloud Run backend URL.'
            : `Cloud backend returned HTTP ${res.status}`),
      };
    }
  } catch {
    const configError = getBackendConfigErrorMessage();
    return {
      ok: false,
      database: 'offline',
      uploadService: 'unavailable',
      timestamp: new Date().toISOString(),
      error: configError || 'Unable to reach cloud backend.',
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function fetchStationsList(): Promise<PcStationSummary[]> {
  const res = await fetch(apiUrl('/api/stations'), { cache: 'no-store' });
  const data = await parseJson<{ stations: PcStationSummary[] }>(res);
  return data.stations;
}

export async function registerNewStation(params: {
  pcId: string;
  displayName: string;
  shopName?: string;
}): Promise<StationBootstrapResponse> {
  const res = await fetch(apiUrl('/api/stations/register'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJson<StationBootstrapResponse>(res);
}

export async function fetchStationBootstrap(pcId: string): Promise<StationBootstrapResponse> {
  const res = await fetch(apiUrl(`/api/stations/${encodeURIComponent(pcId)}/bootstrap`), {
    cache: 'no-store',
  });
  return parseJson<StationBootstrapResponse>(res);
}

export async function sendStationHeartbeat(
  pcId: string,
  online = true
): Promise<PcStationConfig> {
  const res = await fetch(apiUrl(`/api/stations/${encodeURIComponent(pcId)}/heartbeat`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ online }),
  });
  const data = await parseJson<{ station: PcStationConfig }>(res);
  return data.station;
}

export async function fetchStationJobs(pcId: string): Promise<PrintJobRecord[]> {
  const res = await fetch(apiUrl(`/api/stations/${encodeURIComponent(pcId)}/jobs`), {
    cache: 'no-store',
  });
  const data = await parseJson<{ jobs: PrintJobRecord[] }>(res);
  return data.jobs;
}

export async function saveStationSettings(
  pcId: string,
  patch: Partial<
    Pick<
      PcStationConfig,
      | 'shopName'
      | 'displayName'
      | 'uploadsEnabled'
      | 'bwPrinter'
      | 'colorPrinter'
      | 'samePrinter'
      | 'uploadLimitMb'
      | 'autoPrint'
      | 'autoClearMinutes'
      | 'theme'
    >
  >
): Promise<PcStationConfig> {
  const res = await fetch(apiUrl(`/api/stations/${encodeURIComponent(pcId)}/settings`), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await parseJson<{ station: PcStationConfig }>(res);
  return data.station;
}

export async function rotateStationQrLink(pcId: string): Promise<PcStationConfig> {
  const res = await fetch(apiUrl(`/api/stations/${encodeURIComponent(pcId)}/rotate-qr`), {
    method: 'POST',
  });
  const data = await parseJson<{ station: PcStationConfig }>(res);
  return data.station;
}

export async function updateJobStatus(
  pcId: string,
  jobId: string,
  patch: {
    status?: JobStatus;
    errorMessage?: string | null;
    assignedPrinter?: string | null;
    printSettings?: PrintSettings;
  }
): Promise<PrintJobRecord> {
  const res = await fetch(
    apiUrl(`/api/stations/${encodeURIComponent(pcId)}/jobs/${encodeURIComponent(jobId)}/status`),
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }
  );
  const data = await parseJson<{ job: PrintJobRecord }>(res);
  return data.job;
}

export async function deleteJobFilesOnly(
  pcId: string,
  jobId: string
): Promise<{ ok: boolean; job: PrintJobRecord | null }> {
  const res = await fetch(
    apiUrl(`/api/stations/${encodeURIComponent(pcId)}/jobs/${encodeURIComponent(jobId)}/files`),
    { method: 'DELETE' }
  );
  return parseJson<{ ok: boolean; job: PrintJobRecord | null }>(res);
}

export async function deleteJob(pcId: string, jobId: string): Promise<void> {
  const res = await fetch(
    apiUrl(`/api/stations/${encodeURIComponent(pcId)}/jobs/${encodeURIComponent(jobId)}`),
    { method: 'DELETE' }
  );
  await parseJson<{ ok: boolean }>(res);
}

export async function clearCompletedQueue(pcId: string): Promise<{
  clearedJobs: number;
  deletedFiles: number;
  jobs: PrintJobRecord[];
}> {
  const res = await fetch(apiUrl(`/api/stations/${encodeURIComponent(pcId)}/clear-completed`), {
    method: 'POST',
  });
  const data = await parseJson<{
    result: { clearedJobs: number; deletedFiles: number };
    jobs: PrintJobRecord[];
  }>(res);
  return {
    clearedJobs: data.result.clearedJobs,
    deletedFiles: data.result.deletedFiles,
    jobs: data.jobs,
  };
}

export async function clearAllStationDocumentsApi(pcId: string): Promise<{
  clearedJobs: number;
  deletedFiles: number;
  jobs: PrintJobRecord[];
}> {
  const res = await fetch(apiUrl(`/api/stations/${encodeURIComponent(pcId)}/clear-documents`), {
    method: 'POST',
  });
  const data = await parseJson<{
    result: { clearedJobs: number; deletedFiles: number };
    jobs: PrintJobRecord[];
  }>(res);
  return {
    clearedJobs: data.result.clearedJobs,
    deletedFiles: data.result.deletedFiles,
    jobs: data.jobs || [],
  };
}

export async function fetchPrivateFileBlob(
  pcId: string,
  jobId: string,
  fileId: string
): Promise<Blob> {
  const res = await fetch(
    apiUrl(
      `/api/stations/${encodeURIComponent(pcId)}/jobs/${encodeURIComponent(jobId)}/files/${encodeURIComponent(fileId)}`
    ),
    { cache: 'no-store' }
  );
  if (!res.ok) {
    let msg = `Unable to load file (HTTP ${res.status})`;
    try {
      const json = await res.json();
      if (json.error) msg = json.error;
    } catch {
      // ignore non-json
    }
    throw new Error(msg);
  }
  return await res.blob();
}

export async function importLocalJob(
  pcId: string,
  params: {
    files: File[];
    slots: Array<'front' | 'back' | 'file'>;
    rotations: number[];
    pageCounts: number[];
    customerName?: string;
    jobName?: string;
    jobType: JobType;
    printSettings: PrintSettings;
  }
): Promise<PrintJobRecord> {
  const form = new FormData();
  for (const file of params.files) {
    form.append('files', file);
  }
  form.append(
    'metadata',
    JSON.stringify({
      customerName: params.customerName,
      jobName: params.jobName,
      jobType: params.jobType,
      printSettings: params.printSettings,
      slots: params.slots,
      rotations: params.rotations,
      pageCounts: params.pageCounts,
    })
  );

  const res = await fetch(apiUrl(`/api/stations/${encodeURIComponent(pcId)}/jobs/local`), {
    method: 'POST',
    body: form,
  });
  const data = await parseJson<{ job: PrintJobRecord }>(res);
  return data.job;
}

// ============================================================================
// Public Customer Permanent QR API
// ============================================================================
export async function checkPublicStationStatus(
  pcId: string,
  uploadCode: string
): Promise<PublicStationStatusResponse> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      apiUrl(`/api/public/station/${encodeURIComponent(pcId)}/${encodeURIComponent(uploadCode)}`),
      { cache: 'no-store', signal: controller.signal }
    );
    const text = await res.text();
    try {
      return JSON.parse(text) as PublicStationStatusResponse;
    } catch {
      return {
        available: false,
        cause: 'cloud_offline',
        error:
          'Printing service is currently offline. Please try again later or contact the shop operator.',
      };
    }
  } catch {
    return {
      available: false,
      cause: 'cloud_offline',
      error:
        'Printing service is currently offline. Please try again later or contact the shop operator.',
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

export function submitCustomerUploadJob(params: {
  pcId: string;
  uploadCode: string;
  clientRequestId: string;
  files: File[];
  slots: Array<'front' | 'back' | 'file'>;
  rotations: number[];
  pageCounts: number[];
  customerName?: string;
  jobName?: string;
  jobType: JobType;
  printSettings: PrintSettings;
  onProgress?: (percent: number) => void;
}): Promise<{ ok: boolean; jobId: string; pcId: string; submittedAt: string }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('pcId', params.pcId);
    for (const file of params.files) {
      form.append('files', file);
    }
    form.append(
      'metadata',
      JSON.stringify({
        clientRequestId: params.clientRequestId,
        customerName: params.customerName,
        jobName: params.jobName,
        jobType: params.jobType,
        printSettings: params.printSettings,
        slots: params.slots,
        rotations: params.rotations,
        pageCounts: params.pageCounts,
      })
    );

    const xhr = new XMLHttpRequest();
    xhr.open('POST', apiUrl('/api/public/upload'));
    xhr.setRequestHeader('x-upload-code', params.uploadCode);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && params.onProgress) {
        const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
        params.onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && data.ok) {
          params.onProgress?.(100);
          resolve({
            ok: true,
            jobId: data.jobId,
            pcId: data.pcId,
            submittedAt: data.submittedAt,
          });
        } else {
          reject(
            new Error(
              data.error ||
                'Printing service is currently offline. Please try again later or contact the shop operator.'
            )
          );
        }
      } catch {
        reject(
          new Error(
            'Printing service is currently offline. Please try again later or contact the shop operator.'
          )
        );
      }
    };

    xhr.onerror = () => {
      reject(
        new Error(
          'Printing service is currently offline. Please check your connection or contact the shop operator.'
        )
      );
    };

    xhr.send(form);
  });
}

// ============================================================================
// Server-Authorized Admin Console API (Requires Verified Firebase ID Token)
// Uses `X-Firebase-Auth` instead of `Authorization: Bearer` so Google Cloud Run
// / GFE / AI Studio edge proxies never intercept Firebase JWTs with an HTML 403.
// ============================================================================
export type AdminSessionCode =
  | 'AUTHORIZED'
  | 'UNAUTHENTICATED'
  | 'TOKEN_EXPIRED'
  | 'INVALID_TOKEN'
  | 'NOT_AUTHORIZED'
  | 'EMAIL_NOT_VERIFIED'
  | 'ADMIN_CONFIG_MISSING'
  | 'FIREBASE_CONFIG_MISSING'
  | 'AUTH_SERVICE_UNAVAILABLE'
  | 'BACKEND_UNAVAILABLE';

export interface AdminSessionStatus {
  authenticated: boolean;
  isAdmin: boolean;
  code: AdminSessionCode;
  httpStatus: number;
  retryableWithRefresh?: boolean;
  uid?: string;
  email?: string | null;
  name?: string | null;
  error?: string;
}

export class AdminApiError extends Error {
  status: number;
  code: AdminSessionCode;
  retryableWithRefresh: boolean;

  constructor(
    message: string,
    status: number,
    code: AdminSessionCode,
    retryableWithRefresh = false
  ) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
    this.code = code;
    this.retryableWithRefresh = retryableWithRefresh;
  }
}

export interface AdminConfigDiagnostics extends PublicConfigStatus {
  adminSource: 'uids' | 'emails' | 'both' | 'none';
  explicitCorsOriginCount: number;
  tempStorageCustom: boolean;
  issues: Array<{
    severity: 'error' | 'warning';
    variable: string;
    message: string;
  }>;
}

export interface AdminOverviewResponse {
  admin: {
    email: string | null;
    name: string | null;
  };
  health: {
    ok: boolean;
    database: string;
    latencyMs: number;
    activeWebSocketConnections: number;
    strictCorsConfigured: boolean;
    timestamp: string;
  };
  configDiagnostics?: AdminConfigDiagnostics;
  counts: {
    totalStations: number;
    onlineStations: number;
    totalJobs: number;
    pendingJobs: number;
    completedJobs: number;
    failedJobs: number;
    activeTempFiles: number;
  };
  stations: PcStationSummary[];
  recentJobs: PrintJobRecord[];
}

function adminAuthHeaders(
  idToken: string,
  extra?: Record<string, string>
): Record<string, string> {
  return {
    'X-Firebase-Auth': idToken,
    ...(extra || {}),
  };
}

function inferCodeFromHttpStatus(status: number): AdminSessionCode {
  if (status === 401) return 'INVALID_TOKEN';
  if (status === 403) return 'NOT_AUTHORIZED';
  return 'BACKEND_UNAVAILABLE';
}

async function parseAdminJson<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  let data: Record<string, unknown> | null = null;
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    const isHtml = contentType.includes('text/html') || text.trim().startsWith('<!');
    const msg = isHtml
      ? 'Unable to reach the PrintDesk cloud API. Verify the backend connection and retry.'
      : `Unexpected response from PrintDesk cloud server (HTTP ${res.status}).`;
    throw new AdminApiError(msg, res.status, 'BACKEND_UNAVAILABLE', false);
  }

  if (!res.ok) {
    const code =
      typeof data?.code === 'string'
        ? (data.code as AdminSessionCode)
        : inferCodeFromHttpStatus(res.status);
    const errMsg =
      typeof data?.error === 'string'
        ? data.error
        : `Administrator request failed (HTTP ${res.status}).`;
    const retryable = Boolean(data?.retryableWithRefresh) || res.status === 401;
    throw new AdminApiError(errMsg, res.status, code, retryable);
  }

  return data as T;
}

export async function fetchAdminSession(idToken: string): Promise<AdminSessionStatus> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(apiUrl('/api/admin/me'), {
      cache: 'no-store',
      headers: adminAuthHeaders(idToken),
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    try {
      const data = JSON.parse(text) as Partial<AdminSessionStatus>;
      const fallbackCode: AdminSessionCode =
        res.ok && data.isAdmin
          ? 'AUTHORIZED'
          : inferCodeFromHttpStatus(res.status);
      return {
        authenticated: Boolean(data.authenticated),
        isAdmin: Boolean(data.isAdmin),
        code: (data.code as AdminSessionCode) || fallbackCode,
        httpStatus: res.status,
        retryableWithRefresh:
          typeof data.retryableWithRefresh === 'boolean'
            ? data.retryableWithRefresh
            : res.status === 401,
        uid: data.uid,
        email: data.email ?? null,
        name: data.name ?? null,
        error: data.error,
      };
    } catch {
      const isHtml = contentType.includes('text/html') || text.trim().startsWith('<!');
      const configError = getBackendConfigErrorMessage();
      return {
        authenticated: false,
        isAdmin: false,
        code: 'BACKEND_UNAVAILABLE',
        httpStatus: res.status,
        error:
          configError ||
          (isHtml
            ? 'Cloud backend could not be reached for administrator verification. Please check backend connectivity and retry.'
            : `Cloud backend returned an unexpected response (HTTP ${res.status}). Please retry.`),
      };
    }
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const configError = getBackendConfigErrorMessage();
    return {
      authenticated: false,
      isAdmin: false,
      code: 'BACKEND_UNAVAILABLE',
      httpStatus: 0,
      error:
        configError ||
        (isAbort
          ? 'Connection to the PrintDesk cloud server timed out. Please retry.'
          : 'Unable to reach the PrintDesk cloud server. Please check your connection and retry.'),
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function fetchAdminOverview(idToken: string): Promise<AdminOverviewResponse> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(apiUrl('/api/admin/overview'), {
      cache: 'no-store',
      headers: adminAuthHeaders(idToken),
      signal: controller.signal,
    });
    return await parseAdminJson<AdminOverviewResponse>(res);
  } catch (err: unknown) {
    if (err instanceof AdminApiError) throw err;
    const isAbort = err instanceof Error && err.name === 'AbortError';
    throw new AdminApiError(
      isAbort
        ? 'Loading administrator overview timed out. Please retry.'
        : 'Unable to reach the PrintDesk cloud server. Please retry.',
      0,
      'BACKEND_UNAVAILABLE',
      false
    );
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function adminToggleStationUploads(
  idToken: string,
  pcId: string,
  uploadsEnabled: boolean
): Promise<PcStationConfig> {
  const res = await fetch(
    apiUrl(`/api/admin/stations/${encodeURIComponent(pcId)}/toggle-uploads`),
    {
      method: 'POST',
      headers: adminAuthHeaders(idToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ uploadsEnabled }),
    }
  );
  const data = await parseAdminJson<{ station: PcStationConfig }>(res);
  return data.station;
}

export async function adminRotateStationQr(
  idToken: string,
  pcId: string
): Promise<PcStationConfig> {
  const res = await fetch(apiUrl(`/api/admin/stations/${encodeURIComponent(pcId)}/rotate-qr`), {
    method: 'POST',
    headers: adminAuthHeaders(idToken),
  });
  const data = await parseAdminJson<{ station: PcStationConfig }>(res);
  return data.station;
}

export async function adminClearStationDocuments(
  idToken: string,
  pcId: string
): Promise<{ clearedJobs: number; deletedFiles: number }> {
  const res = await fetch(
    apiUrl(`/api/admin/stations/${encodeURIComponent(pcId)}/clear-documents`),
    {
      method: 'POST',
      headers: adminAuthHeaders(idToken),
    }
  );
  const data = await parseAdminJson<{ result: { clearedJobs: number; deletedFiles: number } }>(res);
  return data.result;
}

export async function adminDeleteStation(
  idToken: string,
  pcId: string
): Promise<{ pcId: string; deletedFiles: number }> {
  const res = await fetch(apiUrl(`/api/admin/stations/${encodeURIComponent(pcId)}`), {
    method: 'DELETE',
    headers: adminAuthHeaders(idToken),
  });
  return parseAdminJson<{ pcId: string; deletedFiles: number }>(res);
}

export async function adminTriggerExpiredCleanup(
  idToken: string
): Promise<{ expiredDeleted: number; expiredFailed: number }> {
  const res = await fetch(apiUrl('/api/admin/cleanup-expired'), {
    method: 'POST',
    headers: adminAuthHeaders(idToken),
  });
  return parseAdminJson<{ expiredDeleted: number; expiredFailed: number }>(res);
}


