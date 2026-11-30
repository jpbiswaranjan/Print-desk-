import React, { useEffect, useRef, useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';

export const OPERATOR_USERNAME_STORAGE_KEY = 'printdesk_operator_username';
export const USERNAME_UPDATED_EVENT = 'printdesk:username-updated';

export function getTimeBasedGreeting(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 5 && hour <= 11) return 'Good morning';
  if (hour >= 12 && hour <= 16) return 'Good afternoon';
  if (hour >= 17 && hour <= 20) return 'Good evening';
  return 'Good night';
}

export function loadVisitorDisplayName(): string {
  try {
    const saved = localStorage.getItem(OPERATOR_USERNAME_STORAGE_KEY);
    if (saved && saved.trim()) {
      return saved.trim().slice(0, 40);
    }
  } catch {
    // ignore storage access errors
  }
  return '';
}

export function hasCompletedVisitorOnboarding(): boolean {
  return loadVisitorDisplayName().length > 0;
}

export function loadStoredOperatorUsername(): string {
  return loadVisitorDisplayName();
}

export function saveStoredOperatorUsername(name: string): string {
  const cleaned = name.trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!cleaned) {
    return loadVisitorDisplayName();
  }
  try {
    localStorage.setItem(OPERATOR_USERNAME_STORAGE_KEY, cleaned);
    window.dispatchEvent(new Event(USERNAME_UPDATED_EVENT));
  } catch {
    // ignore storage access errors
  }
  return cleaned;
}

interface OperatorGreetingProps {
  username: string;
  onUsernameChange: (nextName: string) => void;
}

export const OperatorGreeting: React.FC<OperatorGreetingProps> = ({
  username,
  onUsernameChange,
}) => {
  const [greeting, setGreeting] = useState<string>(() => getTimeBasedGreeting());
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(username);
  const [error, setError] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const syncGreeting = () => {
      const next = getTimeBasedGreeting();
      setGreeting((curr) => (curr === next ? curr : next));
    };

    syncGreeting();
    const timer = window.setInterval(syncGreeting, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setDraft(username);
  }, [username]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const trimmedName = username.trim();
  const formattedGreeting = trimmedName ? `${greeting}, ${trimmedName}` : greeting;

  const commitEdit = () => {
    const cleaned = draft.trim();
    if (!cleaned) {
      setError(true);
      inputRef.current?.focus();
      return;
    }
    setError(false);
    onUsernameChange(cleaned);
    setEditing(false);
  };

  const cancelEdit = () => {
    setDraft(username);
    setError(false);
    setEditing(false);
  };

  if (editing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          commitEdit();
        }}
        className="flex items-center gap-1.5 pl-2.5 border-l border-slate-200 dark:border-[#243044]"
      >
        <input
          ref={inputRef}
          type="text"
          maxLength={40}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (error && e.target.value.trim()) setError(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') cancelEdit();
          }}
          placeholder="Your name"
          aria-label="Edit display name"
          className={`h-8 w-36 sm:w-44 px-2.5 text-xs font-medium rounded-md bg-slate-50 dark:bg-[#0D1117] border text-slate-900 dark:text-slate-100 focus:outline-none ${
            error
              ? 'border-red-500 focus:border-red-500'
              : 'border-slate-300 dark:border-[#2B3950] focus:border-blue-600'
          }`}
        />
        <button
          type="submit"
          className="h-8 w-8 inline-flex items-center justify-center rounded-md bg-blue-600 hover:bg-blue-500 text-white shrink-0"
          title="Save display name"
          aria-label="Save display name"
        >
          <Check className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={cancelEdit}
          className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-slate-300 dark:border-[#2B3950] bg-white dark:bg-[#141B28] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1C2536] shrink-0"
          title="Cancel"
          aria-label="Cancel editing display name"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </form>
    );
  }

  return (
    <div className="pl-2.5 sm:pl-3 border-l border-slate-200 dark:border-[#243044] flex items-center gap-2 min-w-0">
      <div className="text-right leading-tight min-w-0">
        <div
          className="text-xs sm:text-[13px] font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[190px] sm:max-w-[260px]"
          title={formattedGreeting}
        >
          {formattedGreeting}
        </div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
          Welcome back to PrintDesk
        </div>
      </div>
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="h-7 w-7 inline-flex items-center justify-center rounded-md border border-transparent hover:border-slate-300 dark:hover:border-[#2B3950] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#182132] shrink-0"
        title="Edit display name"
        aria-label="Edit display name"
      >
        <Pencil className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
