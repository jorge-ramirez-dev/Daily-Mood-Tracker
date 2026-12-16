import { useCallback, useEffect, useState } from "react";
import { THEME_STORAGE_KEY, oppositeTheme, parseStoredTheme, resolveTheme, type TTheme } from "../utils/theme";

const DARK_QUERY = "(prefers-color-scheme: dark)";

const readStoredTheme = (): TTheme | null => {
  try {
    return parseStoredTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
};

const systemPrefersDark = () => window.matchMedia?.(DARK_QUERY).matches ?? false;

/**
 * Light/dark theme. Follows the operating system until the user picks one with
 * the toggle; from then on their choice is remembered on this device.
 */
export const useTheme = () => {
  const [theme, setTheme] = useState<TTheme>(() => resolveTheme(readStoredTheme(), systemPrefersDark()));

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    const query = window.matchMedia?.(DARK_QUERY);
    if (!query) return;
    const followSystem = (event: MediaQueryListEvent) => {
      if (readStoredTheme() === null) setTheme(event.matches ? "dark" : "light");
    };
    query.addEventListener("change", followSystem);
    return () => query.removeEventListener("change", followSystem);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next = oppositeTheme(current);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Storage unavailable: the choice still applies for this visit.
      }
      return next;
    });
  }, []);

  return { theme, toggleTheme };
};
