import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

function resolveProjectId(): string {
  const fromEnv = (process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || '').trim();
  if (fromEnv && fromEnv !== 'remixed-project-id') {
    return fromEnv;
  }
  const fromFile = (firebaseConfig?.projectId || '').trim();
  if (fromFile && fromFile !== 'remixed-project-id') {
    return fromFile;
  }
  return '';
}

const resolvedProjectId = resolveProjectId();

let adminApp: App | null = null;

if (resolvedProjectId) {
  adminApp = getApps().length
    ? getApp()
    : initializeApp({
        projectId: resolvedProjectId,
      });
}

export function getFirebaseProjectId(): string {
  return resolvedProjectId;
}

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(adminApp && resolvedProjectId);
}

/**
 * Firebase Auth instance used strictly for RS256 ID token signature & audience
 * verification via `verifyIdToken(token)` (no IAM permissions or service account
 * keys are required for ID token verification).
 */
export const adminAuth: Auth | null = adminApp ? getAuth(adminApp) : null;
