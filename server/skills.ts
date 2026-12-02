import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Skill {
  id: string;
  title: string;
  titleEn?: string;
  description: string;
  descriptionEn?: string;
  /** "diagram" skills describe a diagram type; "craft" skills describe how to draw well. */
  kind: 'diagram' | 'craft';
  default: boolean;
  body: string;
}

export const SKILLS_DIR = join(process.env.XDRAW_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), '..'), 'skills');

/** Skills are re-read on every request, so editing a SKILL.md takes effect immediately. */
export async function loadSkills(): Promise<Skill[]> {
  const entries = await readdir(SKILLS_DIR, { withFileTypes: true }).catch(() => []);
  const skills: Skill[] = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const raw = await readFile(join(SKILLS_DIR, e.name, 'SKILL.md'), 'utf8').catch(() => null);
    if (raw == null) continue;
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
    const meta: Record<string, string> = {};
    if (m) {
      for (const line of m[1].split(/\r?\n/)) {
        const i = line.indexOf(':');
        if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
      }
    }
    skills.push({
      id: e.name,
      title: meta.title || e.name,
      titleEn: meta.title_en || undefined,
      description: meta.description || '',
      descriptionEn: meta.description_en || undefined,
      kind: meta.kind === 'diagram' ? 'diagram' : 'craft',
      default: meta.default === 'true',
      body: (m ? m[2] : raw).trim(),
    });
  }
  return skills.sort((a, b) => a.kind.localeCompare(b.kind) * -1 || a.title.localeCompare(b.title));
}
