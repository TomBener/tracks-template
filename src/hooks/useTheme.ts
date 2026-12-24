import { useSyncExternalStore } from 'react';
import { MAP_TILE_STYLE_LIGHT, MAP_TILE_STYLE_DARK } from '@/utils/const';

export type Theme = 'light' | 'dark';

// Versions of this page up to and including a2e3f27 wrote the resolved theme
// back to localStorage on *every* load, so a visitor ended up with a stored
// value they never chose. Honouring that key would pin the site to whatever
// the OS happened to be on the first visit, so the manual choice now lives
// under its own key and the legacy one is thrown away on sight.
// The pre-paint bootstrap in index.html applies the same rule before React
// mounts; both key names are duplicated there.
const THEME_KEY = 'theme-preference';
const LEGACY_THEME_KEY = 'theme';

// A manual choice is remembered together with the OS scheme it was made
// against, so the override can expire once the OS itself flips.
type StoredTheme = { theme: Theme; system: Theme };

const darkQuery =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

/**
 * Reads the OS colour-scheme preference. Falls back to dark when unavailable.
 */
const getSystemTheme = (): Theme =>
  (darkQuery?.matches ?? true) ? 'dark' : 'light';

const readStoredTheme = (): StoredTheme | null => {
  try {
    localStorage.removeItem(LEGACY_THEME_KEY);
    const raw = localStorage.getItem(THEME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTheme>;
    const { theme, system } = parsed;
    if (
      (theme === 'dark' || theme === 'light') &&
      (system === 'dark' || system === 'light')
    ) {
      return { theme, system };
    }
  } catch {
    // private mode / blocked storage: just follow the OS
  }
  return null;
};

const clearStoredTheme = () => {
  try {
    localStorage.removeItem(THEME_KEY);
    localStorage.removeItem(LEGACY_THEME_KEY);
  } catch {
    // ignore
  }
};

const writeStoredTheme = (theme: Theme) => {
  try {
    const value: StoredTheme = { theme, system: getSystemTheme() };
    localStorage.setItem(THEME_KEY, JSON.stringify(value));
  } catch {
    // ignore
  }
};

/**
 * Resolves the effective theme: a manual choice wins, but only for as long as
 * the OS scheme has not changed since that choice was made. Once the OS flips,
 * the override is dropped and the page follows the system again.
 */
const resolveTheme = (): Theme => {
  const system = getSystemTheme();
  const stored = readStoredTheme();
  if (!stored) return system;
  if (stored.system === system) return stored.theme;
  clearStoredTheme();
  return system;
};

/*
 * The page's theme, kept in one place. It changes three ways:
 *
 * - the button in the header (setTheme): a choice, remembered
 * - the OS switching scheme: the choice made against the old scheme is
 *   dropped, and the page follows the OS
 * - another tab making or dropping a choice (the storage event)
 *
 * Each change goes onto <html data-theme> first, which the stylesheet, the
 * route colours (getRuntimeSingleColor) and the map's colours read, and
 * only then to the components, so they read the new colours in one render.
 */
let theme: Theme = 'dark';
// how many times the theme has changed since the page opened: colours
// worked out in JavaScript are keyed on it
let changes = 0;
const listeners = new Set<() => void>();

const show = (next: Theme) => {
  document.documentElement.setAttribute('data-theme', next);
  if (next === theme) return;
  theme = next;
  changes += 1;
  listeners.forEach((listener) => listener());
};

if (typeof window !== 'undefined') {
  theme = resolveTheme();
  document.documentElement.setAttribute('data-theme', theme);
  darkQuery?.addEventListener('change', (event) => {
    clearStoredTheme();
    show(event.matches ? 'dark' : 'light');
  });
  window.addEventListener('storage', (event) => {
    if (event.key === THEME_KEY) show(resolveTheme());
  });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The visitor's choice: remembered, and shown at once. */
export const setTheme = (next: Theme) => {
  writeStoredTheme(next);
  show(next);
};

const useCurrentTheme = () =>
  useSyncExternalStore(
    subscribe,
    () => theme,
    (): Theme => 'dark'
  );

/** The theme shown, and the function the header's button calls. */
export const useTheme = () => ({ theme: useCurrentTheme(), setTheme });

/** The map's tile style for the theme shown. */
export const useMapTheme = () =>
  useCurrentTheme() === 'dark' ? MAP_TILE_STYLE_DARK : MAP_TILE_STYLE_LIGHT;

/**
 * A number that goes up by one at each theme change, for colours worked out
 * in JavaScript (memo keys); 0 until the first change.
 */
export const useThemeChangeCounter = () =>
  useSyncExternalStore(
    subscribe,
    () => changes,
    () => 0
  );
