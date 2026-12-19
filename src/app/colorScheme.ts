import { localStorageColorSchemeManager } from "@mantine/core";

/**
 * The theme's persistence keys and Mantine's storage adapter, in one place
 * (#270).
 *
 * Dark in this app is two layers (#246), and both have to move together:
 *
 * - `data-theme="dark"` on `<html>` selects the custom token block in
 *   `src/styles.css` (`:root[data-theme="dark"]`, #197). It is persisted under
 *   `tatu-theme`.
 * - `data-mantine-color-scheme="dark"` on `<html>` selects Mantine's own dark
 *   palette. Mantine owns it and persists it under
 *   `mantine-color-scheme-value` through `localStorageColorSchemeManager`.
 *
 * `main.tsx` hands the manager below to `MantineProvider` and `ThemeToggle`
 * writes through the same instance, so the provider and the toggle can never
 * drift onto different keys.
 */

/** The app's own key for the custom token layer. */
export const THEME_KEY = "tatu-theme";

/** Mantine's default key — named here so the visual harness (#246) and the
 * tests can seed it without hard-coding the string a second time. */
export const MANTINE_COLOR_SCHEME_KEY = "mantine-color-scheme-value";

export type Theme = "light" | "dark";

/**
 * Mantine's storage adapter, built once. Passing it explicitly matters: when
 * the `colorSchemeManager` prop is omitted Mantine constructs a fresh manager
 * on every provider render, which makes every consumer's callbacks change
 * identity with it.
 */
export const colorSchemeManager = localStorageColorSchemeManager({
  key: MANTINE_COLOR_SCHEME_KEY,
});

/** Narrows an unknown value to the two themes this app ships. */
export function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

/**
 * A storage read that survives a blocked store (private mode, a quota error):
 * Mantine's own manager swallows those too, and a missing value simply means
 * "no explicit choice yet".
 */
function readStored(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * The explicit choice already on disk, if there is one.
 *
 * `tatu-theme` wins over Mantine's key because it is the app's own. Mantine's
 * key is read as well so a choice made before the toggle reached the shell —
 * or seeded by the visual harness (`e2e/visual.spec.ts`), which writes exactly
 * that key — is adopted rather than overwritten on the next mount.
 */
export function readStoredTheme(): Theme | null {
  const app = readStored(THEME_KEY);
  if (isTheme(app)) return app;
  const mantine = readStored(MANTINE_COLOR_SCHEME_KEY);
  return isTheme(mantine) ? mantine : null;
}

/** Writes the app's own key; a blocked store loses the choice, not the theme. */
export function writeStoredTheme(theme: Theme): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Best effort — `data-theme` still flips for this session.
  }
}

/**
 * Where a fresh mount starts: the stored choice, else the OS preference, else
 * light — the same value Mantine's provider falls back to when nothing is
 * stored, so the two layers begin in agreement.
 */
export function resolveInitialTheme(): Theme {
  const stored = readStoredTheme();
  if (stored) return stored;
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "light";
}
