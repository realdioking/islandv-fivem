// Erzeugt den Kleidungskatalog für Migration V028.
// Eingaben: ../dl/cloth/*.json (root-cause/v-clothingnames), ../items.json (Live-DB: clothitem + Ladenzuordnung, nur SELECT)
// Ausgabe: ../out/v028-clothing.json  { add: [[c,a,g,d,t,name,price,cats]], keep: [[id,c,a,g,d,t,cats]] }
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { toGerman } from './de.mjs';

const P = 1, B = 2, S = 4, D = 8, M = 16, H = 32, J = 64, K = 128;
const base = (process.argv[2] ?? '.').replace(/\/?$/, '/');
const load = (f) => JSON.parse(readFileSync(base + f, 'utf8'));

/* ---------- Ausschluss: Uniformen, Schutz-/Einsatzausrüstung, Kostüme, Feiertage, Unterwäsche ---------- */
const EXCLUDE_EN = new RegExp(
  [
    'uniform', 'tactical', 'armou?r', 'armored', 'ballistic', 'plate carrier', 'strike vest', 'combat', 'military', 'army', 'police', 'lspd', 'lssd',
    'sheriff', 'security', 'swat', '\\bfib\\b', 'noose', '\\biaa\\b', 'marine', 'pilot', 'flight', 'racesuit', 'race suit', 'spacesuit', 'space',
    'alien', 'astronaut', 'santa', 'krampus', 'festive', 'christmas', 'xmas', 'holly', 'gingerbread', 'reindeer', '\\belf\\b', 'pumpkin',
    'halloween', 'carnival', 'feather', 'cinco de mayo', 'st patrick', 'lunar new year', 'gong xi', 'mid autumn', 'valentine', 'party hat',
    'beer hat', 'pajama', 'bikini', 'boxer', 'underwear', 'refuse collector', 'surgical', 'scuba', 'rebreather', 'diving', 'wetsuit',
    'night vision', '\\bnvg\\b', 'optics', 'headset', 'respirator', 'gas mask', 'hazmat', 'prison', 'jumpsuit', 'coverall', 'hi-?vis',
    'peaked cap', 'captain', 'ranger', 'ear defenders', 'glow', 'mercenary', 'merryweather', 'spec ops', 'stealth', 'parachute',
    'heavy utility', 'utility vest', 'hunting vest', 'bulletproof', 'juggernaut', 'robo', 'cyber', 'tron', 'mech', 'pogo', 'clown', 'monster',
    'zombie', 'skeleton', 'vampire', 'devil', 'angel wings', 'wings', 'costume', 'mascot', 'racing helmet', 'crash helmet', 'pirate', 'buccaneer',
    'cowboy hat', 'top hat', 'chef', 'nurse', 'doctor', 'medic', 'paramedic', 'firefighter', 'fire ', 'bellboy', 'butler', 'waiter',
    'stunt', 'service', 'defender', 'claus', 'snowman', 'ho-ho', 'north pole', 'season\'s', 'peppermint', 'humbug', 'ugly sweater', 'securoserv', 'gopostal', 'janitor', 'vice squad', 'hentai', '\\brobe\\b', 'survivalist', 'chest rig', 'holster', 'harness', 'unicorn', 't-rex', 'princess', 'onesie', 'patrol', 'garrison', 'trooper', 'ranger', 'dunce', 'knight', 'samurai', 'viking', 'tribal', 'leprechaun', 'turkey', 'easter', 'bunny', 'dinosaur', 'ufo', 'space ranger',
  ].join('|'),
  'i',
);
// Masken: im Maskenladen sind (Kostüm-)Masken erlaubt, aber keine Einsatz- und Schutzausrüstung
const EXCLUDE_MASK = /gingerbread|festive|krampus|santa|\belf\b|reindeer|pumpkin|christmas|xmas|tactical|ballistic|spec ops|night vision|\bnvg\b|optics|headset|respirator|gas mask|rebreather|scuba|hazmat|armou?r|military|police|swat|\bfib\b|security|uniform|pilot|flight|tech mask|visor/i;
// Hüte: Motorradhelme sind Alltag; Militär-/Einsatzhelme, Kostüm- und Feiertagshüte nicht
const EXCLUDE_HAT = new RegExp(EXCLUDE_EN.source.replace('|racing helmet|crash helmet', ''), 'i');

