import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

export type ShortcutCommandId =
  | 'shortcuts.help'
  | 'nav.queue'
  | 'nav.station_qr'
  | 'nav.local_import'
  | 'nav.printers'
  | 'nav.settings'
  | 'action.search'
  | 'action.quick_import'
  | 'action.refresh'
  | 'action.toggle_sidebar'
  | 'action.toggle_theme'
  | 'action.dismiss';

export type ShortcutCategory = 'Navigation' | 'Workspace Actions' | 'Interface';

export interface ShortcutDefinition {
  id: ShortcutCommandId;
  label: string;
  description: string;
  category: ShortcutCategory;
  defaultCombo: string;
  customizable: boolean;
  allowInInput?: boolean;
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  {
    id: 'shortcuts.help',
    label: 'Keyboard Shortcuts Guide',
    description: 'Open or close the interactive keyboard shortcut reference.',
    category: 'Interface',
    defaultCombo: 'Ctrl+/',
    customizable: true,
  },
  {
    id: 'nav.queue',
    label: 'Go to Print Queue',
    description: 'Jump directly to the main incoming print queue & counter QR dashboard.',
    category: 'Navigation',
    defaultCombo: 'Alt+H',
    customizable: true,
  },
  {
    id: 'nav.station_qr',
    label: 'Stations & Counter QR',
    description: 'Open permanent counter QR poster and registered PC stations.',
    category: 'Navigation',
    defaultCombo: 'Alt+Q',
    customizable: true,
  },
  {
    id: 'nav.local_import',
    label: 'Local File Import',
    description: 'Open the full local USB / desktop document & ID card importer.',
    category: 'Navigation',
    defaultCombo: 'Alt+F',
    customizable: true,
  },
  {
    id: 'nav.printers',
    label: 'Printer Routing',
    description: 'Open B&W and Color printer assignment controls.',
    category: 'Navigation',
    defaultCombo: 'Alt+P',
    customizable: true,
  },
  {
    id: 'nav.settings',
    label: 'Settings & Customization',
    description: 'Open station settings, appearance customization, and shortcut preferences.',
    category: 'Navigation',
    defaultCombo: 'Ctrl+,',
    customizable: true,
  },
  {
    id: 'action.search',
    label: 'Focus Queue Search',
    description: 'Switch to the print queue and focus the search filter input.',
    category: 'Workspace Actions',
    defaultCombo: 'Ctrl+K',
    customizable: true,
    allowInInput: true,
  },
  {
    id: 'action.quick_import',
    label: 'Quick Local Print Dialog',
    description: 'Open the quick modal to import and print a local file immediately.',
    category: 'Workspace Actions',
    defaultCombo: 'Alt+N',
    customizable: true,
  },
  {
    id: 'action.refresh',
    label: 'Refresh Queue & Cloud Status',
    description: 'Re-verify cloud connectivity and reload active print jobs.',
    category: 'Workspace Actions',
    defaultCombo: 'Alt+R',
    customizable: true,
  },
  {
    id: 'action.toggle_sidebar',
    label: 'Toggle Sidebar Rail',
    description: 'Collapse or expand the desktop navigation sidebar.',
    category: 'Interface',
    defaultCombo: 'Ctrl+B',
    customizable: true,
  },
  {
    id: 'action.toggle_theme',
    label: 'Toggle Dark / Light Theme',
    description: 'Switch instantly between Dark Mode and Light Mode.',
    category: 'Interface',
    defaultCombo: 'Alt+T',
    customizable: true,
  },
  {
    id: 'action.dismiss',
    label: 'Close Active Dialog / Overlay',
    description: 'Dismiss open dialogs, menus, or modals cleanly.',
    category: 'Interface',
    defaultCombo: 'Escape',
    customizable: false,
    allowInInput: true,
  },
];

const SHORTCUTS_STORAGE_KEY = 'printdesk_keyboard_shortcuts';

interface StoredShortcutState {
  enabled: boolean;
  overrides: Partial<Record<ShortcutCommandId, string>>;
}

const RESERVED_BROWSER_COMBOS = new Set([
  'Ctrl+W',
  'Ctrl+T',
  'Ctrl+N',
  'Ctrl+R',
  'Ctrl+L',
  'Ctrl+C',
  'Ctrl+V',
  'Ctrl+X',
  'Ctrl+A',
  'Ctrl+Z',
  'Ctrl+P',
  'Ctrl+S',
  'Ctrl+F',
]);

function normalizeKeyName(rawKey: string): string {
  if (!rawKey) return '';
  if (rawKey === ' ') return 'Space';
  if (rawKey === 'Esc' || rawKey === 'Escape') return 'Escape';
  if (rawKey.length === 1) {
    return rawKey.toUpperCase();
  }
  return rawKey;
}

export function eventToShortcutCombo(e: KeyboardEvent): string | null {
  const key = normalizeKeyName(e.key);
  if (!key || key === 'Control' || key === 'Meta' || key === 'Alt' || key === 'Shift') {
    return null;
  }

  if (key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
    return 'Escape';
  }

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  // Require at least one modifier for custom shortcuts so typing never triggers them accidentally
  if (parts.length === 0) return null;

  parts.push(key);
  return parts.join('+');
}

export function isReservedBrowserCombo(combo: string): boolean {
  return RESERVED_BROWSER_COMBOS.has(combo);
}

export function formatShortcutTokens(combo: string): string[] {
  const isMac =
    typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || '');
  return combo.split('+').map((part) => {
    if (part === 'Ctrl') return isMac ? '⌘' : 'Ctrl';
    if (part === 'Alt') return isMac ? '⌥' : 'Alt';
    if (part === 'Shift') return isMac ? '⇧' : 'Shift';
    if (part === 'Escape') return 'Esc';
    return part;
  });
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

