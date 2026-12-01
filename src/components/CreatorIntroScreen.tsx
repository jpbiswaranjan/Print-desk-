import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  CO_DEVELOPER_PORTRAIT_PATH,
  CREATOR_PORTRAIT_PATH,
  PRINTDESK_OFFICIAL_LOGO_PATH,
  PrintDeskLogo,
  resolvePublicAssetUrl,
} from './PrintDeskLogo';
import { getTimeBasedGreeting } from './OperatorGreeting';
import { TiltCard } from './TiltCard';
import { SiteFooter, type FooterWorkspaceSection, type LegalRoutePath } from './SiteFooter';
import type { SettingsTabKey } from './SettingsView';
import { useShortcuts } from '../context/ShortcutContext';
import type { TransitionOriginRect } from './StartupParticleTransition';

export { CO_DEVELOPER_PORTRAIT_PATH, CREATOR_PORTRAIT_PATH, PRINTDESK_OFFICIAL_LOGO_PATH };

type TransitionPhase = 'idle' | 'pressing' | 'transitioning';

interface DeveloperProfile {
  id: string;
  name: string;
  role: string;
  initials: string;
  photoPath: string;
  objectPosition: string;
  alt: string;
}

const DEVELOPERS: DeveloperProfile[] = [
  {
    id: 'jpbiswaranjan',
    name: 'Jpbiswaranjan',
    role: 'Creator & Developer',
    initials: 'JP',
    photoPath: CREATOR_PORTRAIT_PATH,
    objectPosition: 'object-[50%_58%]',
    alt: 'Jpbiswaranjan, creator and developer of PrintDesk',
  },
  {
    id: 'nihar-ranjan-das',
    name: 'Nihar Ranjan Das',
    role: 'Developer',
    initials: 'ND',
    photoPath: CO_DEVELOPER_PORTRAIT_PATH,
    objectPosition: 'object-[50%_18%]',
    alt: 'Nihar Ranjan Das, developer of PrintDesk',
  },
];

interface CreatorIntroScreenProps {
  visitorName?: string;
  onStartTransition: (originRect: TransitionOriginRect | null) => void;
  onSelectWorkspaceSection?: (section: FooterWorkspaceSection, settingsTab?: SettingsTabKey) => void;
  onNavigateAdmin?: () => void;
  onNavigateLegal?: (path: LegalRoutePath) => void;
}

