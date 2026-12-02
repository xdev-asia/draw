import { toast } from '@xdev-asia/ui';
import { create } from 'zustand';
import { STATIC } from './env';
import { lang as uiLang, t } from './i18n';

/**
 * Subtitles and the spoken voice for Run flow. Two kinds of voice:
 * - the system's (the browser's speech synthesis): free and offline, but which languages exist depends on the
 *   machine (most Windows machines have no Vietnamese voice; Edge and macOS have natural ones);
 * - Piper voices served by the xdev-draw server (server/tts.ts): the same on every machine and in VS Code,
 *   Vietnamese included, downloaded once (about 63 MB each).
 */
interface NarrationState {
  subtitles: boolean;
  voice: boolean;
  /** 'auto': each line is read in the language its words are in. Otherwise every line is read in this language. */
  lang: string;
  /** The chosen voice per language: 'piper:<id>' or 'sys:<voiceURI>'. None: the best one there is. */
  voices: Record<string, string>;
  rate: number;
  set(p: Partial<Pick<NarrationState, 'subtitles' | 'voice' | 'lang' | 'voices' | 'rate'>>): void;
}

const KEY = 'xdev-draw:narration:v2';

function load() {
  const base = { subtitles: true, voice: false, lang: 'auto', voices: {} as Record<string, string>, rate: 1 };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? localStorage.getItem('xdev-draw:narration:v1') ?? 'null');
    if (v) {
      const voices: Record<string, string> = {};
      if (v.voices && typeof v.voices === 'object') for (const [k, x] of Object.entries(v.voices)) if (typeof x === 'string') voices[k] = x;
      return { subtitles: v.subtitles !== false, voice: !!v.voice, lang: typeof v.lang === 'string' ? v.lang : 'auto', voices, rate: Number(v.rate) || 1 };
    }
  } catch {
    /* defaults */
  }
  return base;
}

export const useNarration = create<NarrationState>((set, get) => ({
  ...load(),
  set(p) {
    set(p);
    const { subtitles, voice, lang, voices, rate } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ subtitles, voice, lang, voices, rate }));
    } catch {
      /* a convenience only */
    }
  },
}));

export const speechSupported = () => typeof window !== 'undefined' && ('speechSynthesis' in window || typeof Audio !== 'undefined');
const systemSpeech = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** Voices load asynchronously in Chrome; this resolves once the list is there (or after a short wait). */
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!systemSpeech()) return Promise.resolve([]);
  const now = speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 1500);
  });
}

/* ---------- Piper voices from the server ---------- */

export interface PiperVoice {
  id: string;
  lang: string;
  locale: string;
  language: string;
  region: string;
  name: string;
  quality: string;
  size: number;
  installed: boolean;
}

interface PiperState {
  supported: boolean;
  canInstall: boolean;
  loaded: boolean;
  voices: PiperVoice[];
  installing: Record<string, boolean>;
  load(): Promise<void>;
  /** Download a voice (once); true when it is ready. */
  install(id: string): Promise<boolean>;
}

/** The voice tried first for a language when nothing better is chosen. */
const PIPER_DEFAULT: Record<string, string> = { vi: 'vi_VN-vais1000-medium', en: 'en_US-lessac-medium', zh: 'zh_CN-huayan-medium', fr: 'fr_FR-siwis-medium', de: 'de_DE-thorsten-medium', es: 'es_ES-davefx-medium' };

const headers = () => ({ 'content-type': 'application/json', 'x-xdraw-lang': uiLang() });
const pending = new Map<string, Promise<boolean>>();
let loading: Promise<void> | null = null;

export const usePiper = create<PiperState>((set, get) => ({
  supported: false,
  canInstall: false,
  loaded: false,
  voices: [],
  installing: {},
  load() {
    // The public web build has no server: the browser's own voices only.
    if (STATIC) {
      set({ loaded: true });
      return Promise.resolve();
    }
    loading ??= fetch('/api/tts', { headers: headers() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) set({ supported: !!d.supported, canInstall: !!d.canInstall, voices: Array.isArray(d.voices) ? d.voices : [] });
      })
      .catch(() => {})
      .finally(() => {
        set({ loaded: true });
        loading = null;
      });
    return loading;
  },
  install(id) {
    const v = get().voices.find((x) => x.id === id);
    if (!v || !get().supported) return Promise.resolve(false);
    if (v.installed) return Promise.resolve(true);
    let p = pending.get(id);
    if (!p) {
      set((s) => ({ installing: { ...s.installing, [id]: true } }));
      toast(t('voice.downloading', { name: voiceTitle(v), mb: Math.round(v.size / 1e6) }), { tone: 'info', duration: 8000 });
      p = fetch('/api/tts/install', { method: 'POST', headers: headers(), body: JSON.stringify({ voice: id }) })
        .then(async (r) => {
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
          set((s) => ({ voices: s.voices.map((x) => (x.id === id ? { ...x, installed: true } : x)) }));
          toast(t('voice.ready', { name: voiceTitle(v) }), { tone: 'ok' });
          return true;
        })
        .catch((err) => {
          toast(t('voice.downloadFailed'), { tone: 'danger', description: String(err?.message ?? err) });
          return false;
        })
        .finally(() => {
          pending.delete(id);
          set((s) => {
            const installing = { ...s.installing };
            delete installing[id];
            return { installing };
          });
        });
      pending.set(id, p);
    }
    return p;
  },
}));

