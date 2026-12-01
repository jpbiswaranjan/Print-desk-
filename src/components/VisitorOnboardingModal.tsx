import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, Check } from 'lucide-react';
import { PrintDeskLogo } from './PrintDeskLogo';
import { getTimeBasedGreeting, saveStoredOperatorUsername } from './OperatorGreeting';
import { SiteFooter, type FooterWorkspaceSection, type LegalRoutePath } from './SiteFooter';
import { useShortcuts } from '../context/ShortcutContext';

interface VisitorOnboardingModalProps {
  onComplete: (name: string) => void;
  onNavigateAdmin?: () => void;
  onNavigateLegal?: (path: LegalRoutePath) => void;
}

type ModalPhase = 'entering' | 'idle' | 'confirming' | 'exiting';

const MAX_NAME_LENGTH = 40;

export const VisitorOnboardingModal: React.FC<VisitorOnboardingModalProps> = ({
  onComplete,
  onNavigateAdmin,
  onNavigateLegal,
}) => {
  const { setHelpOpen } = useShortcuts();
  const [nameInput, setNameInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shakeCount, setShakeCount] = useState(0);
  const [phase, setPhase] = useState<ModalPhase>('entering');
  const [confirmedName, setConfirmedName] = useState('');

  const inputRef = useRef<HTMLInputElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const submittedRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  const greetingPrefix = getTimeBasedGreeting();

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      setPhase('idle');
      inputRef.current?.focus();
    });

    return () => {
      window.cancelAnimationFrame(raf);
      for (const id of timersRef.current) {
        window.clearTimeout(id);
      }
      timersRef.current = [];
    };
  }, []);

  const cleanedPreview = nameInput.trim().replace(/\s+/g, ' ');
  const isTransitioningOut = phase === 'confirming' || phase === 'exiting';

  const triggerValidationError = (message: string) => {
    setError(message);
    setShakeCount((c) => c + 1);
    inputRef.current?.focus();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittedRef.current) return;

    const cleaned = nameInput.trim().replace(/\s+/g, ' ');
    if (cleaned.length === 0) {
      triggerValidationError('Please enter your name before continuing.');
      return;
    }

    submittedRef.current = true;
    setError(null);
    const saved = saveStoredOperatorUsername(cleaned);
    setConfirmedName(saved);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setPhase('exiting');
      const t = window.setTimeout(() => onComplete(saved), 60);
      timersRef.current = [t];
      return;
    }

    setPhase('confirming');

    const t1 = window.setTimeout(() => {
      setPhase('exiting');
    }, 150);

    const t2 = window.setTimeout(() => {
      onComplete(saved);
    }, 430);

    timersRef.current = [t1, t2];
  };

  const isEntering = phase === 'entering';
  const isExiting = phase === 'exiting';
  const isConfirming = phase === 'confirming';

  const handleFooterWorkspaceAttempt = (_section: FooterWorkspaceSection) => {
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    triggerValidationError('Enter your display name above first to open the PrintDesk workspace.');
  };

  const handleScrollToTop = () => {
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    inputRef.current?.focus();
  };

  return (
    <div
      ref={scrollContainerRef}
      className={`pd-canvas-bg fixed inset-0 z-50 bg-[#F3F5F8] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 overflow-y-auto overflow-x-hidden transition-opacity duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
        isExiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="min-h-full w-full flex flex-col">
        <div
          id="intro-top"
          className="min-h-[100dvh] w-full flex items-center justify-center p-3 sm:p-5"
        >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        aria-describedby="onboarding-description"
        className={`pd-card-3d w-full max-w-lg bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-2xl overflow-hidden transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
          isEntering
            ? 'opacity-0 translate-y-2 scale-[0.985]'
            : isExiting
              ? 'opacity-0 -translate-y-2 scale-[0.975]'
              : 'opacity-100 translate-y-0 scale-100'
        }`}
      >
        {/* Top Brand & Live Greeting Bar — Matches CreatorIntroScreen */}
        <div className="px-6 sm:px-8 pt-6 pb-5 border-b border-slate-200 dark:border-[#243044] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <PrintDeskLogo size="md" />
            <div className="min-w-0">
              <div className="text-base font-bold tracking-tight text-slate-900 dark:text-white leading-none">
                PrintDesk
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                Cyber Café Print Management
              </div>
            </div>
          </div>

          <div
            aria-live="polite"
            className="hidden sm:block text-right text-xs text-slate-500 dark:text-slate-400 truncate max-w-[190px]"
          >
            {cleanedPreview ? (
              <span>
                {greetingPrefix},{' '}
                <span className="font-semibold text-slate-900 dark:text-white">
                  {cleanedPreview}
                </span>
              </span>
            ) : (
              <span>First-time setup</span>
            )}
          </div>
        </div>

        {/* Main Prompt & Mandatory Name Form */}
        <form onSubmit={handleSubmit} noValidate>
          <div className="px-6 sm:px-8 py-6 sm:py-7 space-y-6">
            <div className="space-y-2">
              <h1
                id="onboarding-title"
                className="text-2xl sm:text-[26px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight text-balance"
              >
                What should we call you?
              </h1>
              <p
                id="onboarding-description"
                className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed"
              >
                Enter your name to personalize your PrintDesk welcome screen and counter workspace.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="visitor-display-name"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Display Name
                </label>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {nameInput.length > 0 ? `${nameInput.length}/${MAX_NAME_LENGTH}` : 'Required'}
                </span>
              </div>

              <div key={shakeCount} className={shakeCount > 0 && error ? 'animate-input-nudge' : ''}>
                <input
                  ref={inputRef}
                  id="visitor-display-name"
                  name="displayName"
                  type="text"
                  required
                  aria-required="true"
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'visitor-name-error' : 'visitor-name-hint'}
                  autoComplete="name"
                  maxLength={MAX_NAME_LENGTH}
                  disabled={isTransitioningOut}
                  value={nameInput}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setNameInput(nextVal);
                    if (error && nextVal.trim().length > 0) {
                      setError(null);
                    }
                  }}
                  placeholder="Enter your name (e.g. Rahul)"
                  className={`w-full h-11 px-3.5 text-sm font-medium rounded-lg bg-slate-50 dark:bg-[#0D1117] border text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 transition-colors disabled:opacity-70 ${
                    error
                      ? 'border-red-500 dark:border-red-500 focus-visible:border-red-500 focus-visible:ring-red-500/20'
                      : 'border-slate-300 dark:border-[#2B3950] focus-visible:border-blue-600 focus-visible:ring-blue-600/20'
                  }`}
                />
              </div>

              {error ? (
                <p
                  id="visitor-name-error"
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400"
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </p>
              ) : (
                <p
                  id="visitor-name-hint"
                  className="text-xs text-slate-500 dark:text-slate-400"
                >
                  {cleanedPreview
                    ? `Your workspace will greet you as "${greetingPrefix}, ${cleanedPreview}".`
                    : 'Your name is saved on this browser and can be edited anytime in Settings.'}
                </p>
              )}
            </div>
          </div>

          {/* Primary Action Footer — Matches CreatorIntroScreen */}
          <div className="px-6 sm:px-8 py-4 sm:py-5 bg-slate-50/70 dark:bg-[#111722] border-t border-slate-200 dark:border-[#243044] flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Stored locally for greetings only.
            </span>

            <button
              type="submit"
              disabled={isTransitioningOut}
              className={`h-11 px-6 rounded-lg text-sm font-semibold text-white inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default ${
                isConfirming || isExiting
                  ? 'pd-success-pop bg-emerald-600'
                  : 'pd-btn-primary'
              }`}
            >
              {isConfirming || isExiting ? (
                <>
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Welcome, {confirmedName.split(' ')[0]}</span>
                </>
              ) : (
                <>
                  <span>Get Started</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </form>
      </div>
        </div>

        {/* Seamless Premium Footer at the bottom of the first-time intro page */}
        <SiteFooter
          onNavigateWorkspace={handleFooterWorkspaceAttempt}
          onNavigateAdmin={onNavigateAdmin}
          onNavigateLegal={onNavigateLegal}
          onOpenShortcuts={() => setHelpOpen(true)}
          onScrollToSection={handleScrollToTop}
          hiddenDuringTransition={isConfirming || isExiting}
        />
      </div>
    </div>
  );
};
