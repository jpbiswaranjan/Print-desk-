import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  CREATOR_PORTRAIT_PATH,
  PRINTDESK_OFFICIAL_LOGO_PATH,
  PrintDeskLogo,
  resolvePublicAssetUrl,
} from './PrintDeskLogo';

export { CREATOR_PORTRAIT_PATH, PRINTDESK_OFFICIAL_LOGO_PATH };

type TransitionPhase =
  | 'idle'
  | 'pressing'
  | 'exiting_content'
  | 'logo_focus'
  | 'revealing_dashboard';

interface CreatorIntroScreenProps {
  onBeginEnter: () => void;
  onRevealDashboard: () => void;
  onContinue: () => void;
}

export const CreatorIntroScreen: React.FC<CreatorIntroScreenProps> = ({
  onBeginEnter,
  onRevealDashboard,
  onContinue,
}) => {
  const [phase, setPhase] = useState<TransitionPhase>('idle');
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

    // 1. Subtle button press response
    setPhase('pressing');

    // 2. Button exits + creator photo & intro text fade out smoothly; begin mounting dashboard underneath
    const t1 = window.setTimeout(() => {
      setPhase('exiting_content');
      onBeginEnter();
    }, 120);

    // 3. Official PrintDesk logo becomes brief visual focus with subtle scale
    const t2 = window.setTimeout(() => {
      setPhase('logo_focus');
    }, 420);

    // 4. Smoothly crossfade out overlay while dashboard fades in cleanly underneath
    const t3 = window.setTimeout(() => {
      setPhase('revealing_dashboard');
      onRevealDashboard();
    }, 880);

    // 5. Unmount overlay once crossfade finishes
    const t4 = window.setTimeout(() => {
      onContinue();
    }, 1220);

    timersRef.current = [t1, t2, t3, t4];
  };

  const isExitingContent =
    phase === 'exiting_content' || phase === 'logo_focus' || phase === 'revealing_dashboard';
  const showLogoFocusStage = phase === 'logo_focus' || phase === 'revealing_dashboard';
  const isRevealingDashboard = phase === 'revealing_dashboard';

  return (
    <div
      className={`fixed inset-0 z-50 bg-[#F3F5F8] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 flex items-center justify-center p-4 sm:p-6 transition-opacity duration-300 ease-out ${
        isRevealingDashboard ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Main Creator Introduction Card */}
      <main
        aria-label="Welcome to PrintDesk"
        className={`w-full max-w-4xl bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-2xl overflow-hidden shadow-sm grid grid-cols-1 md:grid-cols-12 transition-[opacity,transform] duration-300 ease-out ${
          showLogoFocusStage
            ? 'opacity-0 scale-[0.97] pointer-events-none'
            : 'opacity-100 scale-100'
        }`}
      >
        {/* Left Column: Creator Portrait (Exact Uploaded Photo, Natural 3:4 Framing) */}
        <div
          className={`md:col-span-5 bg-slate-100 dark:bg-[#0E131D] border-b md:border-b-0 md:border-r border-slate-200 dark:border-[#243044] flex items-center justify-center p-4 sm:p-5 transition-[opacity,transform] duration-300 ease-out ${
            isExitingContent ? 'opacity-0 -translate-y-1.5 scale-[0.985]' : 'opacity-100 translate-y-0 scale-100'
          }`}
        >
          <div className="w-full max-w-[320px] md:max-w-none aspect-[3/4] rounded-xl overflow-hidden border border-slate-200 dark:border-[#243044] bg-slate-200 dark:bg-[#111722]">
            <img
              src={resolvePublicAssetUrl(CREATOR_PORTRAIT_PATH)}
              alt="Jpbiswaranjan, creator of PrintDesk"
              className="w-full h-full object-cover object-center block"
              loading="eager"
              decoding="async"
            />
          </div>
        </div>

        {/* Right Column: Official PrintDesk Logo, Creator Intro & Action */}
        <div className="md:col-span-7 p-6 sm:p-9 lg:p-10 flex flex-col justify-between gap-7">
          {/* Official PrintDesk Logo & App Name (Exact Supplied Image Asset) */}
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

          {/* Main Introduction Content */}
          <div
            className={`space-y-5 transition-[opacity,transform] duration-300 ease-out ${
              isExitingContent ? 'opacity-0 -translate-y-1.5' : 'opacity-100 translate-y-0'
            }`}
          >
            <div className="space-y-2">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
                Welcome to PrintDesk
              </h1>
              <p className="text-sm sm:text-[15px] font-semibold text-blue-600 dark:text-blue-400">
                Created by Jpbiswaranjan
              </p>
            </div>

            <blockquote className="p-4 sm:p-5 rounded-xl bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-[#243044] border-l-4 border-l-blue-600">
              <p className="text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-slate-200">
                &ldquo;Built with a vision to make document handling and printing simpler, smarter,
                and more convenient.&rdquo;
              </p>
            </blockquote>

            <p className="text-sm text-slate-600 dark:text-slate-400">Thanks for being here.</p>
          </div>

          {/* Primary Action Bar */}
          <div
            className={`pt-4 border-t border-slate-200 dark:border-[#243044] flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-[opacity,transform] duration-250 ease-out ${
              isExitingContent ? 'opacity-0 translate-y-2' : 'opacity-100 translate-y-0'
            }`}
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Ready to open your counter workspace
            </div>
            <button
              type="button"
              onClick={handleEnter}
              disabled={phase !== 'idle'}
              autoFocus
              className={`inline-flex items-center justify-center gap-2 h-11 px-6 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-[transform,opacity,background-color] duration-150 ease-out cursor-pointer shrink-0 disabled:cursor-default ${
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
        </div>
      </main>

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
