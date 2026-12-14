// Entfernt alte Vue-Bundles aus dem NUI-Ordner, die index.html nicht mehr einbindet.
// Hintergrund (SEC-08): Der UI-Build läuft mit --no-clean (statische Dateien bleiben liegen); dadurch sammelten sich
// alte app.*.js/css an – darunter Builds mit dem früheren RapidAPI-Schlüssel. Gelöscht wird nur, was
// (1) nach Vue-CLI-Hash-Muster benannt ist und (2) in index.html nicht vorkommt.
//
// Vue-3-Migration Schritt 1 (14.12.2026): Der Build läuft mit Vite (ui/vite.config.mjs). Die Dateinamen sind dort
// bewusst gleich aufgebaut wie bei vue-cli – Einstieg „app“, node_modules in „chunk-vendors“, Hash 8 Hex-Zeichen
// (rollupOptions.output.hashCharacters 'hex'), Ordner js/ css/ img/ fonts/ –, daher passen HASHED/HASHED_ASSET
// unverändert für alte (vue-cli) und neue (Vite) Dateien. --no-clean entspricht build.emptyOutDir false.
// Vite bindet chunk-vendors per <link rel="modulepreload" href="./js/chunk-vendors.….js"> ein – der Pfad steht damit
// wie bisher wörtlich in index.html. Es gibt keine dynamischen Importe (weitere Chunks wären nur aus app.js
// referenziert und würden hier fälschlich als alt gelten – der Test prune-ui-bundles.test.ts prüft das an der Konfiguration).
//
// Gesamtprüfung 13.12.2026 (Performance-Fund 6): auch img/ und fonts/ aufräumen. Webpack legt dort Bilder/Schriften
// aus den Styles/Komponenten mit Inhalts-Hash ab (name.[8 hex].ext); bei jeder Änderung entsteht eine neue Datei,
// die alte blieb liegen und wurde über `files { 'html/**/*' }` weiter an jeden Client ausgeliefert.
// Gelöscht wird in img/ und fonts/ nur, was (1) dem Hash-Muster entspricht und (2) in keinem der verbleibenden
// Bundles (js/, css/) und nicht in index.html namentlich vorkommt. Dateien aus ui/public (icons/, sounds/, favicon)
// haben keinen Hash und werden nie angefasst.
// Aufruf: node scripts/prune-ui-bundles.mjs [--dry-run]   (--dry-run: nur auflisten, nichts löschen)
import { readdirSync, readFileSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const HASHED = /^(app|chunk-vendors|chunk-[0-9a-f]+)\.[0-9a-f]{8}\.(js|css)(\.map)?$/;
export const HASHED_ASSET = /^[\w.@-]+\.[0-9a-f]{8}\.(png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|eot|otf|mp3|ogg|wav)$/i;

/**
 * Plant das Aufräumen (ohne zu löschen). `fs` ist austauschbar (Tests).
 * @returns {{ bundles: string[], assets: string[] }} relative Pfade (sub/name)
 */
export function planPrune(html, fs = { readdirSync, readFileSync, existsSync }) {
  const index = fs.readFileSync(join(html, 'index.html'), 'utf8');
  const bundles = [];
  const kept = [];
  for (const sub of ['js', 'css']) {
    const dir = join(html, sub);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const base = name.replace(/\.map$/, '');
      if (HASHED.test(name) && !index.includes(`${sub}/${base}`)) bundles.push(`${sub}/${name}`);
      else if (!name.endsWith('.map')) kept.push(join(dir, name));
    }
  }
  // Alles, was nach dem Aufräumen noch ausgeliefert wird und auf Bilder/Schriften verweisen kann
  const referenced = [index, ...kept.map((f) => fs.readFileSync(f, 'utf8'))].join('\n');
  const assets = [];
  for (const sub of ['img', 'fonts']) {
    const dir = join(html, sub);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!HASHED_ASSET.test(name)) continue;
      if (referenced.includes(name)) continue;
      assets.push(`${sub}/${name}`);
    }
  }
  return { bundles, assets };
}

const isMain = process.argv[1] && import.meta.filename && process.argv[1].replace(/\\/g, '/').endsWith('scripts/prune-ui-bundles.mjs');
if (isMain) {
  const html = join(import.meta.dirname, '..', 'resources', '[islandv]', 'islandv', 'html');
  const dry = process.argv.includes('--dry-run');
  const { bundles, assets } = planPrune(html);
  if (dry) {
    for (const f of [...bundles, ...assets]) console.log(`würde löschen: ${f}`);
  } else {
    for (const f of [...bundles, ...assets]) unlinkSync(join(html, f));
  }
  console.log(`UI-Bundles aufgeräumt${dry ? ' (Probelauf)' : ''}: ${bundles.length} alte Bundle-Datei(en), ${assets.length} alte Bild-/Schriftdatei(en) ${dry ? 'gefunden' : 'entfernt'}`);
}