/** "vais1000 · Việt Nam" */
export const voiceTitle = (v: PiperVoice) => `${v.name.replace(/_/g, ' ')} · ${v.region}`;

/* ---------- languages ---------- */

/**
 * The language a line is written in, from its letters: Vietnamese by its tone marks, scripts by their blocks,
 * English for any other Latin text. Good enough to pick a voice; choose a language in the player to be sure.
 */
export function detectLang(text: string): string {
  if (/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(text)) return 'vi';
  if (/[぀-ヿ]/.test(text)) return 'ja';
  if (/[가-힯]/.test(text)) return 'ko';
  if (/[一-鿿]/.test(text)) return 'zh';
  if (/[Ѐ-ӿ]/.test(text)) return /[іїєґ]/i.test(text) ? 'uk' : 'ru';
  if (/[؀-ۿ]/.test(text)) return 'ar';
  if (/[ऀ-ॿ]/.test(text)) return 'hi';
  if (/[Ͱ-Ͽ]/.test(text)) return 'el';
  if (/[฀-๿]/.test(text)) return 'th';
  return 'en';
}

/** A language's name in that language ("Tiếng Việt", "English", "Français"). */
export function languageName(code: string): string {
  const fromPiper = usePiper.getState().voices.find((v) => v.lang === code)?.language;
  if (code === 'vi') return 'Tiếng Việt';
  if (code === 'en') return 'English';
  if (fromPiper) return fromPiper;
  try {
    const n = new Intl.DisplayNames([code], { type: 'language' }).of(code);
    return n ? n[0].toLocaleUpperCase(code) + n.slice(1) : code;
  } catch {
    return code;
  }
}

/** Every language there is a voice for here: the system's and the Piper ones. Vietnamese and English first. */
export async function narrationLanguages(): Promise<string[]> {
  const sys = (await loadVoices()).map((v) => v.lang.slice(0, 2).toLowerCase());
  const piper = usePiper.getState().supported ? usePiper.getState().voices.map((v) => v.lang) : [];
  const all = [...new Set([...sys, ...piper])].filter((c) => /^[a-z]{2}$/.test(c));
  return all.sort((a, b) => (a === 'vi' ? -1 : b === 'vi' ? 1 : a === 'en' ? -1 : b === 'en' ? 1 : languageName(a).localeCompare(languageName(b))));
}

/* ---------- picking a voice ---------- */

type Resolved = { kind: 'piper'; id: string } | { kind: 'sys'; voice: SpeechSynthesisVoice } | null;
const NATURAL = /natural|online|neural|premium|enhanced/i;

/**
 * The voice for a language: the one chosen for it, else a natural system voice, else a Piper voice already
 * downloaded, else any system voice, else a Piper voice downloaded now (when `install` allows it).
 */
