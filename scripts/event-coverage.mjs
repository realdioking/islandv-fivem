// Fortschritt der Event-Migration: vergleicht die Server-Events aus docs/EVENT_MAPPING.md
// mit den in src/ registrierten onClient("…")- bzw. onEdit("…")-Handlern.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const doc = readFileSync('docs/phase1/EVENT_MAPPING.md', 'utf8');
const section = doc.split('## 4. Server-Events')[1].split('## 5.')[0];
const expected = new Set([...section.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]));
const found = new Set();
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.ts')) for (const m of readFileSync(p, 'utf8').matchAll(/(?:onClient|onEdit|onKey)\(\s*['"`]([^'"`]+)['"`]/g)) found.add(m[1]);
  }
};
walk('src/server');
const missing = [...expected].filter((e) => !found.has(e));
const extra = [...found].filter((e) => !expected.has(e));
console.log(`Server-Events migriert: ${expected.size - missing.length}/${expected.size}`);
if (extra.length) console.log(`Zusätzliche (neue) Events: ${extra.join(', ')}`);
if (process.argv.includes('--list')) console.log(missing.join('\n'));
