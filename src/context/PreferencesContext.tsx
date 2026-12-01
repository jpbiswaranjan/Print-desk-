import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type ThemeMode = 'dark' | 'light';
export type AccentPalette = 'blue' | 'indigo' | 'teal' | 'emerald' | 'amber';
export type BackgroundAppearance = 'clean' | 'ambient';
export type CardStyleMode = 'elevated-3d' | 'glass' | 'flat';
export type DensityMode = 'comfortable' | 'compact';
export type MotionIntensity = 'full' | 'reduced' | 'minimal';

export interface UiPreferences {
  theme: ThemeMode;
  accent: AccentPalette;
  backgroundStyle: BackgroundAppearance;
  cardStyle: CardStyleMode;
  density: DensityMode;
  motionIntensity: MotionIntensity;
  sidebarCollapsed: boolean;
  showClockWidget: boolean;
  showHistorySection: boolean;
}

export const THEME_STORAGE_KEY = 'printdesk_theme';
const PREFS_STORAGE_KEY = 'printdesk_ui_preferences';

function detectOsReducedMotion(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    );
  } catch {
    return false;
  }
}

export function getDefaultPreferences(): UiPreferences {
  return {
    theme: 'dark',
    accent: 'blue',
    backgroundStyle: 'ambient',
    cardStyle: 'elevated-3d',
    density: 'comfortable',
    motionIntensity: detectOsReducedMotion() ? 'reduced' : 'full',
    sidebarCollapsed: false,
    showClockWidget: true,
    showHistorySection: true,
  };
}

function loadStoredPreferences(): UiPreferences {
  const defaults = getDefaultPreferences();
  try {
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === 'light' || savedTheme === 'dark') {
      defaults.theme = savedTheme;
    }

    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<UiPreferences>;

    return {
      theme:
        parsed.theme === 'light' || parsed.theme === 'dark' ? parsed.theme : defaults.theme,
      accent:
        parsed.accent === 'blue' ||
        parsed.accent === 'indigo' ||
        parsed.accent === 'teal' ||
        parsed.accent === 'emerald' ||
        parsed.accent === 'amber'
          ? parsed.accent
          : defaults.accent,
      backgroundStyle:
        parsed.backgroundStyle === 'clean' || parsed.backgroundStyle === 'ambient'
          ? parsed.backgroundStyle
          : defaults.backgroundStyle,
      cardStyle:
        parsed.cardStyle === 'elevated-3d' ||
        parsed.cardStyle === 'glass' ||
        parsed.cardStyle === 'flat'
          ? parsed.cardStyle
          : defaults.cardStyle,
      density:
        parsed.density === 'comfortable' || parsed.density === 'compact'
          ? parsed.density
          : defaults.density,
      motionIntensity:
        parsed.motionIntensity === 'full' ||
        parsed.motionIntensity === 'reduced' ||
        parsed.motionIntensity === 'minimal'
          ? parsed.motionIntensity
          : defaults.motionIntensity,
      sidebarCollapsed:
        typeof parsed.sidebarCollapsed === 'boolean'
          ? parsed.sidebarCollapsed
          : defaults.sidebarCollapsed,
      showClockWidget:
        typeof parsed.showClockWidget === 'boolean'
          ? parsed.showClockWidget
          : defaults.showClockWidget,
      showHistorySection:
        typeof parsed.showHistorySection === 'boolean'
          ? parsed.showHistorySection
          : defaults.showHistorySection,
    };
  } catch {
    return defaults;
  }
}

function applyPreferencesToDom(prefs: UiPreferences): void {
  const root = document.documentElement;
  root.classList.toggle('dark', prefs.theme === 'dark');
  root.dataset.accent = prefs.accent;
  root.dataset.bgStyle = prefs.backgroundStyle;
  root.dataset.cardStyle = prefs.cardStyle;
  root.dataset.density = prefs.density;
  root.dataset.motion = prefs.motionIntensity;
}

interface PreferencesContextValue {
  preferences: UiPreferences;
  updatePreferences: (patch: Partial<UiPreferences>) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => ThemeMode;
  toggleSidebar: () => void;
  resetPreferences: () => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [preferences, setPreferences] = useState<UiPreferences>(loadStoredPreferences);

  useEffect(() => {
    applyPreferencesToDom(preferences);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, preferences.theme);
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // ignore storage errors
    }
  }, [preferences]);

  const updatePreferences = useCallback((patch: Partial<UiPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
  }, []);

  const setTheme = useCallback((theme: ThemeMode) => {
    setPreferences((prev) => (prev.theme === theme ? prev : { ...prev, theme }));
  }, []);

  const toggleTheme = useCallback((): ThemeMode => {
    let nextTheme: ThemeMode = 'dark';
    setPreferences((prev) => {
      nextTheme = prev.theme === 'dark' ? 'light' : 'dark';
      return { ...prev, theme: nextTheme };
    });
    return nextTheme;
  }, []);

  const toggleSidebar = useCallback(() => {
    setPreferences((prev) => ({ ...prev, sidebarCollapsed: !prev.sidebarCollapsed }));
  }, []);

  const resetPreferences = useCallback(() => {
    setPreferences(getDefaultPreferences());
  }, []);

  return (
    <PreferencesContext.Provider
      value={{
        preferences,
        updatePreferences,
        setTheme,
        toggleTheme,
        toggleSidebar,
        resetPreferences,
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
};

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used inside PreferencesProvider');
  }
  return ctx;
}
