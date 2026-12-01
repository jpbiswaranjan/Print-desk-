import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Github,
  Globe,
  Info,
  Instagram,
  Keyboard,
  LayoutDashboard,
  Linkedin,
  Loader2,
  Mail,
  ShieldCheck,
  Twitter,
} from 'lucide-react';
import { PrintDeskLogo } from './PrintDeskLogo';
import { getConfiguredNewsletterEndpoint, getConfiguredSocialLinks } from '../config/siteLinks';
import type { SettingsTabKey } from './SettingsView';

export type FooterWorkspaceSection =
  | 'queue'
  | 'station_qr'
  | 'local_import'
  | 'printers'
  | 'settings';

export type LegalRoutePath = '/privacy' | '/terms';

interface SiteFooterProps {
  onNavigateWorkspace?: (section: FooterWorkspaceSection, settingsTab?: SettingsTabKey) => void;
  onNavigateAdmin?: () => void;
  onNavigateLegal?: (path: LegalRoutePath) => void;
  onOpenShortcuts?: () => void;
  onScrollToSection?: (elementId: string) => void;
  hiddenDuringTransition?: boolean;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const SiteFooter: React.FC<SiteFooterProps> = ({
  onNavigateWorkspace,
  onNavigateAdmin,
  onNavigateLegal,
  onOpenShortcuts,
  onScrollToSection,
  hiddenDuringTransition = false,
}) => {
  const footerRef = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(false);

  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'info' | 'error' | 'success';
    message: string;
  } | null>(null);

  const configuredSocials = useMemo(() => getConfiguredSocialLinks(), []);
  const newsletterEndpoint = useMemo(() => getConfiguredNewsletterEndpoint(), []);

