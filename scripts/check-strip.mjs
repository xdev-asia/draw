// The installed app and the hub run server/*.ts with Node's type stripping, which refuses some TypeScript that tsc
// and tsx accept (constructor parameter properties, enums, namespaces). Fail early on any of it.
//   node scripts/check-strip.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const server = join(dirname(fileURLToPath(import.meta.url)), '..', 'server');
let bad = 0;
for (const f of readdirSync(server).filter((f) => f.endsWith('.ts'))) {
  try {
    stripTypeScriptTypes(readFileSync(join(server, f), 'utf8'), { mode: 'strip' });
  } catch (err) {
    bad++;
    console.error(`server/${f}: ${String(err?.message ?? err).split('\n')[0]}`);
  }
}
if (bad) process.exit(1);
console.log('server/*.ts runs under Node type stripping');