export async function resolveVoice(code: string, chosen: string | undefined, install: boolean): Promise<Resolved> {
  const sys = (await loadVoices()).filter((v) => v.lang.toLowerCase().startsWith(code));
  const piper = usePiper.getState();
  if (!piper.loaded) await piper.load();
  const pv = usePiper.getState().voices.filter((v) => v.lang === code);
  const canPiper = usePiper.getState().supported;
  if (chosen?.startsWith('sys:')) {
    const v = (await loadVoices()).find((x) => x.voiceURI === chosen.slice(4));
    if (v) return { kind: 'sys', voice: v };
  }
  if (chosen?.startsWith('piper:') && canPiper) {
    const id = chosen.slice(6);
    const v = usePiper.getState().voices.find((x) => x.id === id);
    if (v && (v.installed || (install && (await usePiper.getState().install(id))))) return { kind: 'piper', id };
  }
  // A voice still downloading (the first line asked for it): lines got ready ahead wait for it too.
  const coming = canPiper ? pv.find((v) => pending.has(v.id)) : undefined;
  if (coming && (await pending.get(coming.id))) return { kind: 'piper', id: coming.id };
  const natural = sys.find((v) => NATURAL.test(v.name));
  if (natural) return { kind: 'sys', voice: natural };
  const ready = canPiper ? pv.find((v) => v.installed) : undefined;
  if (ready) return { kind: 'piper', id: ready.id };
  if (sys.length) return { kind: 'sys', voice: sys.find((v) => v.localService) ?? sys[0] };
  const fresh = pv.find((v) => v.id === PIPER_DEFAULT[code]) ?? pv[0];
  if (fresh && canPiper && install && usePiper.getState().canInstall && (await usePiper.getState().install(fresh.id))) return { kind: 'piper', id: fresh.id };
  return null;
}

/* ---------- speaking ---------- */

const audioCache = new Map<string, Promise<string>>();
function piperAudio(id: string, text: string, rate: number): Promise<string> {
  const key = `${id}|${rate}|${text}`;
  let p = audioCache.get(key);
  if (!p) {
    p = fetch('/api/tts/say', { method: 'POST', headers: headers(), body: JSON.stringify({ voice: id, text, rate }) }).then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
      return URL.createObjectURL(await r.blob());
    });
    p.catch(() => audioCache.delete(key));
    audioCache.set(key, p);
    if (audioCache.size > 40) {
      const [oldKey, old] = audioCache.entries().next().value!;
      audioCache.delete(oldKey);
      old.then((u) => URL.revokeObjectURL(u), () => {});
    }
  } else {
    audioCache.delete(key);
    audioCache.set(key, p);
  }
  return p;
}

export interface SpeakOptions {
  /** 'auto' or a language code. */
  lang: string;
  voices: Record<string, string>;
  rate: number;
}

/** Get the next line ready while this one is spoken, so Piper lines follow each other without a gap. */
export function prepareLine(text: string, opts: SpeakOptions) {
  if (!text.trim()) return;
  const code = opts.lang === 'auto' ? detectLang(text) : opts.lang;
  resolveVoice(code, opts.voices[code], false)
    .then((r) => (r?.kind === 'piper' ? piperAudio(r.id, text, opts.rate) : null))
    .catch(() => {});
}

let audio: HTMLAudioElement | null = null;
/** Bumped by every speak() and stop: a line whose turn has passed while a voice loaded is never spoken. */
let turn = 0;

/** Say one line; resolves when it is finished (or interrupted). With no voice at all, after reading time. */
export async function speak(text: string, opts: SpeakOptions): Promise<void> {
  stopSpeaking();
  const mine = ++turn;
  if (!text.trim()) return;
  const code = opts.lang === 'auto' ? detectLang(text) : opts.lang;
  const reading = () => new Promise<void>((r) => setTimeout(r, Math.max(2500, text.length * 65) / opts.rate));
  let voice: Resolved = null;
  try {
    voice = await resolveVoice(code, opts.voices[code], true);
  } catch {
    voice = null;
  }
  if (mine !== turn) return;
  if (!voice) {
    noVoiceWarning(code);
    return reading();
  }
  if (voice.kind === 'piper') {
    let url: string;
    try {
      url = await piperAudio(voice.id, text, opts.rate);
    } catch {
      return reading();
    }
    if (mine !== turn) return;
    return new Promise<void>((resolve) => {
      const a = new Audio(url);
      audio = a;
      a.onended = () => resolve();
      a.onerror = () => resolve();
      a.onpause = () => resolve();
      a.play().catch(() => resolve());
    });
  }
  const v = voice.voice;
  return new Promise<void>((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = v;
    u.lang = v.lang;
    u.rate = opts.rate;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
    // Some engines never fire onend for an utterance cut short; do not hang the player on them.
    setTimeout(resolve, Math.max(4000, text.length * 120) / opts.rate);
  });
}

export function stopSpeaking() {
  turn++;
  if (audio) {
    // Pausing ends the line's promise (onpause); its player has moved on and ignores it.
    audio.pause();
    audio = null;
  }
  if (systemSpeech()) speechSynthesis.cancel();
}

const warned = new Set<string>();
function noVoiceWarning(code: string) {
  if (warned.has(code)) return;
  warned.add(code);
  toast(t('voice.none', { lang: languageName(code) }), { tone: 'warn', description: t('voice.noneHint'), duration: 10000 });
}
