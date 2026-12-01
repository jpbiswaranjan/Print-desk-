export interface SocialLinkItem {
  id: 'github' | 'linkedin' | 'twitter' | 'instagram' | 'email';
  label: string;
  href: string;
  external: boolean;
}

function readSafeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function readSafeMailto(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^mailto:/i.test(trimmed)) return trimmed;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return `mailto:${trimmed}`;
  }
  return null;
}

export function getConfiguredSocialLinks(): SocialLinkItem[] {
  const env = import.meta.env as Record<string, string | undefined>;
  const links: SocialLinkItem[] = [];

  const github = readSafeHttpUrl(env.VITE_SOCIAL_GITHUB_URL);
  if (github) {
    links.push({ id: 'github', label: 'GitHub', href: github, external: true });
  }

  const linkedin = readSafeHttpUrl(env.VITE_SOCIAL_LINKEDIN_URL);
  if (linkedin) {
    links.push({ id: 'linkedin', label: 'LinkedIn', href: linkedin, external: true });
  }

  const twitter = readSafeHttpUrl(env.VITE_SOCIAL_TWITTER_URL);
  if (twitter) {
    links.push({ id: 'twitter', label: 'X / Twitter', href: twitter, external: true });
  }

  const instagram = readSafeHttpUrl(env.VITE_SOCIAL_INSTAGRAM_URL);
  if (instagram) {
    links.push({ id: 'instagram', label: 'Instagram', href: instagram, external: true });
  }

  const email = readSafeMailto(env.VITE_SUPPORT_EMAIL);
  if (email) {
    links.push({ id: 'email', label: 'Email Support', href: email, external: false });
  }

  return links;
}

export function getConfiguredNewsletterEndpoint(): string | null {
  const env = import.meta.env as Record<string, string | undefined>;
  const raw = env.VITE_NEWSLETTER_ENDPOINT?.trim();
  if (!raw) return null;
  if (raw.startsWith('/api/')) return raw;
  return readSafeHttpUrl(raw);
}
