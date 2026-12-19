import { isEaster } from './holidays';
import { isWeaponFraction } from '../../shared/fractions';
import { characterOf, type Character } from '../character/character';
import { db } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type Vec3 } from '../core/player';
import { every } from '../core/timers';
import { createWorldObject } from '../core/world-entities';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';

/**
 * EVT-02 Saisonales (docs/specs/EVT-02-events-training.md §4.1, §5, §6, §3.8): goldene Ostereier (Karfreitag–Ostermontag),
 * Adventskalender (1.–24. Dezember) und die Event-Items 97, 98, 102, 119, 120, 191, 226.
 * Loot-Tabellen 1:1 aus ItemRessource.cs (inkl. der „nichts“-Lücken, Betreiberfrage OPEN-E8).
 *
 * Abweichungen (BUG-128):
 * - E-10/E-12: Fortschritt je Jahr (Tabellen character_easter_progress / character_christmas, Migration V012) –
 *   im Bestand galt ein einmal gefundenes Ei bzw. ein Kalendertag für immer.
 * - E-09: Ei 2 ist am Objekt und am alten Fundpunkt (≈ 18 m daneben) auffindbar.
 * - Adventskalender prüft das Gewicht und beendet die E-Verarbeitung.
 * - Ostereier erscheinen auch, wenn der Server schon vor Ostern lief.
 * - Phase 3: Zeitraum nach dem echten Osterdatum (Karfreitag–Ostermontag) statt fest 2.–5. April.
 */
const log = createLogger('seasonal');
const KNEEL = { dict: 'amb@medic@standing@kneel@base', anim: 'base', flag: 49, freeze: true } as const;

/* ---------- Ostern ---------- */
const EGG_MODEL = 1579586187;
export const GOLDEN_EGGS: readonly Vec3[] = [
  [-1037.454, -2737.43018, 19.46], [1085.8141, -2016.6064, 40.880274], [-1122.07, -270.09, 38.15], [711.299, 1198.02234, 347.83],
  [266.3347, 222.073334, 101.38], [152.73, 1154.53235, 226.26], [104.250755, -1299.11523, 28.07], [-1685.201, -1149.33691, 26.08],
  [-2294.12061, 184.652008, 166.91], [939.301147, 64.04381, 110.54],
].map(([x, y, z]) => ({ x: x!, y: y!, z: z! }));
/** Bestand-Fundpunkt für Ei 2 (PE:468) */
const EGG2_OLD: Vec3 = { x: 1082.45374, y: -1999.2583, z: 36.49 };
export const EASTER_NOTES = [
  '1. Notiz: Zur Urlaubszeit gibt großen Andrang, hier war unser aller Anfang.',
  '2. Notiz: Das zweite Ei versteckt, vom Himmel verdeckt, Eisen und Gold vereint, schau nur, wie es scheint.',
  '3. Notiz: Wer etwas sucht, der findet es hier, schreib einen Text und ich bring es zu dir.',
  '4. Notiz: Von hier siehst du die Skyline besonders gut, komm zu mir, aber sei auf der Hut.',
  '5. Notiz: Ein Ei aus purem Gold, von jedem gewollt. Verschlossen hinter Türen, kann keiner berühren. Du willst hier dran, dann braucht du Knarren für jedermann.',
  '6. Notiz: Abends ist hier Entertainment pur, Tagsüber ist Reinigung die Prozedur.',
  '7. Notiz: Lange Stangen, lange Beine, das ist was ich meine.',
  '8. Notiz: Das Leben ist wie ein auf und ab, hier suchst du nicht vergeben, doch sei vorsichtig, es geht tief hinab.',
  '9. Notiz: Zum shoppen komm ich gerne her, doch laufen mag ich gar nicht mehr.',
  '10. Notiz: Zeichen sind nicht für jedermann, pass gut auf und du kommt voran.',
];
const EASTER_INTRO =
  'Es wurden 10 goldene Eier versteckt. Jedoch braucht der Osterhase diese wieder. Er hat nurnoch einige Notizen dazu. Bring ihm diese wieder und du wirst belohnt.';

/** Phase 3: Ostern nach echtem Datum (Karfreitag–Ostermontag), siehe holidays.ts */
export { isEaster };
export const isAdvent = (d: Date) => d.getMonth() === 11 && d.getDate() >= 1 && d.getDate() <= 24;

let now: () => Date = () => new Date();
const eggsFound = new Map<number, number>();
let eggEntities: number[] = [];