/* ---------- Bestandsnamen (deutsch) ---------- */
const EXCLUDE_DE = /polizei|police|swat|\bfib\b|lspd|sheriff|milit|military|army|kriegshelm|ops helm|gorka|offiziers|pilot|astronaut|space|feuerwehr|uniform|einsatz|schutzweste|weihnacht|zipfelmütze|matrosen|kampf|taktisch|nachtsicht|söldner|prison|gefängnis|splitterschutz|overall|medic|stethoskop|kostüm|leuchte|barett|swat|marshal|doj|tron|night ops|gasmaske|atemmaske|taucher|santa|halloween|purge/i;
const BAD_NOTE = /weihnacht|casino|swat|fib|police|sheriff|air force|lspd|sondereinheit|abschlepp|army|syndikat|yakuza|grove|ballas|vagos|pd|dpos|müll|admin|staats|medic|merry weather|18th|uc|gangs|waffenfrak|blackwater|mod replace|marshals|doj|mg13|kostüm|leuchte|overall/i;

/* ---------- Kategoriezuordnung neuer Teile (Komponenten 4, 6, 8, 11) ---------- */
const LUXURY = /\bsuit\b|tuxedo|blazer|waistcoat|overcoat|trench|dress shirt|office|smart|oxford|loafer|brogue|heels|pumps|stiletto|silk|satin|blouse|cardigan|turtleneck|slacks|tailored|designer|perseus|didier sachs|santo capra|enema|le chien|sessanta|high roller|evening|gown|cocktail|chelsea|wingtip|pinstripe|tweed|mink|\bfur\b|cashmere|mesh panel|kimono|corset|baroque|cimicino|vdg|broker suit/i;
const STREET = /hoodie|bomber|varsity|puffer|parka|track|sneaker|hi top|joggers|sweats|cargo|biker|leather|jacket|denim cut|baseball|basketball|jersey|bigness|güffy|blagueurs|manor|broker|prolaps|\bsc\b|squash|yeti|heat|vom feuer|ugglies|pool sliders|canvas|retro|graffiti|racing|tie-dye|gilet|chore|revere|wide|crop|longline|knuckleduster|jackal|junk|magnetics|panic|rockstar|r\*|sn |lc |ls |bones|slab|splat|swirl|globe|fade/i;
const MERCH = /cluckin|burger shot|sprunk|ecola|e-cola|pisswasser|bean machine|up-n-atom|taco|pizza|247|ld organics|honkers|hinterland|logger|benedict|patriot|redwood|pfister|vapid|dinka|western|nagasaki|shitzu|maibatsu|\bbf\b|declasse|bravado|lampadati|grotti|pegassi|obey|annis|karin|ubermacht/i;
const BASIC = /t-shirt|\btee\b|crewneck|shirt|polo|tank|vest|jeans|jean|chinos|shorts|pants|work|boots|flip-flops|sandals|slip-ons|clogs|loggers|socks|check|plaid|flannel|beach|sweater|pullover|parka|turnups|straight/i;

function clothingCats(label) {
  if (LUXURY.test(label)) return P;
  if (MERCH.test(label)) return B | D;
  if (STREET.test(label)) return S;
  if (BASIC.test(label)) return B | D;
  return S;
}

