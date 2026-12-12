// Entfernt alte Vue-Bundles aus dem NUI-Ordner, die index.html nicht mehr einbindet.
// Hintergrund (SEC-08): Der UI-Build läuft mit --no-clean (statische Dateien bleiben liegen); dadurch sammelten sich
// alte app.*.js/css an – darunter Builds mit dem früheren RapidAPI-Schlüssel. Gelöscht wird nur, was
// (1) nach Vue-CLI-Hash-Muster benannt ist und (2) in index.html nicht vorkommt.
import { readdirSync, readFileSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const html = join(import.meta.dirname, '..', 'resources', '[islandv]', 'islandv', 'html');
const index = readFileSync(join(html, 'index.html'), 'utf8');
const HASHED = /^(app|chunk-vendors|chunk-[0-9a-f]+)\.[0-9a-f]{8}\.(js|css)(\.map)?$/;
let removed = 0;
for (const sub of ['js', 'css']) {
  const dir = join(html, sub);
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir)) {
    if (!HASHED.test(name)) continue;
    const base = name.replace(/\.map$/, '');
    if (index.includes(`${sub}/${base}`)) continue;
    unlinkSync(join(dir, name));
    removed++;
  }
}
console.log(`UI-Bundles aufgeräumt: ${removed} alte Datei(en) entfernt`);