function loadStoredShortcuts(): StoredShortcutState {
  try {
    const raw = localStorage.getItem(SHORTCUTS_STORAGE_KEY);
    if (!raw) return { enabled: true, overrides: {} };
    const parsed = JSON.parse(raw) as Partial<StoredShortcutState>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      overrides:
        parsed.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : {},
    };
  } catch {
    return { enabled: true, overrides: {} };
  }
}

interface ShortcutContextValue {
  enabled: boolean;
  setEnabled: (next: boolean) => void;
  bindings: Record<ShortcutCommandId, string>;
  definitions: ShortcutDefinition[];
  helpOpen: boolean;
  setHelpOpen: (open: boolean) => void;
  recording: boolean;
  setRecording: (active: boolean) => void;
  registerCommand: (id: ShortcutCommandId, handler: () => void) => () => void;
  updateBinding: (id: ShortcutCommandId, combo: string) => { ok: boolean; error?: string };
  findConflict: (id: ShortcutCommandId, combo: string) => ShortcutDefinition | null;
  resetBindings: () => void;
  getCombo: (id: ShortcutCommandId) => string;
}

const ShortcutContext = createContext<ShortcutContextValue | null>(null);

export const ShortcutProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [stored, setStored] = useState<StoredShortcutState>(loadStoredShortcuts);
  const [helpOpen, setHelpOpen] = useState(false);
  const [recording, setRecording] = useState(false);

  const handlersRef = useRef<Map<ShortcutCommandId, () => void>>(new Map());

  useEffect(() => {
    try {
      localStorage.setItem(SHORTCUTS_STORAGE_KEY, JSON.stringify(stored));
    } catch {
      // ignore storage errors
    }
  }, [stored]);

  const bindings = useMemo(() => {
    const map = {} as Record<ShortcutCommandId, string>;
    for (const def of SHORTCUT_DEFINITIONS) {
      map[def.id] = def.customizable && stored.overrides[def.id]
        ? (stored.overrides[def.id] as string)
        : def.defaultCombo;
    }
    return map;
  }, [stored.overrides]);

  const registerCommand = useCallback((id: ShortcutCommandId, handler: () => void) => {
    handlersRef.current.set(id, handler);
    return () => {
      if (handlersRef.current.get(id) === handler) {
        handlersRef.current.delete(id);
      }
    };
  }, []);

  const findConflict = useCallback(
    (id: ShortcutCommandId, combo: string): ShortcutDefinition | null => {
      for (const def of SHORTCUT_DEFINITIONS) {
        if (def.id !== id && bindings[def.id] === combo) {
          return def;
        }
      }
      return null;
    },
    [bindings]
  );

  const updateBinding = useCallback(
    (id: ShortcutCommandId, combo: string): { ok: boolean; error?: string } => {
      const def = SHORTCUT_DEFINITIONS.find((d) => d.id === id);
      if (!def || !def.customizable) {
        return { ok: false, error: 'This shortcut cannot be remapped.' };
      }
      if (isReservedBrowserCombo(combo)) {
        return {
          ok: false,
          error: `${combo} is reserved by the browser. Choose another key combination (e.g. Alt + key).`,
        };
      }
      const conflict = findConflict(id, combo);
      if (conflict) {
        return {
          ok: false,
          error: `${combo} is already assigned to "${conflict.label}".`,
        };
      }
      setStored((prev) => ({
        ...prev,
        overrides: {
          ...prev.overrides,
          [id]: combo,
        },
      }));
      return { ok: true };
    },
    [findConflict]
  );

  const setEnabled = useCallback((next: boolean) => {
    setStored((prev) => ({ ...prev, enabled: next }));
  }, []);

  const resetBindings = useCallback(() => {
    setStored((prev) => ({ ...prev, overrides: {} }));
  }, []);

  const getCombo = useCallback((id: ShortcutCommandId) => bindings[id], [bindings]);

  // Global centralized keyboard listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (recording || e.defaultPrevented) return;

      const combo = eventToShortcutCombo(e);
      if (!combo) return;

      // Always allow Escape to close shortcut help modal first
      if (combo === 'Escape' && helpOpen) {
        e.preventDefault();
        setHelpOpen(false);
        return;
      }

      if (!stored.enabled) return;

      const editingText = isEditableElement(e.target);

      for (const def of SHORTCUT_DEFINITIONS) {
        if (bindings[def.id] !== combo) continue;
        if (editingText && !def.allowInInput) {
          return;
        }

        if (def.id === 'shortcuts.help') {
          e.preventDefault();
          setHelpOpen((prev) => !prev);
          return;
        }

        const handler = handlersRef.current.get(def.id);
        if (handler) {
          e.preventDefault();
          handler();
        }
        return;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bindings, helpOpen, recording, stored.enabled]);

  return (
    <ShortcutContext.Provider
      value={{
        enabled: stored.enabled,
        setEnabled,
        bindings,
        definitions: SHORTCUT_DEFINITIONS,
        helpOpen,
        setHelpOpen,
        recording,
        setRecording,
        registerCommand,
        updateBinding,
        findConflict,
        resetBindings,
        getCombo,
      }}
    >
      {children}
    </ShortcutContext.Provider>
  );
};

export function useShortcuts(): ShortcutContextValue {
  const ctx = useContext(ShortcutContext);
  if (!ctx) {
    throw new Error('useShortcuts must be used inside ShortcutProvider');
  }
  return ctx;
}

export function useShortcutCommand(id: ShortcutCommandId, handler: () => void): void {
  const { registerCommand } = useShortcuts();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    return registerCommand(id, () => handlerRef.current());
  }, [id, registerCommand]);
}
