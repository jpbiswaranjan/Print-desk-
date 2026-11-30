import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull, lt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  pcStations,
  stationJobFiles,
  stationPrintJobs,
  type PrintSettingsData,
} from '../db/schema.ts';
import {
  sanitizePcId,
  type JobFileRecord,
  type JobSource,
  type JobStatus,
  type JobType,
  type PcStationConfig,
  type PcStationSummary,
  type PrintJobRecord,
} from '../shared/types.ts';
import { deletePrivateTempFile } from './storage.ts';

const HEARTBEAT_TTL_MS = 25 * 1000;

export function generatePermanentUploadCode(): string {
  return crypto.randomBytes(12).toString('base64url');
}

function isHeartbeatFresh(lastHeartbeatAt: Date | null): boolean {
  if (!lastHeartbeatAt) return false;
  return Date.now() - lastHeartbeatAt.getTime() <= HEARTBEAT_TTL_MS;
}

function mapStation(
  row: typeof pcStations.$inferSelect,
  liveSocketConnected: boolean
): PcStationConfig {
  return {
    pcId: row.pcId,
    shopName: row.shopName,
    displayName: row.displayName,
    uploadCode: row.uploadCode,
    uploadsEnabled: row.uploadsEnabled,
    bwPrinter: row.bwPrinter || '',
    colorPrinter: row.colorPrinter || '',
    samePrinter: row.samePrinter,
    uploadLimitMb: row.uploadLimitMb,
    autoPrint: row.autoPrint,
    autoClearMinutes: row.autoClearMinutes,
    theme: row.theme === 'light' ? 'light' : 'dark',
    lastHeartbeatAt: row.lastHeartbeatAt ? row.lastHeartbeatAt.toISOString() : null,
    isOnline: liveSocketConnected || isHeartbeatFresh(row.lastHeartbeatAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapFile(row: typeof stationJobFiles.$inferSelect): JobFileRecord {
  return {
    fileId: row.fileId,
    jobId: row.jobId,
    originalFilename: row.originalFilename,
    fileType: row.fileType,
    fileSize: row.fileSize,
    slot: (row.slot as 'front' | 'back' | 'file') || 'file',
    pageCount: row.pageCount,
    rotation: row.rotation,
    uploadedAt: row.uploadedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  };
}

function mapJob(
  row: typeof stationPrintJobs.$inferSelect,
  files: Array<typeof stationJobFiles.$inferSelect>
): PrintJobRecord {
  return {
    jobId: row.jobId,
    pcId: row.pcId,
    source: (row.source as JobSource) || 'cloud',
    clientRequestId: row.clientRequestId,
    customerName: row.customerName,
    jobName: row.jobName,
    jobType: (row.jobType as JobType) || 'document',
    printSettings: row.printSettings,
    status: (row.status as JobStatus) || 'pending_review',
    errorMessage: row.errorMessage,
    assignedPrinter: row.assignedPrinter,
    fileCount: row.fileCount,
    createdAt: row.createdAt.toISOString(),
    submittedAt: row.submittedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    files: files.map(mapFile),
  };
}

export async function getStationById(
  rawPcId: string,
  liveSocketConnected: boolean
): Promise<PcStationConfig | null> {
  const pcId = sanitizePcId(rawPcId);
  if (!pcId || pcId.length < 2) return null;
  try {
    const existing = await db
      .select()
      .from(pcStations)
      .where(eq(pcStations.pcId, pcId))
      .limit(1);

    if (!existing[0]) {
      return null;
    }
    return mapStation(existing[0], liveSocketConnected);
  } catch (error) {
    console.error('Database query failed in getStationById:', error);
    throw new Error('Failed to load PC station configuration.', { cause: error });
  }
}

export async function registerStation(params: {
  pcId: string;
  displayName?: string;
  shopName?: string;
  liveSocketConnected: boolean;
}): Promise<{ created: boolean; station: PcStationConfig }> {
  const pcId = sanitizePcId(params.pcId);
  if (!pcId || pcId.length < 2) {
    throw new Error('PC ID must contain at least 2 letters or numbers.');
  }

  try {
    const existing = await db
      .select()
      .from(pcStations)
      .where(eq(pcStations.pcId, pcId))
      .limit(1);

    if (existing[0]) {
      return {
        created: false,
        station: mapStation(existing[0], params.liveSocketConnected),
      };
    }

    const cleanLabel = (params.displayName || `${pcId} Counter PC`).trim().slice(0, 60);
    const cleanShop = (params.shopName || 'PrintDesk Cyber Café').trim().slice(0, 80);

    const inserted = await db
      .insert(pcStations)
      .values({
        pcId,
        displayName: cleanLabel || `${pcId} Counter PC`,
        shopName: cleanShop || 'PrintDesk Cyber Café',
        uploadCode: generatePermanentUploadCode(),
        uploadsEnabled: true,
        bwPrinter: '',
        colorPrinter: '',
        samePrinter: false,
        uploadLimitMb: 25,
        autoPrint: false,
        autoClearMinutes: 30,
        theme: 'dark',
      })
      .onConflictDoNothing({ target: pcStations.pcId })
      .returning();

    if (inserted[0]) {
      return {
        created: true,
        station: mapStation(inserted[0], params.liveSocketConnected),
      };
    }

    const retry = await db
      .select()
      .from(pcStations)
      .where(eq(pcStations.pcId, pcId))
      .limit(1);

    if (!retry[0]) throw new Error('Unable to register PC station.');
    return {
      created: false,
      station: mapStation(retry[0], params.liveSocketConnected),
    };
  } catch (error) {
    console.error('Database query failed in registerStation:', error);
    throw new Error('Failed to register PC station.', { cause: error });
  }
}

export async function listStationsSummary(
  isSocketOnline: (pcId: string) => boolean
): Promise<PcStationSummary[]> {
  try {
    const rows = await db.select().from(pcStations).orderBy(pcStations.pcId);
    const activeJobs = await db
      .select({ pcId: stationPrintJobs.pcId, status: stationPrintJobs.status })
      .from(stationPrintJobs)
      .where(inArray(stationPrintJobs.status, ['receiving', 'pending_review', 'printing']));

    const countMap = new Map<string, number>();
    for (const j of activeJobs) {
      countMap.set(j.pcId, (countMap.get(j.pcId) || 0) + 1);
    }

    return rows.map((row) => ({
      pcId: row.pcId,
      displayName: row.displayName,
      shopName: row.shopName,
      isOnline: isSocketOnline(row.pcId) || isHeartbeatFresh(row.lastHeartbeatAt),
      uploadsEnabled: row.uploadsEnabled,
      pendingJobs: countMap.get(row.pcId) || 0,
    }));
  } catch (error) {
    console.error('Database query failed in listStationsSummary:', error);
    throw new Error('Failed to load PC station list.', { cause: error });
  }
}

export async function recordStationHeartbeat(pcId: string, online: boolean): Promise<void> {
  try {
    const safeId = sanitizePcId(pcId);
    if (!safeId || safeId.length < 2) return;
    await db
      .update(pcStations)
      .set({
        lastHeartbeatAt: online ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(pcStations.pcId, safeId));
  } catch (error) {
    console.error('Failed to record station heartbeat:', error);
  }
}

export async function updateStationSettings(
  rawPcId: string,
  liveSocketConnected: boolean,
  patch: Partial<{
    shopName: string;
    displayName: string;
    uploadsEnabled: boolean;
    bwPrinter: string;
    colorPrinter: string;
    samePrinter: boolean;
    uploadLimitMb: number;
    autoPrint: boolean;
    autoClearMinutes: number;
    theme: 'dark' | 'light';
  }>
): Promise<PcStationConfig | null> {
  const pcId = sanitizePcId(rawPcId);
  try {
    const updateFields: Record<string, unknown> = { updatedAt: new Date() };
    if (typeof patch.shopName === 'string' && patch.shopName.trim()) {
      updateFields.shopName = patch.shopName.trim().slice(0, 80);
    }
    if (typeof patch.displayName === 'string' && patch.displayName.trim()) {
      updateFields.displayName = patch.displayName.trim().slice(0, 60);
    }
    if (typeof patch.uploadsEnabled === 'boolean') {
      updateFields.uploadsEnabled = patch.uploadsEnabled;
    }
    if (typeof patch.bwPrinter === 'string') {
      updateFields.bwPrinter = patch.bwPrinter.slice(0, 160);
    }
    if (typeof patch.colorPrinter === 'string') {
      updateFields.colorPrinter = patch.colorPrinter.slice(0, 160);
    }
    if (typeof patch.samePrinter === 'boolean') {
      updateFields.samePrinter = patch.samePrinter;
    }
    if (typeof patch.uploadLimitMb === 'number') {
      updateFields.uploadLimitMb = Math.max(1, Math.min(100, Math.round(patch.uploadLimitMb)));
    }
    if (typeof patch.autoPrint === 'boolean') {
      updateFields.autoPrint = patch.autoPrint;
    }
    if (typeof patch.autoClearMinutes === 'number') {
      updateFields.autoClearMinutes = Math.max(
        5,
        Math.min(1440, Math.round(patch.autoClearMinutes))
      );
    }
    if (patch.theme === 'dark' || patch.theme === 'light') {
      updateFields.theme = patch.theme;
    }

    const updated = await db
      .update(pcStations)
      .set(updateFields)
      .where(eq(pcStations.pcId, pcId))
      .returning();

    return updated[0] ? mapStation(updated[0], liveSocketConnected) : null;
  } catch (error) {
    console.error('Database query failed in updateStationSettings:', error);
    throw new Error('Failed to save station settings.', { cause: error });
  }
}

export async function rotatePermanentUploadCode(
  rawPcId: string,
  liveSocketConnected: boolean
): Promise<PcStationConfig | null> {
  const pcId = sanitizePcId(rawPcId);
  try {
    const updated = await db
      .update(pcStations)
      .set({
        uploadCode: generatePermanentUploadCode(),
        updatedAt: new Date(),
      })
      .where(eq(pcStations.pcId, pcId))
      .returning();
    return updated[0] ? mapStation(updated[0], liveSocketConnected) : null;
  } catch (error) {
    console.error('Database query failed in rotatePermanentUploadCode:', error);
    throw new Error('Failed to rotate upload link.', { cause: error });
  }
}

export async function validatePublicStationAccess(
  rawPcId: string,
  uploadCode: string,
  liveSocketConnected: boolean
): Promise<{
  found: boolean;
  available: boolean;
  cause: 'none' | 'invalid_link' | 'pc_offline' | 'service_paused';
  station?: PcStationConfig;
}> {
  const pcId = sanitizePcId(rawPcId);
  if (!pcId || !uploadCode) {
    return { found: false, available: false, cause: 'invalid_link' };
  }
  try {
    const rows = await db
      .select()
      .from(pcStations)
      .where(and(eq(pcStations.pcId, pcId), eq(pcStations.uploadCode, uploadCode)))
      .limit(1);

    if (!rows[0]) {
      return { found: false, available: false, cause: 'invalid_link' };
    }

    const station = mapStation(rows[0], liveSocketConnected);
    if (!station.isOnline) {
      return { found: true, available: false, cause: 'pc_offline', station };
    }
    if (!station.uploadsEnabled) {
      return { found: true, available: false, cause: 'service_paused', station };
    }

    return { found: true, available: true, cause: 'none', station };
  } catch (error) {
    console.error('Database query failed in validatePublicStationAccess:', error);
    throw new Error('Cloud backend unavailable.', { cause: error });
  }
}

export async function listStationJobs(rawPcId: string): Promise<PrintJobRecord[]> {
  const pcId = sanitizePcId(rawPcId);
  if (!pcId) return [];
  try {
    const jobs = await db
      .select()
      .from(stationPrintJobs)
      .where(eq(stationPrintJobs.pcId, pcId))
      .orderBy(desc(stationPrintJobs.submittedAt))
      .limit(200);

    if (jobs.length === 0) return [];

    const jobIds = jobs.map((j) => j.jobId);
    const files = await db
      .select()
      .from(stationJobFiles)
      .where(inArray(stationJobFiles.jobId, jobIds));

    const filesByJob = new Map<string, Array<typeof stationJobFiles.$inferSelect>>();
    for (const f of files) {
      const list = filesByJob.get(f.jobId) || [];
      list.push(f);
      filesByJob.set(f.jobId, list);
    }

    return jobs.map((j) => mapJob(j, filesByJob.get(j.jobId) || []));
  } catch (error) {
    console.error('Database query failed in listStationJobs:', error);
    throw new Error('Failed to load print queue.', { cause: error });
  }
}

export async function countPendingJobsForStation(rawPcId: string): Promise<number> {
  const pcId = sanitizePcId(rawPcId);
  const rows = await db
    .select({ jobId: stationPrintJobs.jobId })
    .from(stationPrintJobs)
    .where(
      and(
        eq(stationPrintJobs.pcId, pcId),
        inArray(stationPrintJobs.status, ['receiving', 'pending_review', 'printing'])
      )
    );
  return rows.length;
}

export async function getJobWithFiles(
  rawPcId: string,
  jobId: string
): Promise<PrintJobRecord | null> {
  const pcId = sanitizePcId(rawPcId);
  try {
    const rows = await db
      .select()
      .from(stationPrintJobs)
      .where(and(eq(stationPrintJobs.pcId, pcId), eq(stationPrintJobs.jobId, jobId)))
      .limit(1);

    if (!rows[0]) return null;
    const files = await db
      .select()
      .from(stationJobFiles)
      .where(eq(stationJobFiles.jobId, jobId));

    return mapJob(rows[0], files);
  } catch (error) {
    console.error('Database query failed in getJobWithFiles:', error);
    throw new Error('Failed to load job details.', { cause: error });
  }
}

export async function findJobByClientRequestId(
  rawPcId: string,
  clientRequestId: string
): Promise<PrintJobRecord | null> {
  const pcId = sanitizePcId(rawPcId);
  try {
    const rows = await db
      .select()
      .from(stationPrintJobs)
      .where(
        and(
          eq(stationPrintJobs.pcId, pcId),
          eq(stationPrintJobs.clientRequestId, clientRequestId)
        )
      )
      .limit(1);

    if (!rows[0]) return null;
    const files = await db
      .select()
      .from(stationJobFiles)
      .where(eq(stationJobFiles.jobId, rows[0].jobId));
    return mapJob(rows[0], files);
  } catch (error) {
    console.error('Database query failed in findJobByClientRequestId:', error);
    throw new Error('Failed to verify duplicate request.', { cause: error });
  }
}

export async function createPrintJobRecord(params: {
  jobId: string;
  pcId: string;
  source: JobSource;
  clientRequestId?: string | null;
  customerName?: string | null;
  jobName?: string | null;
  jobType: JobType;
  printSettings: PrintSettingsData;
  files: Array<{
    fileId: string;
    storagePath: string;
    originalFilename: string;
    fileType: string;
    fileSize: number;
    slot: 'front' | 'back' | 'file';
    pageCount: number;
    rotation: number;
    expiresAt: Date;
  }>;
}): Promise<PrintJobRecord> {
  const pcId = sanitizePcId(params.pcId);
  try {
    const insertedJob = await db
      .insert(stationPrintJobs)
      .values({
        jobId: params.jobId,
        pcId,
        source: params.source,
        clientRequestId: params.clientRequestId || null,
        customerName: params.customerName?.trim().slice(0, 80) || null,
        jobName: params.jobName?.trim().slice(0, 100) || null,
        jobType: params.jobType,
        printSettings: params.printSettings,
        status: 'pending_review',
        fileCount: params.files.length,
        submittedAt: new Date(),
      })
      .returning();

    const insertedFiles: Array<typeof stationJobFiles.$inferSelect> = [];
    for (const file of params.files) {
      const fRows = await db
        .insert(stationJobFiles)
        .values({
          fileId: file.fileId,
          jobId: params.jobId,
          storagePath: file.storagePath,
          originalFilename: file.originalFilename,
          fileType: file.fileType,
          fileSize: file.fileSize,
          slot: file.slot,
          pageCount: Math.max(1, file.pageCount),
          rotation: file.rotation % 360,
          expiresAt: file.expiresAt,
        })
        .returning();
      if (fRows[0]) insertedFiles.push(fRows[0]);
    }

    return mapJob(insertedJob[0], insertedFiles);
  } catch (error) {
    console.error('Database query failed in createPrintJobRecord:', error);
    throw new Error('Failed to create print job record.', { cause: error });
  }
}

export async function updatePrintJobState(
  rawPcId: string,
  jobId: string,
  patch: {
    status?: JobStatus;
    errorMessage?: string | null;
    assignedPrinter?: string | null;
    printSettings?: PrintSettingsData;
  }
): Promise<PrintJobRecord | null> {
  const pcId = sanitizePcId(rawPcId);
  try {
    const updateValues: Record<string, unknown> = {};
    if (patch.status) {
      updateValues.status = patch.status;
      if (patch.status === 'completed' || patch.status === 'failed' || patch.status === 'cancelled') {
        updateValues.completedAt = new Date();
      }
      if (patch.status === 'completed') {
        updateValues.errorMessage = null;
      }
    }
    if (patch.errorMessage !== undefined) {
      updateValues.errorMessage = patch.errorMessage;
    }
    if (patch.assignedPrinter !== undefined) {
      updateValues.assignedPrinter = patch.assignedPrinter;
    }
    if (patch.printSettings) {
      updateValues.printSettings = patch.printSettings;
    }

    const updated = await db
      .update(stationPrintJobs)
      .set(updateValues)
      .where(and(eq(stationPrintJobs.pcId, pcId), eq(stationPrintJobs.jobId, jobId)))
      .returning();

    if (!updated[0]) return null;
    const files = await db
      .select()
      .from(stationJobFiles)
      .where(eq(stationJobFiles.jobId, jobId));

    return mapJob(updated[0], files);
  } catch (error) {
    console.error('Database query failed in updatePrintJobState:', error);
    throw new Error('Failed to update print job status.', { cause: error });
  }
}

export async function getPrivateFileRecord(
  rawPcId: string,
  jobId: string,
  fileId: string
): Promise<(typeof stationJobFiles.$inferSelect) | null> {
  const pcId = sanitizePcId(rawPcId);
  try {
    const jobRows = await db
      .select()
      .from(stationPrintJobs)
      .where(and(eq(stationPrintJobs.pcId, pcId), eq(stationPrintJobs.jobId, jobId)))
      .limit(1);

    if (!jobRows[0]) return null;

    const fileRows = await db
      .select()
      .from(stationJobFiles)
      .where(and(eq(stationJobFiles.jobId, jobId), eq(stationJobFiles.fileId, fileId)))
      .limit(1);

    return fileRows[0] || null;
  } catch (error) {
    console.error('Database query failed in getPrivateFileRecord:', error);
    throw new Error('Failed to locate temporary file.', { cause: error });
  }
}

export async function wipeFilesForJobs(jobIds: string[]): Promise<{
  deletedCount: number;
  failedCount: number;
  errors: string[];
}> {
  if (jobIds.length === 0) {
    return { deletedCount: 0, failedCount: 0, errors: [] };
  }
  try {
    const files = await db
      .select()
      .from(stationJobFiles)
      .where(and(inArray(stationJobFiles.jobId, jobIds), isNull(stationJobFiles.deletedAt)));

    let deletedCount = 0;
    let failedCount = 0;
    const errors: string[] = [];

    for (const file of files) {
      const result = await deletePrivateTempFile(file.storagePath);
      if (result.deleted) {
        await db
          .update(stationJobFiles)
          .set({ deletedAt: new Date() })
          .where(eq(stationJobFiles.fileId, file.fileId));
        deletedCount++;
      } else {
        failedCount++;
        errors.push(`${file.originalFilename}: ${result.error || 'Delete failed'}`);
      }
    }

    return { deletedCount, failedCount, errors };
  } catch (error) {
    console.error('Database query failed in wipeFilesForJobs:', error);
    throw new Error('Failed while cleaning temporary files.', { cause: error });
  }
}

export async function deleteJobAndFiles(
  rawPcId: string,
  jobId: string
): Promise<{ deleted: boolean; error?: string }> {
  const pcId = sanitizePcId(rawPcId);
  try {
    const job = await getJobWithFiles(pcId, jobId);
    if (!job) return { deleted: false, error: 'Job not found.' };

    const wipeResult = await wipeFilesForJobs([jobId]);
    if (wipeResult.failedCount > 0) {
      return {
        deleted: false,
        error: `Could not delete temporary storage files: ${wipeResult.errors.join('; ')}`,
      };
    }

    await db
      .delete(stationPrintJobs)
      .where(and(eq(stationPrintJobs.pcId, pcId), eq(stationPrintJobs.jobId, jobId)));

    return { deleted: true };
  } catch (error) {
    console.error('Database query failed in deleteJobAndFiles:', error);
    throw new Error('Failed to remove print job.', { cause: error });
  }
}

export async function clearCompletedStationJobs(rawPcId: string): Promise<{
  clearedJobs: number;
  deletedFiles: number;
  failedFiles: number;
  errors: string[];
}> {
  const pcId = sanitizePcId(rawPcId);
  try {
    const historyJobs = await db
      .select()
      .from(stationPrintJobs)
      .where(
        and(
          eq(stationPrintJobs.pcId, pcId),
          inArray(stationPrintJobs.status, ['completed', 'failed', 'cancelled'])
        )
      );

    if (historyJobs.length === 0) {
      return { clearedJobs: 0, deletedFiles: 0, failedFiles: 0, errors: [] };
    }

    const ids = historyJobs.map((j) => j.jobId);
    const wipe = await wipeFilesForJobs(ids);

    if (wipe.failedCount > 0) {
      return {
        clearedJobs: 0,
        deletedFiles: wipe.deletedCount,
        failedFiles: wipe.failedCount,
        errors: wipe.errors,
      };
    }

    await db
      .delete(stationPrintJobs)
      .where(and(eq(stationPrintJobs.pcId, pcId), inArray(stationPrintJobs.jobId, ids)));

    return {
      clearedJobs: ids.length,
      deletedFiles: wipe.deletedCount,
      failedFiles: 0,
      errors: [],
    };
  } catch (error) {
    console.error('Database query failed in clearCompletedStationJobs:', error);
    throw new Error('Failed to clear printing history.', { cause: error });
  }
}

// Wipes ALL temporary uploaded document files on disk for this PC while STRICTLY preserving
// permanent pcId, permanent uploadCode QR, and Printing History metadata (completed/failed/cancelled)!
export async function clearAllStationDocuments(rawPcId: string): Promise<{
  clearedJobs: number;
  deletedFiles: number;
  failedFiles: number;
  errors: string[];
}> {
  const pcId = sanitizePcId(rawPcId);
  try {
    const allJobs = await db
      .select()
      .from(stationPrintJobs)
      .where(eq(stationPrintJobs.pcId, pcId));

    if (allJobs.length === 0) {
      return { clearedJobs: 0, deletedFiles: 0, failedFiles: 0, errors: [] };
    }

    const allIds = allJobs.map((j) => j.jobId);
    const wipe = await wipeFilesForJobs(allIds);

    if (wipe.failedCount > 0) {
      return {
        clearedJobs: 0,
        deletedFiles: wipe.deletedCount,
        failedFiles: wipe.failedCount,
        errors: wipe.errors,
      };
    }

    // Remove only active/unprinted queue jobs whose files were cleared; retain Printing History metadata
    const activeIds = allJobs
      .filter((j) => j.status === 'receiving' || j.status === 'pending_review' || j.status === 'printing')
      .map((j) => j.jobId);

    if (activeIds.length > 0) {
      await db
        .delete(stationPrintJobs)
        .where(and(eq(stationPrintJobs.pcId, pcId), inArray(stationPrintJobs.jobId, activeIds)));
    }

    return {
      clearedJobs: activeIds.length,
      deletedFiles: wipe.deletedCount,
      failedFiles: 0,
      errors: [],
    };
  } catch (error) {
    console.error('Database query failed in clearAllStationDocuments:', error);
    throw new Error('Failed to wipe temporary station documents.', { cause: error });
  }
}

export async function runExpiredFileCleanup(): Promise<{
  expiredDeleted: number;
  expiredFailed: number;
}> {
  try {
    const now = new Date();
    const expired = await db
      .select()
      .from(stationJobFiles)
      .where(and(isNull(stationJobFiles.deletedAt), lt(stationJobFiles.expiresAt, now)))
      .limit(100);

    let expiredDeleted = 0;
    let expiredFailed = 0;

    for (const file of expired) {
      const res = await deletePrivateTempFile(file.storagePath);
      if (res.deleted) {
        await db
          .update(stationJobFiles)
          .set({ deletedAt: new Date() })
          .where(eq(stationJobFiles.fileId, file.fileId));
        expiredDeleted++;
      } else {
        expiredFailed++;
      }
    }

    return { expiredDeleted, expiredFailed };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes('terminating connection due to administrator command')) {
      console.warn('Expired cleanup sweep skipped:', message);
    }
    return { expiredDeleted: 0, expiredFailed: 0 };
  }
}

export async function listAllRecentJobs(limit = 50): Promise<PrintJobRecord[]> {
  const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
  try {
    const jobRows = await db
      .select()
      .from(stationPrintJobs)
      .orderBy(desc(stationPrintJobs.submittedAt))
      .limit(safeLimit);

    if (jobRows.length === 0) return [];
    const jobIds = jobRows.map((j) => j.jobId);
    const fileRows = await db
      .select()
      .from(stationJobFiles)
      .where(inArray(stationJobFiles.jobId, jobIds));

    const filesByJob = new Map<string, Array<typeof stationJobFiles.$inferSelect>>();
    for (const file of fileRows) {
      const list = filesByJob.get(file.jobId) || [];
      list.push(file);
      filesByJob.set(file.jobId, list);
    }

    return jobRows.map((row) => mapJob(row, filesByJob.get(row.jobId) || []));
  } catch (error) {
    console.error('Database query failed in listAllRecentJobs:', error);
    throw new Error('Failed to load cross-station print jobs.', { cause: error });
  }
}

export async function getAdminSystemCounts(): Promise<{
  totalJobs: number;
  pendingJobs: number;
  completedJobs: number;
  failedJobs: number;
  activeTempFiles: number;
}> {
  try {
    const [allJobs, activeFiles] = await Promise.all([
      db.select({ status: stationPrintJobs.status }).from(stationPrintJobs),
      db
        .select({ fileId: stationJobFiles.fileId })
        .from(stationJobFiles)
        .where(isNull(stationJobFiles.deletedAt)),
    ]);

    let pendingJobs = 0;
    let completedJobs = 0;
    let failedJobs = 0;

    for (const j of allJobs) {
      if (j.status === 'receiving' || j.status === 'pending_review' || j.status === 'printing') {
        pendingJobs += 1;
      } else if (j.status === 'completed') {
        completedJobs += 1;
      } else if (j.status === 'failed' || j.status === 'cancelled') {
        failedJobs += 1;
      }
    }

    return {
      totalJobs: allJobs.length,
      pendingJobs,
      completedJobs,
      failedJobs,
      activeTempFiles: activeFiles.length,
    };
  } catch (error) {
    console.error('Database query failed in getAdminSystemCounts:', error);
    throw new Error('Failed to compute system metrics.', { cause: error });
  }
}

export async function deleteStationById(rawPcId: string): Promise<{
  deleted: boolean;
  deletedFiles: number;
  error?: string;
}> {
  const pcId = sanitizePcId(rawPcId);
  if (!pcId || pcId.length < 2) {
    return { deleted: false, deletedFiles: 0, error: 'Invalid PC station ID.' };
  }
  try {
    const existing = await db
      .select({ pcId: pcStations.pcId })
      .from(pcStations)
      .where(eq(pcStations.pcId, pcId))
      .limit(1);

    if (!existing[0]) {
      return { deleted: false, deletedFiles: 0, error: 'Station not found.' };
    }

    const jobs = await db
      .select({ jobId: stationPrintJobs.jobId })
      .from(stationPrintJobs)
      .where(eq(stationPrintJobs.pcId, pcId));

    let deletedFiles = 0;
    if (jobs.length > 0) {
      const wipe = await wipeFilesForJobs(jobs.map((j) => j.jobId));
      deletedFiles = wipe.deletedCount;
    }

    await db.delete(pcStations).where(eq(pcStations.pcId, pcId));
    return { deleted: true, deletedFiles };
  } catch (error) {
    console.error('Database query failed in deleteStationById:', error);
    throw new Error('Failed to delete counter station.', { cause: error });
  }
}

