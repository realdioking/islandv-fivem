// Prüft, welche mp.trigger-Aufrufe der NUI (ui/src) im FiveM-Client keinen Empfänger haben.
// Empfänger: onEvent('name' …) oder ein String 'name' in einer Weiterleitungsliste im Client-Code.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (d, ext) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p, ext) : ext.some((e) => p.endsWith(e)) ? [p] : [];
});
const ui = new Map();
for (const f of walk('ui/src', ['.vue', '.js', '.ts'])) {
  for (const m of readFileSync(f, 'utf8').matchAll(/mp\.trigger\(\s*['"]([\w:.-]+)['"]/g)) {
    if (!ui.has(m[1])) ui.set(m[1], f.replace(/\\/g, '/'));
  }
}
const client = walk('src/client', ['.ts']).map((f) => readFileSync(f, 'utf8')).join('\n');
// Bewusst ohne Empfänger (mit Grund)
const IGNORE = new Map([
  ['player_chat', 'RAGE-Chat ausblenden (Deathscreen) – FiveM hat keinen eingebauten RAGE-Chat'],
]);
const missing = [...ui].filter(([n]) => !IGNORE.has(n) && !client.includes(`'${n}'`) && !client.includes(`"${n}"`));
const strict = process.argv.includes('--list');
console.log(`UI-Abdeckung (statisch, ohne dynamisch erzeugte Weiterleitungen): ${ui.size - missing.length}/${ui.size} – maßgeblich ist tests/client/ui-runtime-coverage.test.ts`);
if (strict) for (const [n, f] of missing) console.log(`  fehlt: ${n}  (${f})`);
