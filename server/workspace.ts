import { lstat, mkdir, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { homedir, platform } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/**
 * The folder you draw in: a code repository or a documents folder. Diagrams are saved into it, and the AI
 * can read it (read-only) to draw from what is really there. Local mode only: the deployed hub never sees
 * anyone's disk.
 */
let root: string | null = process.env.XDRAW_WORKSPACE ? resolve(process.env.XDRAW_WORKSPACE) : null;

export const workspaceRoot = () => root;

/** Folders nobody wants to see in a drawing tool's file list. */
const SKIP = new Set(['node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', '.next', '.nuxt', 'target', 'vendor', '__pycache__', '.venv', 'venv', '.idea', '.vscode-test', 'coverage', '.turbo', '.cache']);
/** What the app may write into the folder: its own files and exports, never code. */
const WRITABLE = /\.(xdraw\.json|svg|png)$/i;
export const DIAGRAM = /\.(xdraw\.json|drawio|dio|drawio\.png|drawio\.svg)$/i;

export class WsError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const within = (base: string, full: string) => {
  const r = relative(base, full);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
};

/** A path inside the workspace, or an error: no `..`, no absolute paths, no escaping through the root. */
function inside(rel: string): string {
  if (!root) throw new WsError(409, 'no workspace');
  if (isAbsolute(rel) || /^[a-z]:/i.test(rel)) throw new WsError(400, 'path must be relative');
  // A colon names an NTFS stream ("a.svg:x") and has no place in a file name on Windows.
  if (platform() === 'win32' && /[:*?"<>|]/.test(rel)) throw new WsError(400, 'bad file name');
  const full = resolve(root, rel);
  if (!within(root, full)) throw new WsError(403, 'outside the workspace');
  return full;
}

/**
 * The same check on the real path, links resolved: a symlink or junction inside the folder must not lead
 * reads or writes out of it. For a file that does not exist yet, its nearest existing folder is checked.
 */
async function insideReal(full: string): Promise<void> {
  const realRoot = await realpath(root!).catch(() => root!);
  let at = full;
  for (;;) {
    const real = await realpath(at).catch(() => null);
    if (real) {
      if (!within(realRoot, real)) throw new WsError(403, 'outside the workspace');
      return;
    }
    const up = dirname(at);
    if (up === at) return;
    at = up;
  }
}

export async function openWorkspace(path: string): Promise<{ root: string; name: string }> {
  const full = resolve(path);
  const s = await stat(full).catch(() => null);
  if (!s?.isDirectory()) throw new WsError(404, 'not a folder');
  root = full;
  return { root, name: basename(root) || root };
}

export function closeWorkspace() {
  root = null;
}

export interface Entry {
  name: string;
  path: string;
  dir: boolean;
  diagram: boolean;
  size?: number;
}

/** One level of the workspace tree: folders first, then files, hidden noise left out. */
export async function list(rel = ''): Promise<Entry[]> {
  const dir = inside(rel);
  await insideReal(dir);
  const items = await readdir(dir, { withFileTypes: true });
  const out: Entry[] = [];
  for (const it of items) {
    if (it.isDirectory() && (SKIP.has(it.name) || it.name.startsWith('.'))) continue;
    if (!it.isDirectory() && !it.isFile()) continue;
    const path = relative(root!, join(dir, it.name)).split(sep).join('/');
    out.push({ name: it.name, path, dir: it.isDirectory(), diagram: !it.isDirectory() && DIAGRAM.test(it.name) });
  }
  return out.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
}

/** Every diagram in the workspace (bounded), for the "Diagrams" list at the top of the Files tab. */
export async function findDiagrams(limit = 300): Promise<string[]> {
  if (!root) return [];
  const found: string[] = [];
  const walk = async (dir: string, depth: number) => {
    if (found.length >= limit || depth > 8) return;
    const items = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const it of items) {
      if (found.length >= limit) return;
      if (it.isDirectory()) {
        if (!SKIP.has(it.name) && !it.name.startsWith('.')) await walk(join(dir, it.name), depth + 1);
      } else if (DIAGRAM.test(it.name)) {
        found.push(relative(root!, join(dir, it.name)).split(sep).join('/'));
      }
    }
  };
  await walk(root, 0);
  return found.sort();
}

export async function readFileIn(rel: string): Promise<{ text?: string; base64?: string; size: number }> {
  const full = inside(rel);
  await insideReal(full);
  const s = await stat(full).catch(() => null);
  if (!s?.isFile()) throw new WsError(404, 'no such file');
  if (s.size > 20_000_000) throw new WsError(413, 'file too large');
  const buf = await readFile(full);
  return /\.(png|jpe?g|webp|gif)$/i.test(rel) ? { base64: buf.toString('base64'), size: s.size } : { text: buf.toString('utf8'), size: s.size };
}

/**
 * Write a diagram or an export. Only the app's own file types, so nothing can overwrite source code.
 * - replace: write over the file (saving the diagram that is open).
 * - new: refuse when the file exists (409).
 * - unique: when it exists, use the first free "name-2", "name-3"… and answer with the path used.
 */
export async function writeFileIn(
  rel: string,
  body: { text?: string; base64?: string },
  opts: { mode?: 'replace' | 'new' | 'unique' } = {},
): Promise<{ path: string; size: number }> {
  if (!WRITABLE.test(rel)) throw new WsError(400, 'only .xdraw.json, .svg and .png files can be written');
  const data = typeof body.base64 === 'string' ? Buffer.from(body.base64, 'base64') : Buffer.from(String(body.text ?? ''), 'utf8');
  const mode = opts.mode ?? 'replace';
  const ext = rel.match(WRITABLE)![0];
  for (let n = 1; n <= 99; n++) {
    const path = n === 1 ? rel : `${rel.slice(0, -ext.length)}-${n}${ext}`;
    const full = inside(path);
    await insideReal(full);
    await mkdir(dirname(full), { recursive: true });
    await insideReal(full);
    // Never write through a link that sits where the file goes.
    const ls = await lstat(full).catch(() => null);
    if (ls?.isSymbolicLink()) throw new WsError(403, 'outside the workspace');
    try {
      await writeFile(full, data, { flag: mode === 'replace' ? 'w' : 'wx' });
      return { path, size: data.length };
    } catch (err: any) {
      if (err?.code !== 'EEXIST') throw err;
      if (mode === 'new') throw new WsError(409, 'exists');
    }
  }
  throw new WsError(409, 'exists');
}

/**
 * Folder picker and save dialog: the subfolders of `path` (default: your home), the diagrams already there, drives on
 * Windows, and where the folder sits in the workspace (`rel`, null when outside it). When VS Code (or
 * XDRAW_WORKSPACE) set the folder, nothing outside it is shown.
 */
export async function browse(path: string | undefined, locked: boolean): Promise<{
  path: string; parent: string | null; dirs: string[]; files: string[]; roots: string[]; rel: string | null;
}> {
  const at = resolve(path || (locked && root ? root : homedir()));
  if (locked && root && !within(root, at)) throw new WsError(403, 'outside the workspace');
  const items = await readdir(at, { withFileTypes: true }).catch(() => {
    throw new WsError(404, 'cannot open this folder');
  });
  const byName = (a: string, b: string) => a.localeCompare(b);
  const dirs = items.filter((d) => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('$') && !SKIP.has(d.name)).map((d) => d.name).sort(byName);
  const files = items.filter((d) => d.isFile() && DIAGRAM.test(d.name)).map((d) => d.name).sort(byName);
  const roots: string[] = locked && root ? [root] : [homedir()];
  if (!locked) {
    if (platform() === 'win32') {
      for (const l of 'CDEFGHIJ') {
        if (await stat(`${l}:\\`).then(() => true, () => false)) roots.push(`${l}:\\`);
      }
    } else {
      roots.push('/');
    }
  }
  const up = dirname(at) === at ? null : dirname(at);
  const parent = up && (!locked || !root || within(root, up)) ? up : null;
  const rel = root && within(root, at) ? relative(root, at).split(sep).join('/') : null;
  return { path: at, parent, dirs, files, roots, rel };
}

/**
 * A new, empty folder for the save dialog. Only a plain name inside an existing folder; when the workspace is
 * fixed by VS Code, only inside it.
 */
export async function makeFolder(parent: string, name: string, locked: boolean): Promise<{ path: string }> {
  const clean = name.trim();
  if (!clean || clean.length > 120 || /[\\/:*?"<>|\x00-\x1f]/.test(clean) || /^\.+$/.test(clean)) throw new WsError(400, 'bad folder name');
  const at = resolve(parent);
  if (!(await stat(at).catch(() => null))?.isDirectory()) throw new WsError(404, 'not a folder');
  const full = join(at, clean);
  if (locked && root) {
    if (!within(root, full)) throw new WsError(403, 'outside the workspace');
    await insideReal(full);
  }
  await mkdir(full).catch((err) => {
    if (err?.code === 'EEXIST') throw new WsError(409, 'exists');
    throw err;
  });
  return { path: full };
}