export const CreatorIntroScreen: React.FC<CreatorIntroScreenProps> = ({
  visitorName = '',
  onStartTransition,
  onSelectWorkspaceSection,
  onNavigateAdmin,
  onNavigateLegal,
}) => {
  const { setHelpOpen } = useShortcuts();
  const [phase, setPhase] = useState<TransitionPhase>('idle');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const startedRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const letsGoButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    return () => {
      for (const id of timersRef.current) {
        window.clearTimeout(id);
      }
      timersRef.current = [];
    };
  }, []);

  const captureOriginRect = (): TransitionOriginRect | null => {
    const rect = letsGoButtonRef.current?.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return null;
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    };
  };

  const handleEnter = () => {
    if (startedRef.current) return;
    startedRef.current = true;

    const originRect = captureOriginRect();
    setPhase('pressing');

    const t1 = window.setTimeout(() => {
      setPhase('transitioning');
      onStartTransition(originRect);
    }, 90);

    timersRef.current = [t1];
  };

  const isTransitioning = phase === 'transitioning';
  const isLocked = phase !== 'idle';

  const cleanedVisitor = visitorName.trim();
  const greetingPrefix = getTimeBasedGreeting();

  const handleFooterWorkspaceNavigate = (
    section: FooterWorkspaceSection,
    settingsTab?: SettingsTabKey
  ) => {
    onSelectWorkspaceSection?.(section, settingsTab);
    handleEnter();
  };

  const handleScrollToSection = (elementId: string) => {
    if (elementId === 'intro-top') {
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const target = document.getElementById(elementId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div
      ref={scrollContainerRef}
      className="pd-canvas-bg fixed inset-0 z-50 bg-[#F3F5F8] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 overflow-y-auto overflow-x-hidden"
    >
      <div className="min-h-full w-full flex flex-col">
        <div
          id="intro-top"
          className="pd-intro-stage w-full flex items-center justify-center"
        >
          {/* Main Welcome & Developers Container — Flex column so CTA always remains visible */}
          <main
            aria-label="Welcome to PrintDesk"
            className={`pd-card-3d pd-intro-card w-full max-w-[920px] flex flex-col bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-2xl overflow-hidden transition-[opacity,transform,filter] duration-[5500ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:duration-300 ${
              isTransitioning
                ? 'opacity-0 scale-[0.94] blur-[4px] pointer-events-none'
                : 'opacity-100 scale-100 blur-0'
            }`}
          >
            {/* Top Brand & Personalized Welcome Header */}
            <header className="pd-intro-header shrink-0 border-b border-slate-200 dark:border-[#243044] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <PrintDeskLogo size="md" className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl" />
                <div>
                  <div className="text-[15px] sm:text-base font-bold tracking-tight text-slate-900 dark:text-white leading-none">
                    PrintDesk
                  </div>
                  <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Cyber Café Print Management
                  </div>
                </div>
              </div>

              {cleanedVisitor && (
                <div className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300">
                  {greetingPrefix},{' '}
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {cleanedVisitor}
                  </span>
                </div>
              )}
            </header>

            {/* Core Welcome Copy + Compact Balanced Dual Developer Profiles */}
            <div className="pd-intro-body flex-1 min-h-0 overflow-y-auto flex flex-col">
              {/* Welcome Headline & Vision */}
              <div className="max-w-3xl space-y-1.5">
                <h1 className="pd-intro-headline font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                  {cleanedVisitor ? `Welcome, ${cleanedVisitor}!` : 'Welcome to PrintDesk'}
                </h1>
                <p className="pd-intro-quote text-slate-600 dark:text-slate-300">
                  &ldquo;Built with a vision to make document handling and printing simpler, smarter,
                  and more convenient.&rdquo;
                </p>
              </div>

              {/* Meet the Developers — Two Equal Compact Cards Side-by-Side on Tablet/Desktop */}
              <section aria-labelledby="developers-heading" className="space-y-3">
                <div className="pb-2 border-b border-slate-200 dark:border-[#243044]">
                  <h2
                    id="developers-heading"
                    className="text-sm sm:text-[15px] font-semibold tracking-tight text-slate-900 dark:text-white"
                  >
                    Meet the Developers
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    Built together by two developers collaborating to make everyday printing
                    effortless and reliable.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                  {DEVELOPERS.map((dev) => {
                    const hasImageError = Boolean(failedImages[dev.id]);
                    return (
                      <TiltCard key={dev.id} maxTiltDeg={2.4} className="h-full rounded-xl">
                        <article className="group pd-card-3d pd-card-interactive h-full rounded-xl bg-slate-50 dark:bg-[#0E131D] border border-slate-200 dark:border-[#243044] hover:border-blue-500/45 dark:hover:border-blue-400/45 overflow-hidden flex flex-row items-stretch">
                          <div className="pd-intro-dev-photo shrink-0 bg-slate-200 dark:bg-[#111722] border-r border-slate-200 dark:border-[#243044] overflow-hidden relative">
                            {!hasImageError ? (
                              <img
                                src={resolvePublicAssetUrl(dev.photoPath)}
                                alt={dev.alt}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setFailedImages((prev) => ({ ...prev, [dev.id]: true }))
                                }
                                className={`w-full h-full object-cover ${dev.objectPosition} block transition-transform duration-300 ease-out group-hover:scale-[1.03]`}
                                loading="eager"
                                decoding="async"
                              />
                            ) : (
                              <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 dark:bg-[#141B28] text-slate-500 dark:text-slate-400 gap-1.5">
                                <div className="w-11 h-11 rounded-full bg-slate-200 dark:bg-[#1E293B] border border-slate-300 dark:border-[#2B3950] flex items-center justify-center text-sm font-bold text-slate-700 dark:text-slate-200">
                                  {dev.initials}
                                </div>
                                <span className="text-[11px] font-medium">Developer</span>
                              </div>
                            )}
                          </div>

                          <div className="flex-1 min-w-0 px-4 sm:px-5 py-3 flex flex-col justify-center">
                            <h3 className="text-[15px] sm:text-base lg:text-[17px] font-bold tracking-tight text-slate-900 dark:text-white leading-snug truncate">
                              {dev.name}
                            </h3>
                            <p className="text-xs sm:text-[13px] font-medium pd-accent-text mt-1 leading-snug">
                              {dev.role}
                            </p>
                          </div>
                        </article>
                      </TiltCard>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Primary Action Footer — Anchored cleanly at bottom without overlap */}
            <div className="pd-intro-cta shrink-0 bg-slate-50/75 dark:bg-[#111722] border-t border-slate-200 dark:border-[#243044] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-400">
                Thanks for being here. Ready to open your counter workspace.
              </p>
              <button
                ref={letsGoButtonRef}
                type="button"
                onClick={handleEnter}
                disabled={isLocked}
                autoFocus
                className={`group pd-btn-primary inline-flex items-center justify-center gap-2 h-10 sm:h-11 px-6 rounded-lg text-sm font-semibold cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-75 ${
                  phase === 'pressing'
                    ? 'scale-[0.95]'
                    : isTransitioning
                      ? 'scale-95 opacity-60'
                      : 'scale-100 opacity-100'
                }`}
              >
                <span>{isLocked ? 'Starting PrintDesk...' : "Let's Go"}</span>
                <ArrowRight
                  className={`w-4 h-4 transition-transform duration-200 ${
                    phase === 'pressing'
                      ? 'translate-x-1'
                      : 'group-hover:translate-x-0.5'
                  }`}
                />
              </button>
            </div>
          </main>
        </div>

        {/* Full-Width Premium Dark Footer at the bottom of the Intro Page */}
        <SiteFooter
          onNavigateWorkspace={handleFooterWorkspaceNavigate}
          onNavigateAdmin={onNavigateAdmin}
          onNavigateLegal={onNavigateLegal}
          onOpenShortcuts={() => setHelpOpen(true)}
          onScrollToSection={handleScrollToSection}
          hiddenDuringTransition={isTransitioning}
        />
      </div>
    </div>
  );
};