function syncEasterObjects(): void {
  const active = isEaster(now());
  if (active && eggEntities.length === 0) eggEntities = GOLDEN_EGGS.map((pos) => createWorldObject(EGG_MODEL, pos, 0, 'Ostereier'));
  else if (!active && eggEntities.length > 0) {
    for (const e of eggEntities) if (DoesEntityExist(e)) DeleteEntity(e);
    eggEntities = [];
  }
}

/** Charaktere, deren Osterfortschritt gerade geladen wird (kein zweites Laden parallel) */
const easterLoading = new Set<number>();

async function loadEaster(c: Character): Promise<void> {
  const rows = await db().query('SELECT `found` FROM `character_easter_progress` WHERE `character_id` = ? AND `year` = ?', [c.characterId, now().getFullYear()]);
  // 13.12.2026: inzwischen ausgeloggt bzw. Charakter gewechselt → keinen verwaisten Eintrag anlegen
  if (!isConnected(c.player) || characterOf(c.player) !== c) return;
  const found = Number(rows[0]?.found ?? 0);
  eggsFound.set(c.characterId, found);
  setTimeout(() => {
    if (!isConnected(c.player) || found >= 10) return;
    if (found === 0) notify(c.player, 'yellow', 'Ostern', EASTER_INTRO, 60);
    notify(c.player, 'yellow', 'Ostern', EASTER_NOTES[found]!, 60);
  }, 1500);
}

/**
 * Osterfortschritt laden, falls noch nicht geschehen; `true` = geladen. Auch für Spieler, die schon vor Ostern online waren
 * (characterLoaded lädt nur während Ostern).
 */
function ensureEasterLoaded(c: Character): boolean {
  if (eggsFound.has(c.characterId)) return true;
  if (!easterLoading.has(c.characterId)) {
    easterLoading.add(c.characterId);
    void loadEaster(c)
      .catch((e) => log.error('Ostern laden', e))
      .finally(() => easterLoading.delete(c.characterId));
  }
  return false;
}

export function pressEEaster(c: Character): boolean {
  if (!isEaster(now())) return false;
  const p = c.player;
  for (let i = 0; i < GOLDEN_EGGS.length; i++) {
    const near = p.distanceTo(GOLDEN_EGGS[i]!) <= 3 || (i === 1 && p.distanceTo(EGG2_OLD) <= 3);
    if (!near) continue;
    // 13.12.2026: Finden erst nach erfolgreichem Laden – vorher galt „0 gefunden“ und Ei 1 überschrieb den echten Fortschritt
    if (!ensureEasterLoaded(c)) {
      notify(p, 'red', 'Ostern', 'Dein Fortschritt wird noch geladen – versuche es gleich noch einmal.');
      return true;
    }
    const found = eggsFound.get(c.characterId)!;
    if (found === i) {
      const next = i + 1;
      eggsFound.set(c.characterId, next);
      if (next >= 10) notify(p, 'green', 'Ostern', 'Du hast alle Ostereier gefunden! Vielen lieben Dank!', 15);
      else notify(p, 'yellow', 'Ostern', EASTER_NOTES[next]!, 60);
      void db()
        .execute(
          // 13.12.2026: GREATEST – ein Fortschritt in der DB wird nie durch einen kleineren Wert überschrieben
          'INSERT INTO `character_easter_progress` (`character_id`, `year`, `found`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `found` = GREATEST(`found`, VALUES(`found`))',
          [c.characterId, now().getFullYear(), next],
        )
        .catch((e) => log.error('Osterfortschritt speichern', e));
    }
    return true;
  }
  return false;
}

/* ---------- Adventskalender ---------- */
const ADVENT_POS: Vec3 = { x: -2248.3875, y: 270.03024, z: 174.60744 };
const ITEM_PRESENT = 191;
const adventTaken = new Map<number, Set<number>>();

/** Charaktere, deren Adventskalender gerade geladen wird (kein zweites Laden parallel) */
const adventLoading = new Set<number>();

async function loadAdvent(c: Character): Promise<void> {
  const rows = await db().query('SELECT `day` FROM `character_christmas` WHERE `character_id` = ? AND `year` = ?', [c.characterId, now().getFullYear()]);
  // 13.12.2026: inzwischen ausgeloggt bzw. Charakter gewechselt → keinen verwaisten Eintrag anlegen
  if (!isConnected(c.player) || characterOf(c.player) !== c) return;
  adventTaken.set(c.characterId, new Set(rows.map((r) => Number(r.day))));
}

/**
 * 13.12.2026 – Adventskalender laden, falls noch nicht geschehen; `true` = geladen. Vorher galt ein ungeladener (oder
 * fehlgeschlagen geladener) Kalender als leer: das Geschenk des Tages gab es erneut, und ein später fertig gewordenes Laden
 * überschrieb den heute gesetzten Tag (zweites Geschenk möglich). INSERT IGNORE schützte nur die DB, nicht das Item.
 */
