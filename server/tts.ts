/**
 * Voices for Run flow that work everywhere: Piper (https://github.com/rhasspy/piper, MIT), a small neural
 * text-to-speech engine that runs on this machine (or on the hub), offline once a voice is downloaded.
 * Browsers only offer the system's voices, and most Windows machines have no Vietnamese one.
 *
 * The engine (about 25 MB) and each voice (about 63 MB) are downloaded on first use into XDRAW_TTS_DIR
 * (default %LOCALAPPDATA%\xdev-draw\tts or ~/.cache/xdev-draw/tts), checked against pinned digests.
 *
 *   node server/tts.ts --prefetch vi_VN-vais1000-medium en_US-lessac-medium     (the Docker image does this)
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { chmod, mkdir, readdir, readFile, rename, rm } from 'node:fs/promises';
import { homedir, platform, arch } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import catalog from './tts-voices.json' with { type: 'json' };

export interface VoiceEntry {
  id: string;
  /** Language family: vi, en, zh… */
  lang: string;
  /** vi_VN, en_US… */
  locale: string;
  language: string;
  region: string;
  name: string;
  quality: string;
  onnx: { path: string; size: number; md5: string };
  json: { path: string; size: number; md5: string };
}
const VOICES = catalog.voices as VoiceEntry[];
const VOICE_SOURCE = catalog.source;

const RELEASE = 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/';
/** Piper's own builds for this release; macOS is left out (its builds there are broken, and macOS has good voices). */
const ENGINES: Record<string, { file: string; sha256: string; bin: string }> = {
  'win32-x64': { file: 'piper_windows_amd64.zip', sha256: 'f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea', bin: 'piper/piper.exe' },
  'linux-x64': { file: 'piper_linux_x86_64.tar.gz', sha256: 'a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992', bin: 'piper/piper' },
  'linux-arm64': { file: 'piper_linux_aarch64.tar.gz', sha256: 'fea0fd2d87c54dbc7078d0f878289f404bd4d6eea6e7444a77835d1537ab88eb', bin: 'piper/piper' },
};
const ENGINE = ENGINES[`${platform()}-${arch()}`];

export const TTS_DIR = process.env.XDRAW_TTS_DIR
  ?? (platform() === 'win32' ? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'xdev-draw', 'tts') : join(homedir(), '.cache', 'xdev-draw', 'tts'));
/** A read-only folder with the engine and some voices already in it (the hub's image); downloads go to TTS_DIR. */
const BUILTIN = process.env.XDRAW_TTS_BUILTIN;
const ENGINE_NAME = 'engine-2023.11.14-2';
const engineDir = join(TTS_DIR, ENGINE_NAME);
const voiceDir = join(TTS_DIR, 'voices');
const voicePath = (v: VoiceEntry, json = false) => join(voiceDir, `${v.id}.onnx${json ? '.json' : ''}`);
/** Where a voice file is: downloaded, or built in. */
function voiceFile(v: VoiceEntry, json = false): string | null {
  const name = `${v.id}.onnx${json ? '.json' : ''}`;
  for (const base of [TTS_DIR, BUILTIN]) if (base && existsSync(join(base, 'voices', name))) return join(base, 'voices', name);
  return null;
}
function engineBin(): string | null {
  if (!ENGINE) return null;
  for (const base of [TTS_DIR, BUILTIN]) if (base && existsSync(join(base, ENGINE_NAME, ENGINE.bin))) return join(base, ENGINE_NAME, ENGINE.bin);
  return null;
}

export class TtsError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const findVoice = (id: string) => VOICES.find((v) => v.id === id);
const installed = (v: VoiceEntry) => !!voiceFile(v) && !!voiceFile(v, true);

export function ttsInfo() {
  return {
    supported: !!ENGINE,
    engine: !!engineBin(),
    voices: VOICES.map((v) => ({
      id: v.id, lang: v.lang, locale: v.locale, language: v.language, region: v.region, name: v.name, quality: v.quality,
      size: v.onnx.size + v.json.size, installed: installed(v),
    })),
  };
}
export const installedVoiceCount = () => VOICES.filter(installed).length;

/** Download to a .part file while hashing it; only a file with the right digest and size takes the real name. */
async function download(url: string, to: string, expect: { algo: 'sha256' | 'md5'; digest: string; size?: number }) {
  await mkdir(dirname(to), { recursive: true });
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10 * 60_000) });
  if (!res.ok || !res.body) throw new TtsError(502, `download failed (${res.status}): ${url}`);
  const part = `${to}.part`;
  const hash = createHash(expect.algo);
  const out = createWriteStream(part);
  let size = 0;
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      hash.update(chunk);
      size += chunk.length;
      if (!out.write(chunk)) await new Promise<void>((r) => out.once('drain', () => r()));
    }
    await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
  } catch (err) {
    out.destroy();
    await rm(part, { force: true });
    throw err;
  }
  const digest = hash.digest('hex');
  if (digest !== expect.digest || (expect.size && size !== expect.size)) {
    await rm(part, { force: true });
    throw new TtsError(502, `the downloaded file does not match its digest: ${url}`);
  }
  await rename(part, to);
}

const extract = (archive: string, into: string) =>
  new Promise<void>((resolve, reject) => {
    // tar reads .zip too on Windows 10 and later (bsdtar), and .tar.gz everywhere.
    const p = spawn('tar', ['-xf', archive, '-C', into], { windowsHide: true, stdio: 'ignore' });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new TtsError(500, `tar exited ${code}`))));
  });

