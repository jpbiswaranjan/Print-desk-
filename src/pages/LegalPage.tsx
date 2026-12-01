import React, { useEffect } from 'react';
import { ArrowLeft, FileCheck2, Moon, ShieldCheck, Sun } from 'lucide-react';
import { PrintDeskLogo } from '../components/PrintDeskLogo';
import { SiteFooter, type FooterWorkspaceSection, type LegalRoutePath } from '../components/SiteFooter';
import { usePreferences } from '../context/PreferencesContext';
import type { SettingsTabKey } from '../components/SettingsView';

interface LegalPageProps {
  mode: 'privacy' | 'terms';
  onNavigateHome: () => void;
  onNavigateWorkspace: (section: FooterWorkspaceSection, settingsTab?: SettingsTabKey) => void;
  onNavigateAdmin: () => void;
  onNavigateLegal: (path: LegalRoutePath) => void;
}

export const LegalPage: React.FC<LegalPageProps> = ({
  mode,
  onNavigateHome,
  onNavigateWorkspace,
  onNavigateAdmin,
  onNavigateLegal,
}) => {
  const { preferences, setTheme } = usePreferences();
  const isPrivacy = mode === 'privacy';

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [mode]);

  return (
    <div className="pd-canvas-bg min-h-screen flex flex-col bg-[#F3F5F8] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 h-14 bg-white dark:bg-[#111722] border-b border-slate-200 dark:border-[#243044] px-4 sm:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <PrintDeskLogo size="sm" />
          <div className="flex items-center gap-2 text-sm font-semibold truncate">
            <span>PrintDesk</span>
            <span className="text-slate-400" aria-hidden="true">
              /
            </span>
            <span className="text-slate-600 dark:text-slate-300 truncate">
              {isPrivacy ? 'Privacy Policy' : 'Terms of Service'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTheme(preferences.theme === 'dark' ? 'light' : 'dark')}
            className="pd-btn-surface h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-[#2B3950] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#182132]"
            aria-label="Toggle theme"
          >
            {preferences.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onNavigateHome}
            className="pd-btn-surface h-8 px-3 rounded-lg border border-slate-300 dark:border-[#2B3950] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#182132] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to PrintDesk
          </button>
        </div>
      </header>

      {/* Main Legal Document Body */}
      <main id="intro-top" className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <article className="pd-card-3d pd-animate-enter bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-2xl p-6 sm:p-8 lg:p-10 space-y-8">
          <header className="space-y-3 pb-6 border-b border-slate-200 dark:border-[#243044]">
            <div className="inline-flex items-center gap-2 text-xs font-semibold pd-accent-text uppercase tracking-wider">
              {isPrivacy ? (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              ) : (
                <FileCheck2 className="w-4 h-4 shrink-0" />
              )}
              <span>{isPrivacy ? 'Privacy & Document Handling' : 'Counter Platform Terms'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              {isPrivacy ? 'PrintDesk Privacy Policy' : 'PrintDesk Terms of Service'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              How PrintDesk handles temporary customer documents, counter station settings, and
              browser preferences.
            </p>
          </header>

          {isPrivacy ? (
            <div className="space-y-6 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  1. Temporary Customer Document Storage
                </h2>
                <p>
                  Files uploaded through a counter&apos;s permanent QR portal (PDFs, photos, and ID
                  card scans) are stored temporarily solely so the counter operator can review and
                  print them. PrintDesk supports manual document wipes at any time and automated
                  expiry cleanup based on each station&apos;s configured retention window.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  2. Printing History &amp; Station Metadata
                </h2>
                <p>
                  Each registered counter PC retains basic operational metadata (job ID, page count,
                  copies, color mode, status, and timestamps) in the connected PrintDesk database so
                  operators can track daily activity. Operators can permanently clear printing
                  history at any time from the dashboard.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  3. Browser-Local Preferences
                </h2>
                <p>
                  Your display name for greetings, Light/Dark theme, accent color, card depth style,
                  sidebar rail state, and custom keyboard shortcuts are stored locally in your
                  browser&apos;s <code className="font-mono text-xs">localStorage</code> and are not
                  shared with third-party advertisers.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  4. Administrator Authentication
                </h2>
                <p>
                  Access to the <code className="font-mono text-xs">/admin</code> console is
                  restricted to server-verified administrator accounts authenticated via Google
                  Sign-In. Unauthorized accounts cannot access fleet controls or backend diagnostics.
                </p>
              </section>
            </div>
          ) : (
            <div className="space-y-6 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  1. Counter Station Usage
                </h2>
                <p>
                  PrintDesk is designed for print shop and cyber café counter operators to receive,
                  preview, and route customer print jobs across assigned Black &amp; White and Color
                  printers. Operators are responsible for reviewing incoming jobs prior to printing.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  2. Permanent QR Security
                </h2>
                <p>
                  Each registered counter PC is issued a unique permanent QR upload link. Operators
                  can pause QR uploads immediately from the dashboard or rotate a station&apos;s
                  upload key via the administrator console if a counter placard needs to be replaced.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  3. Acceptable Content &amp; File Limits
                </h2>
                <p>
                  Users uploading files through PrintDesk QR links must only submit lawful documents
                  they have permission to print and must respect the configured per-station file
                  size limits and supported formats.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  4. Service Availability
                </h2>
                <p>
                  PrintDesk displays real-time connectivity checks for the counter browser, cloud
                  database, and upload channel. Operators should keep local backups of critical
                  files, as temporary uploaded documents are routinely purged after printing or
                  expiration.
                </p>
              </section>
            </div>
          )}
        </article>
      </main>

      <SiteFooter
        onNavigateWorkspace={onNavigateWorkspace}
        onNavigateAdmin={onNavigateAdmin}
        onNavigateLegal={onNavigateLegal}
      />
    </div>
  );
};
