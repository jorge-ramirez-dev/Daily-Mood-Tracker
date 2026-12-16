export type TTheme = "light" | "dark";

// Also read by the inline script in index.html, which applies the theme before
// first paint. Keep the two in sync.
export const THEME_STORAGE_KEY = "mood-tracker.theme";

export const parseStoredTheme = (raw: string | null | undefined): TTheme | null =>
  raw === "light" || raw === "dark" ? raw : null;

// An explicit choice wins; otherwise follow the operating system.
export const resolveTheme = (stored: TTheme | null, systemPrefersDark: boolean): TTheme =>
  stored ?? (systemPrefersDark ? "dark" : "light");

export const oppositeTheme = (theme: TTheme): TTheme => (theme === "dark" ? "light" : "dark");