let enginePromise: Promise<string> | null = null;
export function ensureEngine(): Promise<string> {
  if (!ENGINE) return Promise.reject(new TtsError(501, 'no Piper build for this system'));
  const found = engineBin();
  if (found) return Promise.resolve(found);
  const bin = join(engineDir, ENGINE.bin);
  enginePromise ??= (async () => {
    const archive = join(TTS_DIR, ENGINE.file);
    await download(RELEASE + ENGINE.file, archive, { algo: 'sha256', digest: ENGINE.sha256 });
    const tmp = `${engineDir}.part`;
    await rm(tmp, { recursive: true, force: true });
    await mkdir(tmp, { recursive: true });
    await extract(archive, tmp);
    await rm(engineDir, { recursive: true, force: true });
    await rename(tmp, engineDir);
    await rm(archive, { force: true });
    if (platform() !== 'win32') {
      for (const f of await readdir(join(engineDir, 'piper'))) if (/^(piper|piper_phonemize|espeak-ng)$/.test(f)) await chmod(join(engineDir, 'piper', f), 0o755);
    }
    return bin;
  })().finally(() => {
    enginePromise = null;
  });
  return enginePromise;
}

const voicePromises = new Map<string, Promise<void>>();
export function ensureVoice(id: string): Promise<void> {
  const v = findVoice(id);
  if (!v) return Promise.reject(new TtsError(404, 'unknown voice'));
  if (installed(v)) return Promise.resolve();
  let p = voicePromises.get(id);
  if (!p) {
    p = (async () => {
      await download(VOICE_SOURCE + v.json.path, voicePath(v, true), { algo: 'md5', digest: v.json.md5, size: v.json.size });
      await download(VOICE_SOURCE + v.onnx.path, voicePath(v), { algo: 'md5', digest: v.onnx.md5, size: v.onnx.size });
    })().finally(() => voicePromises.delete(id));
    voicePromises.set(id, p);
  }
  return p;
}

/** A WAV file around Piper's raw output: 16-bit mono PCM. */
function wav(pcm: Buffer, rate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const rates = new Map<string, number>();
async function sampleRate(v: VoiceEntry): Promise<number> {
  let r = rates.get(v.id);
  if (!r) {
    const cfg = JSON.parse(await readFile(voiceFile(v, true)!, 'utf8'));
    r = Number(cfg?.audio?.sample_rate) || 22050;
    rates.set(v.id, r);
  }
  return r;
}

/** Two at a time; a short queue behind them, then "busy". */
const MAX_RUNNING = 2;
const MAX_WAITING = 16;
let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_RUNNING) {
    if (waiting.length >= MAX_WAITING) throw new TtsError(429, 'busy');
    await new Promise<void>((r) => waiting.push(r));
  }
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

const cache = new Map<string, Buffer>();
const CACHE_MAX = 80;

/** Say `text` with a Piper voice; `rate` 0.5 to 2 (1 is normal). The voice must be installed. */
export async function synthesize(id: string, text: string, rate = 1): Promise<Buffer> {
  const v = findVoice(id);
  if (!v) throw new TtsError(404, 'unknown voice');
  if (!installed(v)) throw new TtsError(409, 'voice not installed');
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 800);
  if (!clean) throw new TtsError(400, 'no text');
  const r = Math.min(2, Math.max(0.5, rate || 1));
  const key = `${id}|${r}|${clean}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const bin = await ensureEngine();
  const out = await slot(
    () =>
      new Promise<Buffer>((resolve, reject) => {
        const args = ['--model', voiceFile(v)!, '--output_raw', '--length_scale', String(Math.round((1 / r) * 100) / 100), '--sentence_silence', '0.2'];
        const p = spawn(bin, args, { cwd: dirname(bin), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
        const chunks: Buffer[] = [];
        let err = '';
        const timer = setTimeout(() => p.kill(), 60_000);
        p.stdout.on('data', (d: Buffer) => chunks.push(d));
        p.stderr.on('data', (d: Buffer) => (err = (err + d).slice(-2000)));
        p.on('error', (e) => {
          clearTimeout(timer);
          reject(e);
        });
        p.on('close', (code) => {
          clearTimeout(timer);
          const pcm = Buffer.concat(chunks);
          if (code !== 0 || !pcm.length) reject(new TtsError(500, `piper exited ${code}: ${err.split('\n').filter(Boolean).pop() ?? ''}`));
          else resolve(pcm);
        });
        p.stdin.on('error', () => {});
        p.stdin.end(clean + '\n');
      }),
  );
  const audio = wav(out, await sampleRate(v));
  cache.set(key, audio);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return audio;
}

// `node server/tts.ts --prefetch <voice>…`: put the engine and voices in place ahead of time (Docker build).
/** For the agent: download the engine and voice when missing (catalog voices only, digests checked), then say it. */
export async function synthesizeInstalling(id: string, text: string, rate = 1): Promise<Buffer> {
  if (!findVoice(id)) throw new TtsError(404, 'unknown voice');
  await ensureEngine();
  await ensureVoice(id);
  return synthesize(id, text, rate);
}

// No top-level await: the VS Code extension bundles this file as CommonJS.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === '--prefetch') {
  void (async () => {
    const ids = process.argv.slice(3);
    await ensureEngine();
    for (const id of ids) await ensureVoice(id);
    const wavOut = await synthesize(ids[0], ids[0].startsWith('vi') ? 'Xin chào.' : 'Hello.');
    console.log(`Piper ready in ${TTS_DIR}: ${ids.join(', ')} (test ${wavOut.length} bytes)`);
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