  useEffect(() => {
    const el = footerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const handleScrollOrTop = (targetId: string) => {
    if (onScrollToSection) {
      onScrollToSection(targetId);
      return;
    }
    const target = document.getElementById(targetId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleNewsletterSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = email.trim();

    if (!cleaned || !EMAIL_PATTERN.test(cleaned)) {
      setFeedback({
        kind: 'error',
        message: 'Please enter a valid email address.',
      });
      return;
    }

    // Do NOT fake a submission or show a false success message when no backend endpoint exists.
    if (!newsletterEndpoint) {
      setFeedback({
        kind: 'info',
        message:
          'Newsletter signup is not connected to an email backend yet. Configure VITE_NEWSLETTER_ENDPOINT to enable live subscriptions.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const response = await fetch(newsletterEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleaned, source: 'printdesk_footer' }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error || `Subscription request failed (HTTP ${response.status}).`);
      }

      setEmail('');
      setFeedback({
        kind: 'success',
        message: payload.message || 'You are subscribed to PrintDesk release updates.',
      });
    } catch (err: unknown) {
      setFeedback({
        kind: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to reach the subscription endpoint right now.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const renderSocialIcon = (id: 'github' | 'linkedin' | 'twitter' | 'instagram' | 'email') => {
    switch (id) {
      case 'github':
        return <Github className="w-4 h-4" aria-hidden="true" />;
      case 'linkedin':
        return <Linkedin className="w-4 h-4" aria-hidden="true" />;
      case 'twitter':
        return <Twitter className="w-4 h-4" aria-hidden="true" />;
      case 'instagram':
        return <Instagram className="w-4 h-4" aria-hidden="true" />;
      case 'email':
        return <Mail className="w-4 h-4" aria-hidden="true" />;
    }
  };

  const currentYear = new Date().getFullYear();

  const linkClass =
    'group inline-flex items-center gap-1.5 text-[13px] text-slate-400 hover:text-white transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 rounded-sm py-0.5';

  const iconButtonClass =
    'w-9 h-9 rounded-lg bg-white/[0.04] border border-white/[0.08] text-slate-400 hover:text-white hover:border-indigo-400/50 hover:bg-white/[0.08] hover:-translate-y-0.5 active:translate-y-0 inline-flex items-center justify-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 cursor-pointer';

  return (
    <footer
      ref={footerRef}
      aria-label="PrintDesk footer"
      className={`relative w-full overflow-hidden bg-[#060913] text-slate-300 border-t border-white/[0.08] transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
        hiddenDuringTransition
          ? 'opacity-0 translate-y-3 pointer-events-none'
          : inView
            ? 'opacity-100 translate-y-0'
            : 'opacity-0 translate-y-4 motion-reduce:opacity-100 motion-reduce:translate-y-0'
      }`}
    >
      {/* Subtle atmospheric top hairline glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-400/35 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[540px] h-40 rounded-full bg-indigo-600/[0.06] blur-3xl"
      />

      <div className="relative max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 pt-14 pb-10">
        {/* 4-Column Desktop / 2-Column Tablet / 1-Column Mobile Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10 lg:gap-8">
          {/* Column 1: Brand, Summary & Configured Social / Quick Links */}
          <div className="lg:col-span-4 space-y-4">
            <div className="flex items-center gap-3">
              <PrintDeskLogo size="md" className="border-white/10 shadow-md shadow-black/40" />
              <div>
                <div className="text-base font-bold tracking-tight text-white leading-none">
                  PrintDesk
                </div>
                <div className="text-[11px] font-medium text-slate-400 mt-1">
                  Cyber Café Print Management
                </div>
              </div>
            </div>

            <p className="text-[13px] leading-relaxed text-slate-400 max-w-xs">
              Permanent counter QR uploads, live queue review, and direct B&amp;W or Color printer
              routing built for fast, reliable print stations.
            </p>

            {/* Rounded Icon Row: Real configured social links (never invented) + live app quick actions */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {configuredSocials.map((social) => (
                <a
                  key={social.id}
                  href={social.href}
                  target={social.external ? '_blank' : undefined}
                  rel={social.external ? 'noopener noreferrer' : undefined}
                  aria-label={social.label}
                  title={social.label}
                  className={iconButtonClass}
                >
                  {renderSocialIcon(social.id)}
                </a>
              ))}

              {configuredSocials.length === 0 && (
                <>
                  {onNavigateWorkspace && (
                    <button
                      type="button"
                      onClick={() => onNavigateWorkspace('queue')}
                      aria-label="Open PrintDesk Counter Workspace"
                      title="Counter Workspace"
                      className={iconButtonClass}
                    >
                      <LayoutDashboard className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                  {onNavigateAdmin && (
                    <button
                      type="button"
                      onClick={onNavigateAdmin}
                      aria-label="Open Admin Console"
                      title="Admin Console (/admin)"
                      className={iconButtonClass}
                    >
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                  {onOpenShortcuts && (
                    <button
                      type="button"
                      onClick={onOpenShortcuts}
                      aria-label="Open Keyboard Shortcuts Guide"
                      title="Keyboard Shortcuts (Ctrl+/)"
                      className={iconButtonClass}
                    >
                      <Keyboard className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleScrollOrTop('intro-top')}
                    aria-label="Back to Top"
                    title="Back to Top"
                    className={iconButtonClass}
                  >
                    <Globe className="w-4 h-4" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Column 2: Product */}
          <nav aria-label="Product navigation" className="lg:col-span-2 space-y-3.5">
            <h2 className="text-[13px] font-semibold tracking-wide text-white">Product</h2>
            <ul className="space-y-2.5">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWorkspace?.('queue')}
                  className={linkClass}
                >
                  <span className="group-hover:translate-x-0.5 transition-transform duration-200">
                    Counter Dashboard
                  </span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWorkspace?.('station_qr')}
                  className={linkClass}
                >
                  <span className="group-hover:translate-x-0.5 transition-transform duration-200">
                    Stations &amp; QR
                  </span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWorkspace?.('local_import')}
                  className={linkClass}
                >
                  <span className="group-hover:translate-x-0.5 transition-transform duration-200">
                    Local File Import
                  </span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWorkspace?.('printers')}
                  className={linkClass}
                >
                  <span className="group-hover:translate-x-0.5 transition-transform duration-200">
                    Printer Routing
                  </span>
                </button>
              </li>
              {onNavigateAdmin && (
                <li>
                  <button type="button" onClick={onNavigateAdmin} className={linkClass}>
                    <span className="group-hover:translate-x-0.5 transition-transform duration-200">
                      Admin Console
                    </span>
                  </button>
                </li>
              )}
            </ul>
          </nav>

          {/* Column 3: Information */}
          <nav aria-label="Information navigation" className="lg:col-span-2 space-y-3.5">
            <h2 className="text-[13px] font-semibold tracking-wide text-white">Information</h2>
            <ul className="space-y-2.5">
              <li>
                <button
                  type="button"
                  onClick={() => handleScrollOrTop('intro-top')}
                  className={linkClass}
                >
                  <span className="group-hover:translate-x-0.5 transition-transform duration-200">
                    About PrintDesk
                  </span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleScrollOrTop('developers-heading')}
                  className={linkClass}
                >
                  <span className="group-hover:translate-x-0.5 transition-transform duration-200">
                    Developers
                  </span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWorkspace?.('settings', 'customization')}
                  className={linkClass}
                >
                  <span className="group-hover:translate-x-0.5 transition-transform duration-200">
                    Appearance &amp; 3D
                  </span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenShortcuts) {
                      onOpenShortcuts();
                    } else {
                      onNavigateWorkspace?.('settings', 'shortcuts');
                    }
                  }}
                  className={linkClass}
                >
                  <span className="group-hover:translate-x-0.5 transition-transform duration-200">
                    Shortcuts Guide
                  </span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateWorkspace?.('settings', 'station')}
                  className={linkClass}
                >
                  <span className="group-hover:translate-x-0.5 transition-transform duration-200">
                    Station Settings
                  </span>
                </button>
              </li>
            </ul>
          </nav>

          {/* Column 4: Stay Updated */}
          <div className="lg:col-span-4 space-y-3.5">
            <h2 className="text-[13px] font-semibold tracking-wide text-white">Stay Updated</h2>
            <p className="text-[13px] leading-relaxed text-slate-400">
              Receive PrintDesk station release notes, printing enhancements, and update notices.
            </p>

            <form
              onSubmit={(e) => void handleNewsletterSubmit(e)}
              noValidate
              className="space-y-2.5"
            >
              <label htmlFor="printdesk-footer-email" className="sr-only">
                Email address for PrintDesk updates
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="printdesk-footer-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (feedback) setFeedback(null);
                  }}
                  placeholder="Enter your email"
                  aria-describedby={feedback ? 'printdesk-footer-newsletter-status' : undefined}
                  className="flex-1 min-w-0 h-10 px-3.5 text-[13px] rounded-lg bg-white/[0.04] border border-white/[0.1] text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-400/70 focus:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-indigo-500/30 transition-all"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  aria-label="Subscribe for updates"
                  title={
                    newsletterEndpoint
                      ? 'Subscribe to PrintDesk updates'
                      : 'Check newsletter subscription availability'
                  }
                  className="h-10 w-10 shrink-0 rounded-lg bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:brightness-110 active:scale-95 text-white shadow-lg shadow-indigo-600/25 inline-flex items-center justify-center transition-all duration-200 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              {feedback && (
                <p
                  id="printdesk-footer-newsletter-status"
                  role={feedback.kind === 'error' ? 'alert' : 'status'}
                  className={`flex items-start gap-1.5 text-[12px] leading-snug ${
                    feedback.kind === 'success'
                      ? 'text-emerald-400'
                      : feedback.kind === 'error'
                        ? 'text-red-400'
                        : 'text-slate-400'
                  }`}
                >
                  {feedback.kind === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : feedback.kind === 'error' ? (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-indigo-400" aria-hidden="true" />
                  )}
                  <span>{feedback.message}</span>
                </p>
              )}
            </form>
          </div>
        </div>

        {/* Bottom Legal & Copyright Divider Bar */}
        <div className="mt-12 pt-6 border-t border-white/[0.08] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <p className="text-center sm:text-left">
            &copy; {currentYear} PrintDesk. Built by{' '}
            <span className="text-slate-300 font-medium">Jpbiswaranjan</span> &amp;{' '}
            <span className="text-slate-300 font-medium">Nihar Ranjan Das</span>.
          </p>

          <div className="flex items-center gap-6">
            <a
              href="/privacy"
              onClick={(e) => {
                if (onNavigateLegal) {
                  e.preventDefault();
                  onNavigateLegal('/privacy');
                }
              }}
              className="text-slate-400 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 rounded-sm"
            >
              Privacy Policy
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                if (onNavigateLegal) {
                  e.preventDefault();
                  onNavigateLegal('/terms');
                }
              }}
              className="text-slate-400 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 rounded-sm"
            >
              Terms of Service
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
};
