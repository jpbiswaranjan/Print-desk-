export type PaperSizeKey = 'A4' | 'A5' | 'PHOTO_4X6' | 'PHOTO_5X7' | 'CUSTOM';
export type OrientationMode = 'portrait' | 'landscape';
export type ColorMode = 'bw' | 'color';
export type ScalingMode = 'fit' | 'actual';
export type PlacementMode = 'upper_half' | 'center' | 'lower_half' | 'custom';
export type EnhancementMode = 'original' | 'crisp_bw' | 'magic_color';
export type IdCardMode = 'front_and_back' | 'front_only' | 'back_only';
export type JobType = 'id_card' | 'document' | 'photo';
export type JobSource = 'cloud' | 'local';
export type JobStatus =
  | 'receiving'
  | 'pending_review'
  | 'printing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type OfflineCause =
  | 'none'
  | 'checking'
  | 'pc_offline'
  | 'cloud_offline'
  | 'upload_service_unavailable'
  | 'service_paused';

export interface ServiceStatusReport {
  online: boolean;
  checking: boolean;
  cause: OfflineCause;
  headline: string;
  detail: string;
  latencyMs?: number;
  checkedAt: string;
}

export interface PrintSettings {
  paperSize: PaperSizeKey;
  customWidthMm?: number;
  customHeightMm?: number;
  orientation: OrientationMode;
  colorMode: ColorMode;
  copies: number;
  scaling: ScalingMode;
  pageRange: string;
  placement: PlacementMode;
  customOffsetYMm?: number;
  enhancement: EnhancementMode;
  idCardMode?: IdCardMode;
  idCardPreset?: 'cr80';
  marginMm?: number;
}

export type DeviceRuntimeKind = 'electron_native' | 'browser_preview';

export interface DeviceIdentityInfo {
  runtime: DeviceRuntimeKind;
  platform: string;
  hostname: string | null;
  deviceFingerprint: string;
  installationId: string;
  identitySource:
    | 'windows_machine_guid'
    | 'os_hostname_hardware'
    | 'browser_local_profile';
  suggestedPcId: string;
  boundPcId: string | null;
  configPath?: string;
}

export interface PcStationConfig {
  pcId: string; // Permanent immutable station ID configured per device installation
  shopName: string;
  displayName: string; // Editable human-friendly station label
  uploadCode: string; // Permanent QR upload code (never expires)
  uploadsEnabled: boolean;
  bwPrinter: string;
  colorPrinter: string;
  samePrinter: boolean;
  uploadLimitMb: number;
  autoPrint: boolean;
  autoClearMinutes: number;
  theme: 'dark' | 'light';
  lastHeartbeatAt: string | null;
  isOnline: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PcStationSummary {
  pcId: string;
  displayName: string;
  shopName: string;
  isOnline: boolean;
  uploadsEnabled: boolean;
  pendingJobs: number;
}

export interface JobFileRecord {
  fileId: string;
  jobId: string;
  originalFilename: string;
  fileType: string;
  fileSize: number;
  slot: 'front' | 'back' | 'file';
  pageCount: number;
  rotation: number;
  uploadedAt: string;
  expiresAt: string;
  deletedAt: string | null;
}

export interface PrintJobRecord {
  jobId: string;
  pcId: string;
  source: JobSource;
  clientRequestId: string | null;
  customerName: string | null;
  jobName: string | null;
  jobType: JobType;
  printSettings: PrintSettings;
  status: JobStatus;
  errorMessage: string | null;
  assignedPrinter: string | null;
  fileCount: number;
  createdAt: string;
  submittedAt: string;
  completedAt: string | null;
  files: JobFileRecord[];
}

export interface PrinterDevice {
  name: string;
  displayName: string;
  status: 'online' | 'offline' | 'busy' | 'error' | 'unknown';
  isDefault: boolean;
  supportsColor?: boolean;
  description?: string;
}

export interface PaperDimensionMm {
  key: PaperSizeKey;
  label: string;
  widthMm: number;
  heightMm: number;
}

export const PAPER_SIZES_MM: Record<Exclude<PaperSizeKey, 'CUSTOM'>, PaperDimensionMm> = {
  A4: { key: 'A4', label: 'A4 (210 × 297 mm)', widthMm: 210, heightMm: 297 },
  A5: { key: 'A5', label: 'A5 (148 × 210 mm)', widthMm: 148, heightMm: 210 },
  PHOTO_4X6: { key: 'PHOTO_4X6', label: '4×6 Photo (101.6 × 152.4 mm)', widthMm: 101.6, heightMm: 152.4 },
  PHOTO_5X7: { key: 'PHOTO_5X7', label: '5×7 Photo (127 × 177.8 mm)', widthMm: 127, heightMm: 177.8 },
};

// ISO/IEC 7810 ID-1 (CR80 standard ID / Aadhaar / PAN / Driver License / PVC card)
export const CR80_DIMENSIONS_MM = {
  widthMm: 85.6,
  heightMm: 53.98,
  cornerRadiusMm: 3.18,
};

export function getPaperDimensionsMm(settings: PrintSettings): { widthMm: number; heightMm: number } {
  let baseWidth = 210;
  let baseHeight = 297;

  if (settings.paperSize === 'CUSTOM') {
    baseWidth = Math.max(50, Math.min(450, Number(settings.customWidthMm) || 210));
    baseHeight = Math.max(50, Math.min(600, Number(settings.customHeightMm) || 297));
  } else {
    const preset = PAPER_SIZES_MM[settings.paperSize] || PAPER_SIZES_MM.A4;
    baseWidth = preset.widthMm;
    baseHeight = preset.heightMm;
  }

  if (settings.orientation === 'landscape') {
    return {
      widthMm: Math.max(baseWidth, baseHeight),
      heightMm: Math.min(baseWidth, baseHeight),
    };
  }
  return {
    widthMm: Math.min(baseWidth, baseHeight),
    heightMm: Math.max(baseWidth, baseHeight),
  };
}

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  paperSize: 'A4',
  orientation: 'portrait',
  colorMode: 'bw',
  copies: 1,
  scaling: 'fit',
  pageRange: 'all',
  placement: 'upper_half',
  customOffsetYMm: 20,
  enhancement: 'original',
  idCardMode: 'front_and_back',
  idCardPreset: 'cr80',
  marginMm: 10,
};

export function parsePageRange(rangeStr: string, totalPages: number): number[] {
  const safeTotal = Math.max(1, totalPages);
  const cleaned = (rangeStr || '').trim().toLowerCase();
  if (!cleaned || cleaned === 'all') {
    return Array.from({ length: safeTotal }, (_, i) => i + 1);
  }
  const pages = new Set<number>();
  for (const part of cleaned.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.includes('-')) {
      const [startRaw, endRaw] = trimmed.split('-');
      const start = Math.max(1, parseInt(startRaw, 10) || 1);
      const end = Math.min(safeTotal, parseInt(endRaw, 10) || safeTotal);
      for (let p = Math.min(start, end); p <= Math.max(start, end); p++) {
        if (p >= 1 && p <= safeTotal) pages.add(p);
      }
    } else {
      const num = parseInt(trimmed, 10);
      if (!Number.isNaN(num) && num >= 1 && num <= safeTotal) {
        pages.add(num);
      }
    }
  }
  const sorted = Array.from(pages).sort((a, b) => a - b);
  return sorted.length > 0 ? sorted : [1];
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizePcId(input: string): string {
  return String(input || '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
}

export function isValidPcId(input: string): boolean {
  const cleaned = sanitizePcId(input);
  return cleaned.length >= 2 && cleaned.length <= 24;
}
