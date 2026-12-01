import firebaseAppletConfig from '../../firebase-applet-config.json';

export type FrontendConfigSeverity = 'error' | 'warning' | 'info';

export interface FrontendConfigIssue {
  severity: FrontendConfigSeverity;
  variable: string;
  message: string;
}

export interface FrontendConfigReport {
  ok: boolean;
  backendOriginConfigured: boolean;
  backendOriginMalformed: boolean;
  missingBackendOnStaticHost: boolean;
  publicAppUrlConfigured: boolean;
  firebaseConfigValid: boolean;
  newsletterConfigured: boolean;
  socialLinksCount: number;
  issues: FrontendConfigIssue[];
}

const STATIC_FRONTEND_HOST_PATTERNS = [/\.pages\.dev$/i, /\.workers\.dev$/i, /\.vercel\.app$/i];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validateHttpUrl(raw: string): { valid: boolean; hasPath: boolean } {
  if (!/^https?:\/\//i.test(raw)) {
    return { valid: false, hasPath: false };
  }
  try {
    const parsed = new URL(raw);
    const hasPath =
      (parsed.pathname !== '/' && parsed.pathname !== '') ||
      parsed.search.length > 0 ||
      parsed.hash.length > 0;
    return { valid: Boolean(parsed.host), hasPath };
  } catch {
    return { valid: false, hasPath: false };
  }
}

export function isStaticFrontendHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  return STATIC_FRONTEND_HOST_PATTERNS.some((pattern) => pattern.test(lower));
}

/**
 * Validates public frontend build-time environment variables and client Firebase config.
 * Never throws and never crashes the app when optional integrations are unconfigured.
 */
