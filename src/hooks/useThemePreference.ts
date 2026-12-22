import { useCallback, useEffect, useState } from 'react';
import { ThemeMode } from '../types';

const THEME_MODE_KEY = 'mouv49_theme_mode';
const LEGACY_DARK_KEY = 'irigo_dark_mode';

export function isNightHour(date = new Date()): boolean {
  const h = date.getHours();
  return h >= 19 || h < 7;
}

function getInitialThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'auto';
  try {
    const saved = localStorage.getItem(THEME_MODE_KEY);
    if (saved === 'auto' || saved === 'light' || saved === 'dark') {
      return saved;
    }
    const legacy = localStorage.getItem(LEGACY_DARK_KEY);
    if (legacy === 'true') return 'dark';
    if (legacy === 'false') return 'light';
  } catch {}
  return 'auto';
}

export function resolveDarkMode(mode: ThemeMode, date = new Date()): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return isNightHour(date);
}

export function useThemePreference() {
  const [themeMode, setThemeModeState] = useState<ThemeMode>(getInitialThemeMode);
  const [darkMode, setDarkMode] = useState<boolean>(() => resolveDarkMode(getInitialThemeMode()));

  const syncResolved = useCallback((mode: ThemeMode) => {
    setDarkMode(resolveDarkMode(mode));
  }, []);

  const setThemeMode = useCallback(
    (mode: ThemeMode) => {
      setThemeModeState(mode);
      syncResolved(mode);
      try {
        localStorage.setItem(THEME_MODE_KEY, mode);
        if (mode === 'auto') localStorage.removeItem(LEGACY_DARK_KEY);
        else localStorage.setItem(LEGACY_DARK_KEY, String(mode === 'dark'));
      } catch {}
    },
    [syncResolved]
  );

  const toggleDarkMode = useCallback(() => {
    setThemeMode(darkMode ? 'light' : 'dark');
  }, [darkMode, setThemeMode]);

  // Apply Tailwind `dark` class
  useEffect(() => {
    if (darkMode) document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
  }, [darkMode]);

  // Auto-transition at 19:00 and 07:00 local time + when tab returns to foreground
  useEffect(() => {
    if (themeMode !== 'auto') return;
    syncResolved('auto');

    const checkSchedule = () => syncResolved('auto');
    const timer = window.setInterval(checkSchedule, 30_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') checkSchedule();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [themeMode, syncResolved]);

  return { themeMode, darkMode, setThemeMode, toggleDarkMode };
}
