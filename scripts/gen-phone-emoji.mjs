/**
 * PHONE3 18.12.2026 (Betreiber: „als Emoji die gesamte WhatsApp kollektion“): erzeugt die Emoji-Auswahl der
 * Nachrichten-App aus den Unicode-Eigenschaften von Node (keine Fremddatei, kein Download). WhatsApp nutzt dieselben
 * Unicode-Emojis; gezeichnet werden sie im Spiel von der Emoji-Schrift des Systems (Windows: Segoe UI Emoji).
 *
 * Enthalten: alle einzelnen Emoji-Zeichen (Emoji_Presentation bzw. Extended_Pictographic mit Emoji-Variante) und alle
 * Länderflaggen (Regionalindikator-Paare, geprüft mit Intl.DisplayNames). Nicht enthalten: Hautfarben-Varianten und
 * kombinierte Folgen (z. B. Familien) – diese lassen sich nicht ohne Unicode-Datendatei aufzählen.
 *
 * Aufruf: node scripts/gen-phone-emoji.mjs → ui/src/components/window/smartphoneApps/emoji-data.js
 */
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'ui', 'src', 'components', 'window', 'smartphoneApps', 'emoji-data.js');

/** Kategorien wie in WhatsApp; Zuordnung über Unicode-Bereiche (erster Treffer gewinnt, Rest → Symbole) */
const R = (a, b = a) => [a, b];
const CATS = [
  { id: 'smileys', label: 'Smileys', icon: 'far fa-smile', ranges: [R(0x1f600, 0x1f64f), R(0x1f910, 0x1f917), R(0x1f920, 0x1f92f), R(0x1f970, 0x1f97a), R(0x1f9d0), R(0x1fae0, 0x1faef), R(0x2639, 0x263a), R(0x1f47b, 0x1f47f), R(0x1f480), R(0x1f4a9), R(0x1f916), R(0x1f921)] },
  { id: 'people', label: 'Menschen', icon: 'far fa-hand-paper', ranges: [R(0x1f440, 0x1f450), R(0x1f466, 0x1f47a), R(0x1f481, 0x1f487), R(0x1f4aa), R(0x1f574, 0x1f575), R(0x1f57a), R(0x1f590, 0x1f596), R(0x1f645, 0x1f64f), R(0x1f6b4, 0x1f6b6), R(0x1f918, 0x1f91f), R(0x1f926), R(0x1f930, 0x1f93e), R(0x1f9b5, 0x1f9bb), R(0x1f9cd, 0x1f9cf), R(0x1f9d1, 0x1f9df), R(0x1faf0, 0x1faf8), R(0x261d), R(0x26f9), R(0x270a, 0x270d), R(0x1f3c3, 0x1f3c4), R(0x1f3ca, 0x1f3cc), R(0x1f6c0), R(0x1f6cc), R(0x1f9e0), R(0x1fac0, 0x1fac5), R(0x1f9be, 0x1f9bf)] },
  { id: 'nature', label: 'Tiere & Natur', icon: 'fas fa-paw', ranges: [R(0x1f400, 0x1f43f), R(0x1f980, 0x1f9ae), R(0x1f330, 0x1f344), R(0x1f490), R(0x1f4ae), R(0x1f3f5), R(0x1f337, 0x1f33f), R(0x1fab0, 0x1fabf), R(0x1fae7), R(0x1f308), R(0x1f30a), R(0x1f311, 0x1f32c), R(0x2600, 0x2604), R(0x2614), R(0x26a1), R(0x26c4, 0x26c5), R(0x2744), R(0x1f525), R(0x1f4a7), R(0x1f4a8), R(0x1f4ab), R(0x2b50), R(0x1f31f)] },
  { id: 'food', label: 'Essen & Trinken', icon: 'fas fa-hamburger', ranges: [R(0x1f345, 0x1f37f), R(0x1f950, 0x1f96f), R(0x1f9c0, 0x1f9cb), R(0x1fad0, 0x1fadf), R(0x2615), R(0x1f942, 0x1f94f)] },
  { id: 'activity', label: 'Aktivitäten', icon: 'fas fa-futbol', ranges: [R(0x1f380, 0x1f3d3), R(0x1f93a, 0x1f941), R(0x1f94c), R(0x26bd, 0x26be), R(0x26f3), R(0x26f8), R(0x1fa80, 0x1fa8f), R(0x1f3ad), R(0x1f9e9), R(0x265f), R(0x1f0cf), R(0x1f004), R(0x1f3b0)] },
  { id: 'travel', label: 'Reisen & Orte', icon: 'fas fa-car', ranges: [R(0x1f680, 0x1f6ff), R(0x1f3d4, 0x1f3f0), R(0x1f301, 0x1f310), R(0x1f5fa, 0x1f5ff), R(0x26e9, 0x26fd), R(0x2708), R(0x1f6e0, 0x1f6fc), R(0x1f9ed), R(0x1f9f3), R(0x1faa8), R(0x1f3a0, 0x1f3a2), R(0x1f492), R(0x1f3e0, 0x1f3f0)] },
  { id: 'objects', label: 'Objekte', icon: 'far fa-lightbulb', ranges: [R(0x1f4b0, 0x1f4ff), R(0x1f500, 0x1f53d), R(0x1f550, 0x1f567), R(0x1f56f, 0x1f5f9), R(0x1fa70, 0x1fa7f), R(0x1fa90, 0x1faaf), R(0x1f9e0, 0x1f9ff), R(0x1f451, 0x1f465), R(0x1f488, 0x1f48f), R(0x1f45a, 0x1f462), R(0x231a, 0x231b), R(0x23f0, 0x23f3), R(0x260e), R(0x2328), R(0x1f3a3), R(0x1f3a4, 0x1f3bc), R(0x1f97b, 0x1f97f)] },
  { id: 'symbols', label: 'Symbole', icon: 'fas fa-heart', ranges: [] },
  { id: 'flags', label: 'Flaggen', icon: 'far fa-flag', ranges: [] },
];
/** Index des ersten passenden Bereichs (-1 = keiner) – sortiert die Emojis wie die Bereichsliste (z. B. 😀 vor 👻) */
const rangeIndex = (cp, ranges) => ranges.findIndex(([a, b]) => cp >= a && cp <= b);

