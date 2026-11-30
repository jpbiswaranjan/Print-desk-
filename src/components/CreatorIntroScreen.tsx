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

export { CO_DEVELOPER_PORTRAIT_PATH, CREATOR_PORTRAIT_PATH, PRINTDESK_OFFICIAL_LOGO_PATH };

type TransitionPhase =
  | 'idle'
  | 'pressing'
  | 'exiting_content'
  | 'logo_focus'
  | 'revealing_dashboard';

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
    objectPosition: 'object-center',
    alt: 'Jpbiswaranjan, creator and developer of PrintDesk',
  },
  {
    id: 'nihar-ranjan-das',
    name: 'Nihar Ranjan Das',
    role: 'Developer',
    initials: 'ND',
    photoPath: CO_DEVELOPER_PORTRAIT_PATH,
    objectPosition: 'object-top',
    alt: 'Nihar Ranjan Das, developer of PrintDesk',
  },
];

interface CreatorIntroScreenProps {
  visitorName?: string;
  onBeginEnter: () => void;
  onRevealDashboard: () => void;
  onContinue: () => void;
}

export const CreatorIntroScreen: React.FC<CreatorIntroScreenProps> = ({
  visitorName = '',
  onBeginEnter,
  onRevealDashboard,
  onContinue,
}) => {
  const [phase, setPhase] = useState<TransitionPhase>('idle');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const startedRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const id of timersRef.current) {
        window.clearTimeout(id);
      }
      timersRef.current = [];
    };
  }, []);

  const handleEnter = () => {
    if (startedRef.current) return;
    startedRef.current = true;

    setPhase('pressing');

    const t1 = window.setTimeout(() => {
      setPhase('exiting_content');
      onBeginEnter();
    }, 120);

    const t2 = window.setTimeout(() => {
      setPhase('logo_focus');
    }, 420);

    const t3 = window.setTimeout(() => {
      setPhase('revealing_dashboard');
      onRevealDashboard();
    }, 880);

    const t4 = window.setTimeout(() => {
      onContinue();
    }, 1220);

    timersRef.current = [t1, t2, t3, t4];
  };

  const isExitingContent =
    phase === 'exiting_content' || phase === 'logo_focus' || phase === 'revealing_dashboard';
  const showLogoFocusStage = phase === 'logo_focus' || phase === 'revealing_dashboard';
  const isRevealingDashboard = phase === 'revealing_dashboard';

  const cleanedVisitor = visitorName.trim();
  const greetingPrefix = getTimeBasedGreeting();

  return (
    <div
      className={`fixed inset-0 z-50 bg-[#F3F5F8] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 overflow-y-auto transition-opacity duration-300 ease-out ${
        isRevealingDashboard ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="min-h-full w-full flex items-center justify-center p-4 sm:p-6 lg:p-8">
        {/* Main Welcome & Developers Container */}
        <main
          aria-label="Welcome to PrintDesk"
          className={`w-full max-w-5xl bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-2xl overflow-hidden shadow-sm transition-[opacity,transform] duration-300 ease-out ${
            showLogoFocusStage
              ? 'opacity-0 scale-[0.97] pointer-events-none'
              : 'opacity-100 scale-100'
          }`}
        >
          {/* Top Brand & Personalized Welcome Header */}
          <div className="px-6 sm:px-8 lg:px-10 pt-6 sm:pt-8 pb-6 border-b border-slate-200 dark:border-[#243044] flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div
              className={`flex items-center gap-3.5 transition-[opacity,transform] duration-300 ease-out ${
                showLogoFocusStage ? 'opacity-0 scale-95' : 'opacity-100 scale-100'
              }`}
            >
              <PrintDeskLogo size="md" />
              <div>
                <div className="text-base font-bold tracking-tight text-slate-900 dark:text-white leading-none">
                  PrintDesk
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Cyber Café Print Management
                </div>
              </div>
            </div>

            {cleanedVisitor && (
              <div
                className={`text-sm font-medium text-slate-600 dark:text-slate-300 transition-opacity duration-200 ${
                  isExitingContent ? 'opacity-0' : 'opacity-100'
                }`}
              >
                {greetingPrefix},{' '}
                <span className="font-semibold text-slate-900 dark:text-white">
                  {cleanedVisitor}
                </span>
              </div>
            )}
          </div>

          {/* Core Welcome Copy + Balanced Dual Developer Profiles */}
          <div
            className={`px-6 sm:px-8 lg:px-10 py-6 sm:py-8 space-y-7 transition-[opacity,transform] duration-300 ease-out ${
              isExitingContent ? 'opacity-0 -translate-y-1.5' : 'opacity-100 translate-y-0'
            }`}
          >
            {/* Welcome Headline & Vision */}
            <div className="max-w-3xl space-y-3">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight text-balance">
                {cleanedVisitor ? `Welcome, ${cleanedVisitor}!` : 'Welcome to PrintDesk'}
              </h1>
              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
                &ldquo;Built with a vision to make document handling and printing simpler, smarter,
                and more convenient.&rdquo;
              </p>
            </div>

            {/* Meet the Developers — Two Equal Developer Cards */}
            <section aria-labelledby="developers-heading" className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-3 border-b border-slate-200 dark:border-[#243044]">
                <div>
                  <h2
                    id="developers-heading"
                    className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 dark:text-white"
                  >
                    Meet the Developers
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                    Built together by two developers collaborating to make everyday printing
                    effortless and reliable.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 sm:gap-6">
                {DEVELOPERS.map((dev) => {
                  const hasImageError = Boolean(failedImages[dev.id]);
                  return (
                    <article
                      key={dev.id}
                      className="group rounded-xl bg-slate-50 dark:bg-[#0E131D] border border-slate-200 dark:border-[#243044] hover:border-blue-500/45 dark:hover:border-blue-400/45 transition-[transform,border-color] duration-200 ease-out hover:-translate-y-0.5 overflow-hidden flex flex-col"
                    >
                      <div className="w-full aspect-[4/3] sm:aspect-[4/4] max-h-[300px] bg-slate-200 dark:bg-[#111722] overflow-hidden relative">
                        {!hasImageError ? (
                          <img
                            src={resolvePublicAssetUrl(dev.photoPath)}
                            alt={dev.alt}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) => ({ ...prev, [dev.id]: true }))
                            }
                            className={`w-full h-full object-cover ${dev.objectPosition} block transition-transform duration-300 ease-out group-hover:scale-[1.02]`}
                            loading="eager"
                            decoding="async"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 dark:bg-[#141B28] text-slate-500 dark:text-slate-400 gap-2">
                            <div className="w-16 h-16 rounded-full bg-slate-200 dark:bg-[#1E293B] border border-slate-300 dark:border-[#2B3950] flex items-center justify-center text-lg font-bold text-slate-700 dark:text-slate-200">
                              {dev.initials}
                            </div>
                            <span className="text-xs font-medium">Developer Portrait</span>
                          </div>
                        )}
                      </div>

                      <div className="px-5 py-4 flex items-center justify-between gap-3 border-t border-slate-200 dark:border-[#243044]">
                        <div className="min-w-0">
                          <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
                            {dev.name}
                          </h3>
                          <p className="text-xs sm:text-sm font-medium text-blue-600 dark:text-blue-400 mt-0.5">
                            {dev.role}
                          </p>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Primary Action Footer */}
          <div
            className={`px-6 sm:px-8 lg:px-10 py-5 bg-slate-50/70 dark:bg-[#111722] border-t border-slate-200 dark:border-[#243044] flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-[opacity,transform] duration-250 ease-out ${
              isExitingContent ? 'opacity-0 translate-y-2' : 'opacity-100 translate-y-0'
            }`}
          >
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              Thanks for being here. Ready to open your counter workspace.
            </p>
            <button
              type="button"
              onClick={handleEnter}
              disabled={phase !== 'idle'}
              autoFocus
              className={`inline-flex items-center justify-center gap-2 h-11 px-6 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-[transform,opacity,background-color] duration-150 ease-out cursor-pointer shrink-0 whitespace-nowrap disabled:cursor-default ${
                phase === 'pressing'
                  ? 'scale-[0.95] bg-blue-700'
                  : isExitingContent
                    ? 'scale-95 opacity-0 translate-y-1.5'
                    : 'scale-100 opacity-100'
              }`}
            >
              <span>Let&apos;s Go</span>
              <ArrowRight
                className={`w-4 h-4 transition-transform duration-150 ${
                  phase === 'pressing' ? 'translate-x-0.5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </main>
      </div>

      {/* Brief Centered Official PrintDesk Logo Focus Stage */}
      <div
        aria-hidden={!showLogoFocusStage}
        className={`fixed inset-0 flex flex-col items-center justify-center gap-3.5 pointer-events-none transition-[opacity,transform] duration-300 ease-out ${
          phase === 'logo_focus'
            ? 'opacity-100 scale-100'
            : phase === 'revealing_dashboard'
              ? 'opacity-0 scale-[1.04]'
              : 'opacity-0 scale-90'
        }`}
      >
        <PrintDeskLogo size="lg" className="shadow-sm" />
        <div className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
          PrintDesk
        </div>
      </div>
    </div>
  );
};
