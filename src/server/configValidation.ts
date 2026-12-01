import firebaseAppletConfig from '../../firebase-applet-config.json' with { type: 'json' };

export type ConfigIssueSeverity = 'error' | 'warning';

export interface BackendConfigIssue {
  severity: ConfigIssueSeverity;
  variable: string;
  message: string;
}

export interface PublicBackendConfigStatus {
  databaseConfigured: boolean;
  firebaseConfigured: boolean;
  adminConfigured: boolean;
  corsStrictMode: boolean;
  configErrorsCount: number;
  configWarningsCount: number;
}

export interface AdminBackendConfigDiagnostics extends PublicBackendConfigStatus {
  adminSource: 'uids' | 'emails' | 'both' | 'none';
  explicitCorsOriginCount: number;
  tempStorageCustom: boolean;
  issues: BackendConfigIssue[];
}

export interface BackendConfigReport {
  ok: boolean;
  publicStatus: PublicBackendConfigStatus;
  adminDiagnostics: AdminBackendConfigDiagnostics;
  issues: BackendConfigIssue[];
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const FIREBASE_UID_PATTERN = /^[A-Za-z0-9:_-]{3,128}$/;
const FIREBASE_PROJECT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,62}$/;

function parseCsvList(raw: string | undefined): string[] {
  return (raw || '')
    .split(',')
    .map((entry) => entry.trim().replace(/^["']+|["']+$/g, '').trim())
    .filter(Boolean);
}

function isValidOriginEntry(entry: string): { valid: boolean; hasExtraPath: boolean } {
  if (entry === 'app://printdesk') {
    return { valid: true, hasExtraPath: false };
  }
  if (!/^https?:\/\//i.test(entry)) {
    return { valid: false, hasExtraPath: false };
  }
  try {
    const parsed = new URL(entry);
    const hasExtraPath =
      (parsed.pathname !== '/' && parsed.pathname !== '') ||
      parsed.search.length > 0 ||
      parsed.hash.length > 0;
    return { valid: Boolean(parsed.host), hasExtraPath };
  } catch {
    return { valid: false, hasExtraPath: false };
  }
}

/**
 * Validates backend runtime environment configuration without ever exposing
 * secret values, passwords, database hosts, admin UIDs, or admin emails.
 */
export function validateBackendConfig(
  env: Record<string, string | undefined> = process.env,
  appletConfig: { projectId?: string } = firebaseAppletConfig
): BackendConfigReport {
  const issues: BackendConfigIssue[] = [];

  // 1. Server Port
  const rawPort = env.PORT?.trim();
  if (rawPort) {
    const parsedPort = Number(rawPort);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      issues.push({
        severity: 'warning',
        variable: 'PORT',
        message: 'PORT must be an integer between 1 and 65535; falling back to 3000.',
      });
    }
  }

  // 2. Cloud SQL PostgreSQL (runtime required)
  const requiredDbVars = ['SQL_HOST', 'SQL_DB_NAME', 'SQL_USER', 'SQL_PASSWORD'] as const;
  const missingDbVars: string[] = [];
  for (const key of requiredDbVars) {
    if (!env[key]?.trim()) {
      missingDbVars.push(key);
      issues.push({
        severity: 'error',
        variable: key,
        message: `${key} is missing. Cloud SQL database operations will fail until configured.`,
      });
    }
  }
  const databaseConfigured = missingDbVars.length === 0;

  // Drizzle migration credentials (optional at runtime, noted if one is set without the other)
  const hasAdminUser = Boolean(env.SQL_ADMIN_USER?.trim());
  const hasAdminPassword = Boolean(env.SQL_ADMIN_PASSWORD?.trim());
  if (hasAdminUser !== hasAdminPassword) {
    issues.push({
      severity: 'warning',
      variable: hasAdminUser ? 'SQL_ADMIN_PASSWORD' : 'SQL_ADMIN_USER',
      message:
        'Only one of SQL_ADMIN_USER / SQL_ADMIN_PASSWORD is set. Both are required when running Drizzle schema migrations.',
    });
  }

  // 3. Firebase Admin Project ID
  const envProjectId = (env.FIREBASE_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || '').trim();
  const fileProjectId = (appletConfig?.projectId || '').trim();
  const resolvedProjectId =
    envProjectId || (fileProjectId && fileProjectId !== 'remixed-project-id' ? fileProjectId : '');

  let firebaseConfigured = Boolean(resolvedProjectId);
  if (!resolvedProjectId) {
    issues.push({
      severity: 'error',
      variable: 'FIREBASE_PROJECT_ID',
      message:
        'Firebase project ID is missing or placeholder. Set FIREBASE_PROJECT_ID on Cloud Run or update firebase-applet-config.json.',
    });
  } else if (!FIREBASE_PROJECT_ID_PATTERN.test(resolvedProjectId)) {
    firebaseConfigured = false;
    issues.push({
      severity: 'error',
      variable: 'FIREBASE_PROJECT_ID',
      message:
        'Firebase project ID format is invalid. Expected lowercase letters, digits, and hyphens.',
    });
  }

  // 4. Administrator Allowlist (ADMIN_UIDS preferred, ADMIN_EMAILS secondary)
  const uidEntries = parseCsvList(env.ADMIN_UIDS);
  const validUids = uidEntries.filter((uid) => FIREBASE_UID_PATTERN.test(uid));
  const invalidUidCount = uidEntries.length - validUids.length;
  if (invalidUidCount > 0) {
    issues.push({
      severity: 'warning',
      variable: 'ADMIN_UIDS',
      message: `${invalidUidCount} entry(ies) in ADMIN_UIDS appear malformed. Use comma-separated Firebase Auth UIDs without spaces or quotes.`,
    });
  }

  const emailEntries = parseCsvList(env.ADMIN_EMAILS);
  const validEmails = emailEntries.filter((email) => EMAIL_PATTERN.test(email));
  const invalidEmailCount = emailEntries.length - validEmails.length;
  if (invalidEmailCount > 0) {
    issues.push({
      severity: 'warning',
      variable: 'ADMIN_EMAILS',
      message: `${invalidEmailCount} entry(ies) in ADMIN_EMAILS are not valid email addresses. Use comma-separated verified email addresses.`,
    });
  }

  const hasValidUids = validUids.length > 0;
  const hasValidEmails = validEmails.length > 0;
  const adminConfigured = hasValidUids || hasValidEmails;
  const adminSource: AdminBackendConfigDiagnostics['adminSource'] =
    hasValidUids && hasValidEmails
      ? 'both'
      : hasValidUids
        ? 'uids'
        : hasValidEmails
          ? 'emails'
          : 'none';

  if (!adminConfigured) {
    issues.push({
      severity: 'warning',
      variable: 'ADMIN_UIDS / ADMIN_EMAILS',
      message:
        'No administrator allowlist is configured. /admin endpoints will return HTTP 503 (ADMIN_CONFIG_MISSING) until ADMIN_UIDS or ADMIN_EMAILS is set on the backend.',
    });
  }

  // 5. CORS Origins Validation
  const corsSources: Array<{ name: string; raw: string | undefined }> = [
    { name: 'CORS_ALLOWED_ORIGINS', raw: env.CORS_ALLOWED_ORIGINS },
    { name: 'CLOUDFLARE_FRONTEND_URL', raw: env.CLOUDFLARE_FRONTEND_URL },
    { name: 'VERCEL_FRONTEND_URL', raw: env.VERCEL_FRONTEND_URL },
  ];

  let explicitCorsOriginCount = 0;
  for (const source of corsSources) {
    const entries = parseCsvList(source.raw);
    for (const entry of entries) {
      const normalized = entry.replace(/\/+$/, '');
      if (normalized === '*') {
        issues.push({
          severity: 'error',
          variable: source.name,
          message: `${source.name} cannot use wildcard "*". Specify exact trusted https:// frontend origins only.`,
        });
        continue;
      }
      const check = isValidOriginEntry(normalized);
      if (!check.valid) {
        issues.push({
          severity: 'warning',
          variable: source.name,
          message: `${source.name} contains a malformed origin entry. Origins must start with https:// or http:// (no wildcard *).`,
        });
      } else {
        explicitCorsOriginCount += 1;
        if (check.hasExtraPath) {
          issues.push({
            severity: 'warning',
            variable: source.name,
            message: `${source.name} includes a URL path or query string. Provide origin only (e.g. https://your-site.workers.dev).`,
          });
        }
      }
    }
  }
  const corsStrictMode = explicitCorsOriginCount > 0;

  // 6. Optional Temp Storage Directory
  const rawTempDir = env.TEMP_STORAGE_DIR?.trim() || '';
  if (rawTempDir.includes('\0')) {
    issues.push({
      severity: 'error',
      variable: 'TEMP_STORAGE_DIR',
      message: 'TEMP_STORAGE_DIR contains invalid path characters.',
    });
  }

  const configErrorsCount = issues.filter((i) => i.severity === 'error').length;
  const configWarningsCount = issues.filter((i) => i.severity === 'warning').length;

  const publicStatus: PublicBackendConfigStatus = {
    databaseConfigured,
    firebaseConfigured,
    adminConfigured,
    corsStrictMode,
    configErrorsCount,
    configWarningsCount,
  };

  return {
    ok: databaseConfigured && firebaseConfigured && configErrorsCount === 0,
    publicStatus,
    adminDiagnostics: {
      ...publicStatus,
      adminSource,
      explicitCorsOriginCount,
      tempStorageCustom: Boolean(rawTempDir),
      issues,
    },
    issues,
  };
}

/**
 * Logs a readable startup configuration summary without leaking any secret values.
 */
export function logBackendConfigReport(report: BackendConfigReport): void {
  const { publicStatus, issues } = report;
  console.log(
    `[PrintDesk Config] Database=${publicStatus.databaseConfigured ? 'configured' : 'MISSING'} | ` +
      `Firebase=${publicStatus.firebaseConfigured ? 'configured' : 'MISSING'} | ` +
      `AdminAllowlist=${publicStatus.adminConfigured ? 'configured' : 'UNSET'} | ` +
      `CORS=${publicStatus.corsStrictMode ? 'strict-allowlist' : 'default-pages-vercel'}`
  );

  for (const issue of issues) {
    const prefix = issue.severity === 'error' ? '[PrintDesk Config ERROR]' : '[PrintDesk Config WARN]';
    if (issue.severity === 'error') {
      console.error(`${prefix} ${issue.variable}: ${issue.message}`);
    } else {
      console.warn(`${prefix} ${issue.variable}: ${issue.message}`);
    }
  }
}