const presentation = /\p{Emoji_Presentation}/u;
const pictographic = /^\p{Extended_Pictographic}$/u;
const emoji = /^\p{Emoji}$/u;
const components = (cp) => (cp >= 0x1f3fb && cp <= 0x1f3ff) || (cp >= 0x1f1e6 && cp <= 0x1f1ff) || (cp >= 0x1f9b0 && cp <= 0x1f9b3);
const rgi = /^\p{RGI_Emoji}$/v;

const groups = Object.fromEntries(CATS.map((c) => [c.id, []]));
for (let cp = 0x2000; cp <= 0x1faff; cp++) {
  if (components(cp)) continue;
  const ch = String.fromCodePoint(cp);
  let e = null;
  if (presentation.test(ch)) e = ch;
  else if (pictographic.test(ch) && emoji.test(ch) && rgi.test(ch + '\uFE0F')) e = ch + '\uFE0F';
  if (!e || !rgi.test(e)) continue;
  const cat = CATS.find((c) => rangeIndex(cp, c.ranges) >= 0);
  groups[cat ? cat.id : 'symbols'].push({ order: cat ? rangeIndex(cp, cat.ranges) : 0, cp, e });
}
// Länderflaggen: alle Paare A–Z, die ein gültiges Gebiet sind
const names = new Intl.DisplayNames(['de'], { type: 'region', fallback: 'none' });
const flag = (code) => String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
for (let a = 65; a <= 90; a++)
  for (let b = 65; b <= 90; b++) {
    const code = String.fromCharCode(a, b);
    if (!names.of(code)) continue;
    const f = flag(code);
    if (rgi.test(f)) groups.flags.push({ order: 1, cp: a * 100 + b, e: f });
  }
['🏁', '🚩', '🎌', '🏴', '🏳️', '🏳️‍🌈', '🏳️‍⚧️', '🏴‍☠️'].forEach((e, i) => groups.flags.push({ order: 0, cp: i, e }));

const list = CATS.map((c) => ({ id: c.id, label: c.label, icon: c.icon, emoji: [...new Set(groups[c.id].sort((x, y) => x.order - y.order || x.cp - y.cp).map((x) => x.e))].join(' ') }));
const total = list.reduce((n, c) => n + c.emoji.split(' ').length, 0);
writeFileSync(
  out,
  `// Automatisch erzeugt von scripts/gen-phone-emoji.mjs – nicht von Hand ändern (${total} Emojis).\n` +
    `// Jede Kategorie: Emojis durch Leerzeichen getrennt.\nexport default ${JSON.stringify(list, null, 1)}\n`,
);
console.log(`Emoji-Auswahl: ${total} Emojis in ${list.length} Kategorien → ${out}`);
