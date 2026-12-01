import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

function resolveDefaultTempStorageDir(): string {
  const configured = process.env.TEMP_STORAGE_DIR?.trim();
  if (configured) {
    return path.resolve(process.cwd(), configured);
  }
  if (
    process.platform === 'win32' ||
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.K_SERVICE)
  ) {
    return path.join(os.tmpdir(), 'PrintDesk', 'temp-storage');
  }
  return path.resolve(process.cwd(), '.printdesk_temp_storage');
}

let STORAGE_ROOT = resolveDefaultTempStorageDir();

export const ALLOWED_MIME_TYPES: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export function validateMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (!buffer || buffer.length < 4) return false;
  if (mimeType === 'application/pdf') {
    return buffer.subarray(0, 4).toString('ascii') === '%PDF';
  }
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export function sanitizeFilename(originalName: string): string {
  const base = path.basename(originalName || 'document');
  return base.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || 'document';
}

function assertSafePath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  const rootWithSep = STORAGE_ROOT.endsWith(path.sep)
    ? STORAGE_ROOT
    : STORAGE_ROOT + path.sep;
  if (!resolved.startsWith(rootWithSep)) {
    throw new Error('Blocked unsafe storage path access.');
  }
  return resolved;
}

export async function ensureStorageRoot(): Promise<void> {
  try {
    await fs.mkdir(STORAGE_ROOT, { recursive: true, mode: 0o700 });
  } catch (error: unknown) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'EACCES' || code === 'EROFS' || code === 'EPERM') {
      STORAGE_ROOT = path.join(os.tmpdir(), 'PrintDesk', 'temp-storage');
      await fs.mkdir(STORAGE_ROOT, { recursive: true, mode: 0o700 });
      return;
    }
    throw error;
  }
}

export async function savePrivateTempFile(params: {
  shopId: string;
  jobId: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<{ fileId: string; relativePath: string }> {
  await ensureStorageRoot();

  const ext = ALLOWED_MIME_TYPES[params.mimeType];
  if (!ext) {
    throw new Error(`Unsupported file type: ${params.mimeType}`);
  }
  if (!validateMagicBytes(params.buffer, params.mimeType)) {
    throw new Error('File content does not match its declared type.');
  }

  const safeShop = params.shopId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeJob = params.jobId.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileId = `fil_${crypto.randomBytes(10).toString('hex')}`;
  const relativePath = path.join(safeShop, safeJob, `${fileId}${ext}`);
  const fullPath = assertSafePath(path.join(STORAGE_ROOT, relativePath));

  await fs.mkdir(path.dirname(fullPath), { recursive: true, mode: 0o700 });
  await fs.writeFile(fullPath, params.buffer, { mode: 0o600 });

  return { fileId, relativePath };
}

export async function readPrivateTempFile(relativePath: string): Promise<Buffer> {
  const fullPath = assertSafePath(path.join(STORAGE_ROOT, relativePath));
  return await fs.readFile(fullPath);
}

export async function deletePrivateTempFile(relativePath: string): Promise<{ deleted: boolean; error?: string }> {
  try {
    const fullPath = assertSafePath(path.join(STORAGE_ROOT, relativePath));
    await fs.unlink(fullPath);
    // Attempt to remove empty parent job folder safely (non-fatal)
    try {
      const parentDir = path.dirname(fullPath);
      const entries = await fs.readdir(parentDir);
      if (entries.length === 0 && parentDir !== STORAGE_ROOT) {
        await fs.rmdir(parentDir);
      }
    } catch {
      // Ignore non-empty dir cleanup
    }
    return { deleted: true };
  } catch (error: unknown) {
    const err = error as NodeJS.ErrnoException;
    if (err && err.code === 'ENOENT') {
      return { deleted: true };
    }
    return {
      deleted: false,
      error: err?.message || 'Unable to delete file from temporary storage.',
    };
  }
}
