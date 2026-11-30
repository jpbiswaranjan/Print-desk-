import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { PrintDeskLogo } from './PrintDeskLogo';
import { saveStoredOperatorUsername } from './OperatorGreeting';

interface VisitorOnboardingModalProps {
  onComplete: (name: string) => void;
}

export const VisitorOnboardingModal: React.FC<VisitorOnboardingModalProps> = ({ onComplete }) => {
  const [nameInput, setNameInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameInput.trim().replace(/\s+/g, ' ');
    if (!cleaned) {
      setError('Please enter your name to continue.');
      return;
    }
    setError(null);
    const saved = saveStoredOperatorUsername(cleaned);
    setLeaving(true);
    window.setTimeout(() => {
      onComplete(saved);
    }, 180);
  };

  return (
    <div
      className={`fixed inset-0 z-50 bg-[#F3F5F8] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 flex items-center justify-center p-4 sm:p-6 overflow-y-auto transition-opacity duration-200 ease-out ${
        leaving ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        className={`w-full max-w-md bg-white dark:bg-[#141B28] border border-slate-200 dark:border-[#243044] rounded-2xl p-6 sm:p-8 shadow-sm transition-[opacity,transform] duration-200 ease-out ${
          leaving ? 'opacity-0 scale-[0.98]' : 'opacity-100 scale-100'
        }`}
      >
        <div className="flex items-center gap-3 mb-7">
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

        <div className="space-y-2 mb-6">
          <h1
            id="onboarding-title"
            className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance"
          >
            What should we call you?
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Enter your name to personalize your PrintDesk welcome and counter workspace.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label
              htmlFor="visitor-display-name"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Display Name
            </label>
            <input
              id="visitor-display-name"
              type="text"
              autoFocus
              autoComplete="name"
              maxLength={40}
              value={nameInput}
              onChange={(e) => {
                setNameInput(e.target.value);
                if (error && e.target.value.trim()) setError(null);
              }}
              placeholder="e.g. Rahul"
              className={`w-full h-11 px-3.5 text-sm rounded-lg bg-slate-50 dark:bg-[#0D1117] border text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none transition-colors ${
                error
                  ? 'border-red-500 focus:border-red-500'
                  : 'border-slate-300 dark:border-[#2B3950] focus:border-blue-600'
              }`}
            />
            {error && (
              <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={!nameInput.trim()}
            className="w-full h-11 px-5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>Get Started</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <p className="mt-5 pt-4 border-t border-slate-200 dark:border-[#243044] text-xs text-slate-500 dark:text-slate-400">
          Saved on this browser for your greetings. You can change your name anytime in Settings.
        </p>
      </div>
    </div>
  );
};