export function validateFrontendConfig(
  envOverride?: Record<string, string | undefined>,
  locationOverride?: { protocol: string; hostname: string },
  firebaseConfigOverride?: {
    projectId?: string;
    apiKey?: string;
    authDomain?: string;
    appId?: string;
  }
): FrontendConfigReport {
  const env =
    envOverride ??
    ((import.meta as { env?: Record<string, string | undefined> }).env || {});
  const loc =
    locationOverride ??
    (typeof window !== 'undefined'
      ? { protocol: window.location.protocol, hostname: window.location.hostname }
      : { protocol: 'https:', hostname: '' });
  const fbConfig = firebaseConfigOverride ?? firebaseAppletConfig;

  const issues: FrontendConfigIssue[] = [];

  // 1. Backend URL (VITE_PRINTDESK_BACKEND_URL)
  const rawBackendUrl = env.VITE_PRINTDESK_BACKEND_URL?.trim() || '';
  let backendOriginConfigured = false;
  let backendOriginMalformed = false;
  let missingBackendOnStaticHost = false;

  if (rawBackendUrl) {
    const check = validateHttpUrl(rawBackendUrl);
    if (!check.valid) {
      backendOriginMalformed = true;
      issues.push({
        severity: 'error',
        variable: 'VITE_PRINTDESK_BACKEND_URL',
        message:
          'VITE_PRINTDESK_BACKEND_URL is malformed. Set it to your full Google Cloud Run origin (https://..., no trailing slash).',
      });
    } else {
      backendOriginConfigured = true;
      if (check.hasPath) {
        issues.push({
          severity: 'warning',
          variable: 'VITE_PRINTDESK_BACKEND_URL',
          message:
            'VITE_PRINTDESK_BACKEND_URL includes a path or query string; only the origin (https://host) will be used.',
        });
      }
    }
  } else if (
    (loc.protocol === 'http:' || loc.protocol === 'https:') &&
    isStaticFrontendHostname(loc.hostname)
  ) {
    missingBackendOnStaticHost = true;
    issues.push({
      severity: 'error',
      variable: 'VITE_PRINTDESK_BACKEND_URL',
      message:
        'Frontend is running on static hosting without VITE_PRINTDESK_BACKEND_URL. Set VITE_PRINTDESK_BACKEND_URL to your Google Cloud Run backend URL and redeploy.',
    });
  }

  // 2. Optional Public App URL (VITE_PUBLIC_APP_URL)
  const rawPublicUrl = env.VITE_PUBLIC_APP_URL?.trim() || '';
  let publicAppUrlConfigured = false;
  if (rawPublicUrl) {
    const check = validateHttpUrl(rawPublicUrl);
    if (!check.valid) {
      issues.push({
        severity: 'warning',
        variable: 'VITE_PUBLIC_APP_URL',
        message:
          'VITE_PUBLIC_APP_URL is invalid and will be ignored (falling back to the browser origin).',
      });
    } else {
      publicAppUrlConfigured = true;
    }
  }

  // 3. Optional Newsletter Endpoint (VITE_NEWSLETTER_ENDPOINT)
  const rawNewsletter = env.VITE_NEWSLETTER_ENDPOINT?.trim() || '';
  let newsletterConfigured = false;
  if (rawNewsletter) {
    if (rawNewsletter.startsWith('/api/') || validateHttpUrl(rawNewsletter).valid) {
      newsletterConfigured = true;
    } else {
      issues.push({
        severity: 'warning',
        variable: 'VITE_NEWSLETTER_ENDPOINT',
        message:
          'VITE_NEWSLETTER_ENDPOINT must be a valid https:// URL or /api/... path. Newsletter signup will stay disabled.',
      });
    }
  }

  // 4. Optional Social Links & Support Email
  const socialUrlVars = [
    'VITE_SOCIAL_GITHUB_URL',
    'VITE_SOCIAL_LINKEDIN_URL',
    'VITE_SOCIAL_TWITTER_URL',
    'VITE_SOCIAL_INSTAGRAM_URL',
  ] as const;

  let socialLinksCount = 0;
  for (const key of socialUrlVars) {
    const val = env[key]?.trim();
    if (!val) continue;
    if (validateHttpUrl(val).valid) {
      socialLinksCount += 1;
    } else {
      issues.push({
        severity: 'warning',
        variable: key,
        message: `${key} is not a valid http(s) URL and will be omitted from the footer.`,
      });
    }
  }

  const rawSupportEmail = env.VITE_SUPPORT_EMAIL?.trim();
  if (rawSupportEmail) {
    const cleaned = rawSupportEmail.replace(/^mailto:/i, '');
    if (EMAIL_PATTERN.test(cleaned)) {
      socialLinksCount += 1;
    } else {
      issues.push({
        severity: 'warning',
        variable: 'VITE_SUPPORT_EMAIL',
        message: 'VITE_SUPPORT_EMAIL is not a valid email address and will be omitted from the footer.',
      });
    }
  }

  // 5. Public Firebase Web Config (firebase-applet-config.json)
  const requiredFirebaseFields = ['projectId', 'apiKey', 'authDomain', 'appId'] as const;
  const missingFirebaseFields = requiredFirebaseFields.filter((field) => {
    const value = fbConfig?.[field]?.trim();
    return !value || value === 'remixed-project-id';
  });
  const firebaseConfigValid = missingFirebaseFields.length === 0;
  if (!firebaseConfigValid) {
    issues.push({
      severity: 'error',
      variable: 'firebase-applet-config.json',
      message: `Client Firebase configuration is missing required public field(s): ${missingFirebaseFields.join(', ')}.`,
    });
  }

  const hasErrors = issues.some((issue) => issue.severity === 'error');
  return {
    ok: !hasErrors,
    backendOriginConfigured,
    backendOriginMalformed,
    missingBackendOnStaticHost,
    publicAppUrlConfigured,
    firebaseConfigValid,
    newsletterConfigured,
    socialLinksCount,
    issues,
  };
}

let cachedReport: FrontendConfigReport | null = null;

export function getFrontendConfigReport(): FrontendConfigReport {
  if (!cachedReport) {
    cachedReport = validateFrontendConfig();
  }
  return cachedReport;
}

/**
 * Returns a readable configuration error message when backend API calls fail
 * due to missing or malformed VITE_PRINTDESK_BACKEND_URL, or null otherwise.
 */
export function getBackendConfigErrorMessage(): string | null {
  const report = getFrontendConfigReport();
  if (report.backendOriginMalformed) {
    return 'VITE_PRINTDESK_BACKEND_URL is malformed. Set it to your full Google Cloud Run origin (https://..., no trailing slash) and redeploy.';
  }
  if (report.missingBackendOnStaticHost) {
    return 'Cloud backend URL is not configured for this static deployment. Set VITE_PRINTDESK_BACKEND_URL to your Google Cloud Run backend URL and redeploy.';
  }
  return null;
}

/**
 * Runs once on frontend startup and logs actionable warnings only when
 * misconfiguration is detected. Never throws or blocks rendering.
 */
export function logFrontendConfigWarnings(): FrontendConfigReport {
  const report = getFrontendConfigReport();
  for (const issue of report.issues) {
    if (issue.severity === 'error') {
      console.error(`[PrintDesk Config] ${issue.variable}: ${issue.message}`);
    } else if (issue.severity === 'warning') {
      console.warn(`[PrintDesk Config] ${issue.variable}: ${issue.message}`);
    }
  }
  return report;
}