function ensureAdventLoaded(c: Character): boolean {
  if (adventTaken.has(c.characterId)) return true;
  if (!adventLoading.has(c.characterId)) {
    adventLoading.add(c.characterId);
    void loadAdvent(c)
      .catch((e) => log.error('Adventskalender laden', e))
      .finally(() => adventLoading.delete(c.characterId));
  }
  return false;
}

export function pressEAdvent(c: Character): boolean {
  const d = now();
  const p = c.player;
  if (!isAdvent(d) || p.distanceTo(ADVENT_POS) > 3) return false;
  const day = d.getDate();
  if (!ensureAdventLoaded(c)) {
    notify(p, 'red', 'Adventskalender', 'Dein Kalender wird noch geladen – versuche es gleich noch einmal.');
    return true;
  }
  const taken = adventTaken.get(c.characterId)!;
  if (taken.has(day)) {
    notify(p, 'red', 'Adventskalender', 'Du hast bereits ein Geschenk bekommen!');
    return true;
  }
  if (!c.inv.addItemSelfSelect(ITEM_PRESENT, 1)) {
    notify(p, 'red', 'Inventar', 'Du kannst so viel nicht tragen!');
    return true;
  }
  taken.add(day); // synchron vor jedem await – ein zweites E am selben Tag sieht den Eintrag sofort
  notify(p, 'green', 'Adventskalender', 'Du hast ein Geschenk bekommen!');
  void db()
    .execute('INSERT IGNORE INTO `character_christmas` (`character_id`, `year`, `day`) VALUES (?, ?, ?)', [c.characterId, d.getFullYear(), day])
    .catch((e) => log.error('Adventskalender speichern', e));
  return true;
}

/* ---------- Event-Items ---------- */
type Rng = (minInclusive: number, maxExclusive: number) => number;
let rng: Rng = (a, b) => a + Math.floor(Math.random() * (b - a));
const add = (c: Character, id: number, n = 1) => c.inv.addItem(id, n);

/** Kürbis 102 (Next(1,201)); Werte 3 und 4 ergeben nichts (Bestand) */
export function pumpkinLoot(c: Character, r: number): void {
  if (r >= 1 && r < 3) add(c, 116);
  else if (r >= 5 && r < 58) add(c, 119);
  else if (r >= 58 && r < 61) add(c, 93);
  else if (r >= 61 && r < 67) {
    if (c.fractionId >= 11 || c.fractionId < 1) add(c, 27, 8);
    else add(c, 10, 3);
  } else if (r >= 67 && r < 78) add(c, 71, 3);
  else if (r >= 78 && r < 91) add(c, 101);
  else if (r >= 91 && r < 109) add(c, 100);
  else if (r >= 109 && r < 126) add(c, 103);
  else if (r >= 126 && r < 130) add(c, 97);
  else if (r >= 130 && r < 138) add(c, 98);
  else if (r >= 138 && r <= 200) add(c, 120);
}

/** Lucky (97) / Surprise (98) Halloween Box (Next(1,90)) */
export function boxLoot(c: Character, lucky: boolean, r: number): void {
  if (r >= 1 && r < 14) add(c, lucky ? 117 : 116);
  else if (r >= 14 && r < 28) add(c, 121, lucky ? 15000 : 11500);
  else if (r >= 28 && r < 51) add(c, 119);
  else if (r >= 51 && r < 61) {
    add(c, 121);
    add(c, 102);
  } else if (r >= 61 && r < 90) add(c, 10, lucky ? 6 : 3);
}