/* ---------- Preise (je Drawable gleich, deterministisch) ---------- */
const hash = (s) => { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };
const between = (key, lo, hi, step) => lo + Math.round(((hash(key) % 1000) / 1000) * ((hi - lo) / step)) * step;
const RANGES = {
  // [P, S, D]  (Binco = Discount × 1,3)
  11: [[900, 4500, 50], [150, 450, 5], [40, 90, 1]],
  4: [[500, 2500, 50], [120, 380, 5], [35, 80, 1]],
  6: [[700, 4500, 50], [120, 450, 5], [30, 80, 1]],
  8: [[250, 900, 10], [60, 150, 5], [25, 60, 1]],
};
const precious = (l) => /gold|diamond|platinum|ruby|sapphire|emerald|pearl/i.test(l);
function priceFor(c, a, cats, label, key) {
  const k = key;
  if (!a && c === 1) return between(k, 80, 600, 5);
  if (!a && c === 3) return /glove/i.test(label) ? between(k, 40, 250, 5) : 1;
  if (!a && c === 7) return /tie|bowtie|scarf|sweatband|bandana/i.test(label) ? between(k, 80, 400, 5) : between(k, 690, 5000, 10) * (precious(label) ? 2 : 1);
  if (a && c === 0) return /helmet/i.test(label) ? between(k, 150, 700, 5) : between(k, 50, 400, 1);
  if (a && c === 1) return between(k, 230, 1500, 10);
  if (a && c === 2) return between(k, 300, 2500, 10) * (precious(label) ? 2 : 1);
  if (a && c === 6) return between(k, 300, 6000, 10) * (precious(label) ? 2 : 1);
  if (a && c === 7) return between(k, 130, 800, 5) * (precious(label) ? 2 : 1);
  const r = RANGES[c];
  const [lo, hi, step] = cats & P ? r[0] : cats & S ? r[1] : r[2];
  return between(k, lo, hi, step);
}

/* ---------- Neue Teile ---------- */
const FILES = [
  ['masks', 0, 1, 2], ['male_torsos', 0, 3, 0], ['female_torsos', 0, 3, 1], ['male_legs', 0, 4, 0], ['female_legs', 0, 4, 1],
  ['male_shoes', 0, 6, 0], ['female_shoes', 0, 6, 1], ['male_accessories', 0, 7, 0], ['female_accessories', 0, 7, 1],
  ['male_undershirts', 0, 8, 0], ['female_undershirts', 0, 8, 1], ['male_tops', 0, 11, 0], ['female_tops', 0, 11, 1],
  ['props_male_hats', 1, 0, 0], ['props_female_hats', 1, 0, 1], ['props_male_glasses', 1, 1, 0], ['props_female_glasses', 1, 1, 1],
  ['props_male_ears', 1, 2, 0], ['props_female_ears', 1, 2, 1], ['props_male_watches', 1, 6, 0], ['props_female_watches', 1, 6, 1],
  ['props_male_bracelets', 1, 7, 0], ['props_female_bracelets', 1, 7, 1],
];
const items = load('items.json');
const keyOf = (a, c, g, d, t) => `${a}:${c}:${g}:${d}:${t}`;
const have = new Set();
const ci = load('ci.json');
for (const r of ci) have.add(keyOf(r.accessoire, r.component, r.gender, r.drawable, r.texture));
const present = (a, c, g, d, t) => have.has(keyOf(a, c, g, d, t)) || have.has(keyOf(a, c, 2, d, t)) || (g === 2 && (have.has(keyOf(a, c, 0, d, t)) || have.has(keyOf(a, c, 1, d, t))));

const add = [];
const stats = {};
const count = (k) => (stats[k] = (stats[k] ?? 0) + 1);
for (const [file, a, c, g] of FILES) {
  const data = load(`dl/cloth/${file}.json`);
  for (const d of Object.keys(data)) {
    for (const t of Object.keys(data[d])) {
      const e = data[d][t];
      const dr = Number(d), tx = Number(t);
      if (present(a, c, g, dr, tx)) continue;
      const labeled = e.GXT !== 'NO_LABEL' && e.Localized !== 'NULL' && e.Localized.trim() !== '' && !/^(none|no)\b/i.test(e.Localized);
      const label = labeled ? e.Localized : '';
      let cats = 0;
      if (!a && c === 3) {
        // Körper: alle Arme/Torsos (auch ohne Label, sie werden zu Oberteilen gebraucht) – nur Einsatz-/Schutzhandschuhe nicht
        if (label && EXCLUDE_EN.test(label)) { count('ausgeschlossen'); continue; }
        cats = K;
      } else if (!labeled) { count('ohne Label'); continue; }
      else if (!a && c === 1) { if (EXCLUDE_MASK.test(label)) { count('ausgeschlossen'); continue; } cats = M; }
      else if (a && c === 0) { if (EXCLUDE_HAT.test(label)) { count('ausgeschlossen'); continue; } cats = H; }
      else if (EXCLUDE_EN.test(label)) { count('ausgeschlossen'); continue; }
      else if (a || c === 7) cats = J | (!a && /\btie\b|bowtie/i.test(label) ? P : 0);
      else cats = clothingCats(label);
      const de = label ? toGerman(label) : `Körper ${dr}-${tx}`;
      const price = priceFor(c, !!a, cats, label, `${file}:${dr}`);
      add.push([c, a, g, dr, tx, de, price, cats]);
      count('neu');
    }
  }
}

