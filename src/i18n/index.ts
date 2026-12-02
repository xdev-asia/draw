import { create } from 'zustand';
import { en } from './en';
import { vi } from './vi';

export type Lang = 'vi' | 'en';
export type Key = keyof typeof vi;

const DICTS: Record<Lang, Record<Key, string>> = { vi, en };
const KEY = 'xdev-draw:lang';

function initial(): Lang {
  const fromHost = new URLSearchParams(location.search).get('lang');
  if (fromHost === 'vi' || fromHost === 'en') return fromHost;
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'vi' || v === 'en') return v;
  } catch {
    /* storage blocked */
  }
  return navigator.language?.toLowerCase().startsWith('vi') ? 'vi' : 'en';
}

interface LangState {
  lang: Lang;
  setLang(lang: Lang): void;
}

export const useLang = create<LangState>((set) => ({
  lang: initial(),
  setLang(lang) {
    try {
      localStorage.setItem(KEY, lang);
    } catch {
      /* the choice just is not remembered */
    }
    document.documentElement.lang = lang;
    set({ lang });
  },
}));
document.documentElement.lang = useLang.getState().lang;

/** `{name}` placeholders are filled from `vars`. */
function format(s: string, vars?: Record<string, string | number>): string {
  return vars ? s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`)) : s;
}

export type T = (key: Key, vars?: Record<string, string | number>) => string;

const make = (lang: Lang): T => (key, vars) => format(DICTS[lang][key] ?? DICTS.vi[key] ?? key, vars);

/** Strings for components: re-renders when the language changes. */
export function useT(): T {
  return make(useLang((s) => s.lang));
}

/** Strings outside React (toasts from callbacks, thrown errors). */
export const t: T = (key, vars) => make(useLang.getState().lang)(key, vars);

export const lang = () => useLang.getState().lang;

/** Strings in a given language whatever the UI is in (Run flow speaking English in a Vietnamese UI); English otherwise. */
export const tIn = (code: string): T => make(code === 'vi' ? 'vi' : 'en');
