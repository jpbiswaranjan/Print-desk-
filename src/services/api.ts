import type {
  JobStatus,
  JobType,
  PcStationConfig,
  PcStationSummary,
  PrintJobRecord,
  PrintSettings,
} from '../shared/types';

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

export interface HealthResponse {
  ok: boolean;
  database: string;
  uploadService?: string;
  latencyMs?: number;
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
      return {
        ok: false,
        database: 'offline',
        uploadService: 'unavailable',
        timestamp: new Date().toISOString(),
        error:
          htmlFallback && !getApiOrigin()
            ? 'Cloud backend URL is not configured. Set VITE_PRINTDESK_BACKEND_URL to your Google Cloud Run backend URL.'
            : `Cloud backend returned HTTP ${res.status}`,
      };
    }
  } catch {
    return {
      ok: false,
      database: 'offline',
      uploadService: 'unavailable',
      timestamp: new Date().toISOString(),
      error: 'Unable to reach cloud backend.',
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
// Server-Authorized Admin Console API (Requires Verified Firebase Bearer Token)
// ============================================================================
export interface AdminSessionStatus {
  authenticated: boolean;
  isAdmin: boolean;
  uid?: string;
  email?: string | null;
  name?: string | null;
  error?: string;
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

export async function fetchAdminSession(idToken: string): Promise<AdminSessionStatus> {
  const res = await fetch(apiUrl('/api/admin/me'), {
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const text = await res.text();
  try {
    const data = JSON.parse(text) as AdminSessionStatus;
    return data;
  } catch {
    return {
      authenticated: false,
      isAdmin: false,
      error: `Unable to verify administrator session (HTTP ${res.status}).`,
    };
  }
}

export async function fetchAdminOverview(idToken: string): Promise<AdminOverviewResponse> {
  const res = await fetch(apiUrl('/api/admin/overview'), {
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  return parseJson<AdminOverviewResponse>(res);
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
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ uploadsEnabled }),
    }
  );
  const data = await parseJson<{ station: PcStationConfig }>(res);
  return data.station;
}

export async function adminRotateStationQr(
  idToken: string,
  pcId: string
): Promise<PcStationConfig> {
  const res = await fetch(apiUrl(`/api/admin/stations/${encodeURIComponent(pcId)}/rotate-qr`), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await parseJson<{ station: PcStationConfig }>(res);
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
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    }
  );
  const data = await parseJson<{ result: { clearedJobs: number; deletedFiles: number } }>(res);
  return data.result;
}

export async function adminDeleteStation(
  idToken: string,
  pcId: string
): Promise<{ pcId: string; deletedFiles: number }> {
  const res = await fetch(apiUrl(`/api/admin/stations/${encodeURIComponent(pcId)}`), {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  return parseJson<{ pcId: string; deletedFiles: number }>(res);
}

export async function adminTriggerExpiredCleanup(
  idToken: string
): Promise<{ expiredDeleted: number; expiredFailed: number }> {
  const res = await fetch(apiUrl('/api/admin/cleanup-expired'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  return parseJson<{ expiredDeleted: number; expiredFailed: number }>(res);
}