/** Geschenk 191 / Osterei 226 – gleiche Struktur, andere Mengen (Next(1,80)); Wert 70 ergibt nichts */
export function presentLoot(c: Character, egg: boolean, r: number, r2: number): void {
  const f = c.fractionId;
  const m = (present: number, eggAmount: number) => (egg ? eggAmount : present);
  if (r >= 1 && r < 16) add(c, 10, m(5, 2));
  else if (r >= 16 && r < 22) add(c, 28, m(6, 3));
  else if (r >= 22 && r < 31) add(c, 29, m(12, 4));
  else if (r >= 31 && r < 39) add(c, 30, m(14, 5));
  else if (r >= 39 && r < 40) add(c, 31, m(14, 4));
  else if (r >= 40 && r < 46) {
    if (f === 0 || (f >= 10 && f <= 30)) add(c, 27, m(15, 3));
    else if (f >= 1 && f <= 10) add(c, 10, 3);
    else if (isWeaponFraction(f)) add(c, 192, m(20, 2)); // Waffenfraktionen 31–50 (bis 19.12.2026 31–40)
  } else if (r === 46) {
    if (egg) {
      if (r2 === 18) add(c, 116);
      else add(c, 10, 4);
    } else add(c, r2 === 18 ? 117 : 116);
  } else if (r >= 47 && r < 60) {
    if (f >= 1 && f <= 10) add(c, 29, 4);
    else add(c, 57, m(15, 5));
  } else if (r >= 60 && r < 62) {
    add(c, 69);
    add(c, 70);
  } else if (r >= 62 && r < 70) add(c, 71, m(5, 2));
  else if (r === 71) {
    if (egg) {
      add(c, 69);
      add(c, 70);
    } else add(c, 93);
  } else if (r >= 72 && r < 81) add(c, 29, m(20, 5));
}

/** Var.xmasPresentSepcial – einmal pro Serverlauf am 24./25.12. */
let xmasSpecialGiven = false;

function timed(c: Character, itemId: number, ms: number, done: () => void): void {
  if (!canStartUse(c)) return;
  startTimedUse(c, itemId, { ...KNEEL, ms, done });
}

function registerItems(): void {
  registerItemUse(102, (_p, c) =>
    timed(c, 102, 10_000, () => {
      if (!c.inv.consumeOne(102)) return; // 13.12.2026: Item inzwischen weg (abgelegt/gehandelt) → keine Beute
      notify(c.player, 'green', 'Inventar', 'Du hast etwas im Kürbis gefunden!');
      pumpkinLoot(c, rng(1, 201));
    }),
  );
  for (const [id, min, max] of [[119, 2500, 4000], [120, 1500, 2500]] as const) {
    registerItemUse(id, (_p, c) =>
      timed(c, id, 3000, () => {
        if (!c.inv.consumeOne(id)) return;
        notify(c.player, 'green', 'Portemonnaie', 'Du hast Geld im Portemonnaie Gefunden!');
        c.handTransaction('Kleines Portemonnaie gefunden', rng(min, max));
      }),
    );
  }
  for (const id of [97, 98]) {
    registerItemUse(id, (_p, c) =>
      timed(c, id, 3000, () => {
        if (!c.inv.consumeOne(id)) return;
        boxLoot(c, id === 97, rng(1, 90));
      }),
    );
  }
  registerItemUse(ITEM_PRESENT, (_p, c) => {
    const d = now();
    if (!(d.getMonth() === 11 && d.getDate() >= 24)) return;
    timed(c, ITEM_PRESENT, 5000, () => {
      if (!c.inv.consumeOne(ITEM_PRESENT)) return;
      notify(c.player, 'green', 'Inventar', 'Du hast dein Geschenk geöffnet!');
      const special = rng(1, 40);
      const t = now();
      if (t.getMonth() === 11 && (t.getDate() === 24 || t.getDate() === 25) && !xmasSpecialGiven && special === 3) {
        add(c, 202);
        xmasSpecialGiven = true;
      }
      presentLoot(c, false, rng(1, 80), rng(1, 20));
    });
  });
  registerItemUse(226, (_p, c) =>
    timed(c, 226, 5000, () => {
      if (!c.inv.consumeOne(226)) return;
      notify(c.player, 'green', 'Inventar', 'Du hast dein Osterei aufgemacht!');
      presentLoot(c, true, rng(1, 80), rng(1, 20));
    }),
  );
}

export function registerSeasonal(): void {
  registerItems();
  onPressE('easter', (_p, c) => pressEEaster(c));
  onPressE('advent', (_p, c) => pressEAdvent(c));
  hooks.characterLoaded.add('seasonal', (p) => {
    const c = characterOf(p);
    if (!c) return;
    if (isEaster(now())) ensureEasterLoaded(c);
    ensureAdventLoaded(c);
  });
  hooks.playerLeaving.add('seasonal', (p) => {
    const c = characterOf(p);
    if (!c) return;
    eggsFound.delete(c.characterId);
    adventTaken.delete(c.characterId);
  });
  syncEasterObjects();
  every('easterObjects', 10 * 60 * 1000, syncEasterObjects);
}

/** Für Tests */
export function setSeasonalClock(fn: () => Date, random?: Rng): void {
  now = fn;
  if (random) rng = random;
}
export function setEggsFound(c: Character, n: number): void {
  eggsFound.set(c.characterId, n);
}
export const eggsFoundOf = (c: Character) => eggsFound.get(c.characterId) ?? 0;
