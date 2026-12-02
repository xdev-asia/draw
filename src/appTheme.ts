import { applyTheme, resolveTheme, watchSystemTheme, type ThemePreference } from '@xdev-asia/ui';
import { useEffect, useState } from 'react';

const KEY = 'xdev-draw:ui-theme';

function readPref(): ThemePreference {
  // VS Code passes its own theme so the editor matches the window.
  const fromHost = new URLSearchParams(location.search).get('theme');
  if (fromHost === 'dark' || fromHost === 'light') return fromHost;
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'dark' || v === 'light' || v === 'system') return v;
  } catch {
    /* storage blocked */
  }
  return 'dark';
}

const prefersDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

/** The app chrome theme (dark or light). The diagram has its own style, chosen in the top bar. */
export function useAppTheme() {
  const [pref, setPref] = useState<ThemePreference>(readPref);
  const [resolved, setResolved] = useState(() => resolveTheme(pref, prefersDark()));

  useEffect(() => {
    const apply = () => {
      const t = resolveTheme(pref, prefersDark());
      applyTheme(document.documentElement, t);
      setResolved(t);
    };
    apply();
    try {
      localStorage.setItem(KEY, pref);
    } catch {
      /* the choice just is not remembered */
    }
    return pref === 'system' ? watchSystemTheme(window.matchMedia.bind(window), apply) : undefined;
  }, [pref]);

  return { pref, setPref, resolved };
}
