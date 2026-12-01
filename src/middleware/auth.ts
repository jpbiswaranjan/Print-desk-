import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth, isFirebaseAdminConfigured } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/users.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  isAdmin?: boolean;
}

export type AdminAuthCode =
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

export interface AdminAllowlistConfig {
  allowedUids: Set<string>;
  allowedEmails: Set<string>;
  hasAllowlist: boolean;
}

function parseEnvCsv(raw: string | undefined): string[] {
  return (raw || '')
    .split(',')
    .map((entry) => entry.trim().replace(/^["']+|["']+$/g, '').trim())
    .filter(Boolean);
}

export function getAdminAllowlistConfig(): AdminAllowlistConfig {
  const allowedUids = new Set(parseEnvCsv(process.env.ADMIN_UIDS));
  const allowedEmails = new Set(
    parseEnvCsv(process.env.ADMIN_EMAILS).map((entry) => entry.toLowerCase())
  );

  return {
    allowedUids,
    allowedEmails,
    hasAllowlist: allowedUids.size > 0 || allowedEmails.size > 0,
  };
}

/**
 * Evaluates a server-verified Firebase ID token against secure server-side
 * authorization policy:
 *  1. Trusted Firebase UID allowlist (`ADMIN_UIDS`) — preferred primary identifier
 *  2. Verified email allowlist (`ADMIN_EMAILS`, requires `email_verified === true`)
 *  3. Server-minted Firebase custom claim (`admin === true`)
 *
 * Never grants access automatically to regular authenticated users, and never
 * relies on hardcoded emails or client-supplied role flags.
 */
export function evaluateAdminAuthorization(decoded: DecodedIdToken): {
  isAdmin: boolean;
  code: 'AUTHORIZED' | 'NOT_AUTHORIZED' | 'EMAIL_NOT_VERIFIED' | 'ADMIN_CONFIG_MISSING';
  authMethod?: 'uid' | 'email' | 'custom_claim';
  message?: string;
} {
  const { allowedUids, allowedEmails, hasAllowlist } = getAdminAllowlistConfig();

  // 1. Trusted server-side Firebase UID allowlist
  if (decoded.uid && allowedUids.has(decoded.uid.trim())) {
    return { isAdmin: true, code: 'AUTHORIZED', authMethod: 'uid' };
  }

  // 2. Trusted server-minted Firebase custom claim
  if (decoded.admin === true) {
    return { isAdmin: true, code: 'AUTHORIZED', authMethod: 'custom_claim' };
  }

  // 3. No server-side allowlist configured at all
  if (!hasAllowlist) {
    return {
      isAdmin: false,
      code: 'ADMIN_CONFIG_MISSING',
      message: 'Administrator setup is incomplete on the server.',
    };
  }

  // 4. Verified email allowlist check
  const normalizedEmail = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
  if (normalizedEmail && allowedEmails.has(normalizedEmail)) {
    if (decoded.email_verified !== true) {
      return {
        isAdmin: false,
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Your account email must be verified before administrator access can be granted.',
      };
    }
    return { isAdmin: true, code: 'AUTHORIZED', authMethod: 'email' };
  }

  return {
    isAdmin: false,
    code: 'NOT_AUTHORIZED',
    message: 'This account does not have administrator privileges.',
  };
}

export function isAuthorizedAdminToken(decoded: DecodedIdToken): boolean {
  return evaluateAdminAuthorization(decoded).isAdmin;
}

/**
 * Extracts a Firebase ID token from request headers.
 * Checks `X-Firebase-Auth` FIRST because Google Cloud Run / GFE / AI Studio proxies
 * intercept standard `Authorization: Bearer` headers and return HTML 403 errors
 * when given a Firebase Auth JWT instead of a Cloud Run OIDC identity token.
 * Falls back to `Authorization: Bearer <token>` for direct backend API clients.
 */
export function extractAuthToken(req: Request): string | null {
  const customHeader = req.headers['x-firebase-auth'];
  const rawCustom = Array.isArray(customHeader) ? customHeader[0] : customHeader;
  if (typeof rawCustom === 'string' && rawCustom.trim()) {
    const cleaned = rawCustom.trim().replace(/^Bearer\s+/i, '').trim();
    if (cleaned) return cleaned;
  }

  const authHeader = req.headers.authorization;
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (token) return token;
  }

  return null;
}

export const extractBearerToken = extractAuthToken;

export interface TokenVerificationFailure {
  status: 401 | 503;
  code: 'TOKEN_EXPIRED' | 'INVALID_TOKEN' | 'FIREBASE_CONFIG_MISSING' | 'AUTH_SERVICE_UNAVAILABLE';
  error: string;
  retryableWithRefresh: boolean;
}

export function classifyVerifyTokenError(error: unknown): TokenVerificationFailure {
  const errCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const errMessage = error instanceof Error ? error.message : String(error || '');

  if (errCode === 'auth/id-token-expired') {
    return {
      status: 401,
      code: 'TOKEN_EXPIRED',
      error: 'Your sign-in session expired. Refreshing or signing in again is required.',
      retryableWithRefresh: true,
    };
  }

  if (
    errCode === 'auth/argument-error' ||
    errCode === 'auth/invalid-id-token' ||
    errCode === 'auth/id-token-revoked' ||
    errCode === 'auth/user-disabled' ||
    /Firebase ID token/i.test(errMessage) ||
    /Decoding Firebase ID token failed/i.test(errMessage)
  ) {
    return {
      status: 401,
      code: 'INVALID_TOKEN',
      error: 'Session expired or invalid. Please sign in again.',
      retryableWithRefresh: true,
    };
  }

  if (
    errCode === 'app/no-app' ||
    errCode === 'app/invalid-credential' ||
    errCode === 'auth/invalid-project-id' ||
    errCode === 'FIREBASE_CONFIG_MISSING'
  ) {
    return {
      status: 503,
      code: 'FIREBASE_CONFIG_MISSING',
      error: 'Firebase authentication is not properly configured on the server.',
      retryableWithRefresh: false,
    };
  }

  return {
    status: 503,
    code: 'AUTH_SERVICE_UNAVAILABLE',
    error: 'Authentication verification service is temporarily unavailable. Please retry.',
    retryableWithRefresh: false,
  };
}

export type VerifyAdminResult =
  | {
      ok: true;
      decoded: DecodedIdToken;
      isAdmin: true;
      code: 'AUTHORIZED';
      authMethod: 'uid' | 'email' | 'custom_claim';
    }
  | {
      ok: true;
      decoded: DecodedIdToken;
      isAdmin: false;
      code: 'NOT_AUTHORIZED' | 'EMAIL_NOT_VERIFIED' | 'ADMIN_CONFIG_MISSING';
      httpStatus: 403 | 503;
      error: string;
    }
  | {
      ok: false;
      httpStatus: 401 | 503;
      code: 'TOKEN_EXPIRED' | 'INVALID_TOKEN' | 'FIREBASE_CONFIG_MISSING' | 'AUTH_SERVICE_UNAVAILABLE';
      error: string;
      retryableWithRefresh: boolean;
    };

export async function verifyAdminIdentity(token: string): Promise<VerifyAdminResult> {
  if (!isFirebaseAdminConfigured() || !adminAuth) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'FIREBASE_CONFIG_MISSING',
      error: 'Firebase authentication is not properly configured on the server.',
      retryableWithRefresh: false,
    };
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (error) {
    const classified = classifyVerifyTokenError(error);
    console.warn(`[auth] Token verification failed (${classified.code}):`, error instanceof Error ? error.message : error);
    return {
      ok: false,
      httpStatus: classified.status,
      code: classified.code,
      error: classified.error,
      retryableWithRefresh: classified.retryableWithRefresh,
    };
  }

  const evaluation = evaluateAdminAuthorization(decoded);
  if (evaluation.isAdmin && evaluation.authMethod) {
    return {
      ok: true,
      decoded,
      isAdmin: true,
      code: 'AUTHORIZED',
      authMethod: evaluation.authMethod,
    };
  }

  const httpStatus = evaluation.code === 'ADMIN_CONFIG_MISSING' ? 503 : 403;
  return {
    ok: true,
    decoded,
    isAdmin: false,
    code: evaluation.code === 'AUTHORIZED' ? 'NOT_AUTHORIZED' : evaluation.code,
    httpStatus,
    error: evaluation.message || 'This account does not have administrator privileges.',
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const token = extractAuthToken(req);
  if (!token) {
    return res.status(401).json({
      code: 'UNAUTHENTICATED',
      error: 'Authentication required. Please sign in.',
    });
  }

  if (!isFirebaseAdminConfigured() || !adminAuth) {
    return res.status(503).json({
      code: 'FIREBASE_CONFIG_MISSING',
      error: 'Firebase authentication is not properly configured on the server.',
    });
  }

  let decodedToken: DecodedIdToken;
  try {
    decodedToken = await adminAuth.verifyIdToken(token);
  } catch (error) {
    const classified = classifyVerifyTokenError(error);
    return res.status(classified.status).json({
      code: classified.code,
      error: classified.error,
      retryableWithRefresh: classified.retryableWithRefresh,
    });
  }

  req.user = decodedToken;

  try {
    await getOrCreateUser(
      decodedToken.uid,
      decodedToken.email || `${decodedToken.uid}@operator.local`,
      decodedToken.name
    );
  } catch (dbError) {
    console.error('Database sync failed in requireAuth:', dbError);
    return res.status(503).json({
      code: 'BACKEND_UNAVAILABLE',
      error: 'Cloud database is temporarily unavailable. Please retry.',
    });
  }

  return next();
};

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const token = extractAuthToken(req);
  if (!token) {
    return res.status(401).json({
      authenticated: false,
      isAdmin: false,
      code: 'UNAUTHENTICATED',
      error: 'Administrator authentication required.',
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

  req.user = verification.decoded;

  if (!verification.isAdmin) {
    return res.status(verification.httpStatus).json({
      authenticated: true,
      isAdmin: false,
      code: verification.code,
      error: verification.error,
    });
  }

  req.isAdmin = true;

  try {
    await getOrCreateUser(
      verification.decoded.uid,
      verification.decoded.email || `${verification.decoded.uid}@admin.local`,
      verification.decoded.name
    );
  } catch (dbError) {
    console.error('Database sync failed in requireAdmin:', dbError);
    return res.status(503).json({
      authenticated: true,
      isAdmin: true,
      code: 'BACKEND_UNAVAILABLE',
      error: 'Cloud database is temporarily unavailable. Please retry.',
    });
  }

  return next();
};