/* ---------- Bestand in die Kategorien ---------- */
const SHOP_CATS = { 1: S, 2: S, 3: S, 4: S, 5: P, 6: P, 7: P, 24: P, 8: B | D, 9: B | D, 10: B | D, 11: B | D, 12: B | D, 13: B | D, 14: B | D, 15: J, 16: H, 17: M, 18: H, 19: H };
const keep = [];
const byId = new Map(ci.map((r) => [r.id, r]));
for (const it of items) {
  if (!it.shops) continue;
  let cats = 0;
  for (const s of String(it.shops).split(',')) cats |= s === '-1' ? (it.c === 3 && !it.a ? K : P | B | S | D) : SHOP_CATS[s] ?? 0;
  if (!cats) continue;
  const note = String(it.notiz ?? '').trim();
  // Körper (-1) bleiben vollständig; sonst nur Alltagsware
  if (!(cats === K)) {
    if (EXCLUDE_DE.test(it.clothName) || (note && BAD_NOTE.test(note))) { count('Bestand ausgeschlossen'); cats &= K; if (!cats) continue; }
  }
  // Teile nur in passende Kategorien: Maskenladen nur Masken, Hutladen nur Hüte, Juwelier nur Accessoires
  if (cats & M && !(it.a === 0 && it.c === 1)) cats &= ~M;
  if (cats & H && !(it.a === 1 && it.c === 0)) cats &= ~H;
  if (cats & J && !(it.a === 1 ? it.c !== 0 : it.c === 7)) cats &= ~J;
  // Bekleidungsläden: keine Masken, Hüte oder Schmuck; Accessoires (Komponente 7) gehören zum Juwelier
  if (cats & (P | B | S | D) && (it.c === 1 && !it.a || it.a || it.c === 7 || it.c === 9 || it.c === 10)) {
    const extra = it.a ? (it.c === 0 ? H : J) : it.c === 1 ? M : it.c === 7 ? J : 0;
    cats = (cats & ~(P | B | S | D)) | extra;
  }
  if (!cats) continue;
  const r = byId.get(it.id);
  keep.push([it.id, r.component, r.accessoire, r.gender, r.drawable, r.texture, cats]);
  count('Bestand zugeordnet');
}
// Körper aus dem Bestand, die noch nicht allgemein (-1) verkauft werden
for (const r of ci) if (r.component === 3 && !r.accessoire && !keep.some((k) => k[0] === r.id)) {
  const it = items.find((x) => x.id === r.id);
  if (it && !BAD_NOTE.test(String(it.notiz ?? '')) && !EXCLUDE_DE.test(it.clothName)) { keep.push([r.id, 3, 0, r.gender, r.drawable, r.texture, K]); count('Bestand Körper ergänzt'); }
}

mkdirSync(base + 'out', { recursive: true });
writeFileSync(base + 'out/v028-clothing.json', JSON.stringify({ add, keep }));
console.log(stats);
const per = {};
for (const x of add) for (const [n, bit] of Object.entries({ P, B, S, D, M, H, J, K })) if (x[7] & bit) per['neu ' + n] = (per['neu ' + n] ?? 0) + 1;
for (const x of keep) for (const [n, bit] of Object.entries({ P, B, S, D, M, H, J, K })) if (x[6] & bit) per['bestand ' + n] = (per['bestand ' + n] ?? 0) + 1;
console.log(per);
