import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/users.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  isAdmin?: boolean;
}

const DEFAULT_OWNER_ADMIN_EMAIL = 'jpbiswaranjan04@gmail.com';

function getAllowedAdminEmails(): Set<string> {
  const configured = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);

  if (configured.length > 0) {
    return new Set(configured);
  }
  return new Set([DEFAULT_OWNER_ADMIN_EMAIL]);
}

export function isAuthorizedAdminToken(decoded: DecodedIdToken): boolean {
  if (!decoded.email || decoded.email_verified !== true) {
    return false;
  }
  return getAllowedAdminEmails().has(decoded.email.trim().toLowerCase());
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  return token || null;
}

export async function verifyAdminIdentity(token: string): Promise<{
  decoded: DecodedIdToken;
  isAdmin: boolean;
}> {
  const decoded = await adminAuth.verifyIdToken(token);
  const isAdmin = isAuthorizedAdminToken(decoded);
  return { decoded, isAdmin };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    await getOrCreateUser(
      decodedToken.uid,
      decodedToken.email || `${decodedToken.uid}@operator.local`,
      decodedToken.name
    );
    next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
};

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Administrator authentication required.' });
  }

  try {
    const { decoded, isAdmin } = await verifyAdminIdentity(token);
    req.user = decoded;
    if (!isAdmin) {
      return res.status(403).json({
        error: 'Access denied. Your signed-in account does not have administrator privileges.',
      });
    }
    req.isAdmin = true;
    await getOrCreateUser(
      decoded.uid,
      decoded.email || `${decoded.uid}@admin.local`,
      decoded.name
    );
    return next();
  } catch (error) {
    console.error('Admin verification failed:', error);
    return res.status(401).json({
      error: 'Administrator session expired or invalid. Please sign in again.',
    });
  }
};
