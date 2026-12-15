import { isAllowedSelf, selfBlocked } from '../core/self-target';
import { arg } from '../../shared/validation';
import { stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { setClothes } from '../character/skin';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { elapsedClock } from '../core/tick-clock';
import { setVoiceRange } from '../keypress/voice';
import { executorName, findParagraph } from '../laptop/akte';
import { archiveCrimes } from '../laptop/akte-archive';
import { clarifyActiveSql, notInReviewSql } from '../laptop/akte-cases';
import { fractionBankTransaction } from './bank';
import { STATE_FRACTIONS } from '../../shared/fractions';
import { logService } from './service-log';

/**
 * FRA-04 Gefängnis (Strafvollzug durch den Staat):
 * - Zellen: Load/LoadCell.cs + Handler/Cells/CellHandler.cs (`prison_cell`, `prison_leave`).
 * - Einsperren: RemoteEvent/Menu/MenuPlayerEvent.menu_ped_put_in_cell + CharacterHandler.setInCell/removeCrimes.
 * - Haftzeit: CharacterHandler.checkTime (Gefängnisteil, sekündlich, Zeit in Sekunden).
 * - Gefängniskleidung nach dem Einloggen (CharacterHandler.load, 5 s).
 * Checkpoint-Prison und Admin-Knast liegen in admin/jail.ts; /jailtime in chat/commands-player.ts,
 * Respawn in der Zelle in death/index.ts, Kleiderschrank-/Kleidermenü-Sperre in appearance/clothes.ts.
 *
 * Unterschiede zum Bestand (mit Grund):
 * - SEC-67: Der Gefangene musste nicht in der Nähe sein – ein Beamter an einer Zellentür konnte jeden gefesselten
 *   Spieler auf der Karte per Account-ID einsperren. Jetzt höchstens 5 m vom Beamten entfernt.
 * - Doppelauslösung (zwei Beamte gleichzeitig) während der Datenbankabfrage wird abgefangen.
 * - BUG-84: Ohne Straftaten in der Akte passierte im Bestand nichts (keine Meldung). Jetzt mit Hinweis.
 * - SQL parametrisiert; Straftaten liegen im Port nur in `character_crime` (siehe laptop/akte.ts).
 */
const log = createLogger('prison');
const CELL_DOOR_RANGE = 1.5;
const PRISONER_RANGE = 5;
const ITEM_PRISON_PHONE = 234;
/** 13.12.2026: Verteilung der Einsatzkosten an die Fraktionskassen live änderbar (/settings, Kategorie „Gefängnis“) */
const share = (key: string, label: string, def: number) => defineSetting({ key: `prison.${key}`, label, category: 'Gefängnis', type: 'int', default: def, min: 0, max: 100 });
const COST_SHARES: readonly (readonly [fractionId: number, setting: { get(): number }])[] = [
  [1, share('costShareSamdPercent', 'Einsatzkosten: Anteil an SAMD (Fraktion 1) (%)', 5)],
  [2, share('costShareSapdPercent', 'Einsatzkosten: Anteil an SAPD (Fraktion 2) (%)', 25)],
  [3, share('costShareFibPercent', 'Einsatzkosten: Anteil an FIB (Fraktion 3) (%)', 20)],
];

export interface Cell {
  id: number;
  inside: Vec3;
  outside: Vec3;
  leave: Vec3;
}
const cells = new Map<number, Cell>();
const jailing = new Set<number>();

export async function loadCells(q: Queryable): Promise<void> {
  const rows = await q.query(
    'SELECT `c`.`cell_ID`, `c`.`inX`, `c`.`inY`, `c`.`inZ`, `c`.`outX`, `c`.`outY`, `c`.`outZ`, `l`.`x`, `l`.`y`, `l`.`z` FROM `prison_cell` `c` LEFT JOIN `prison_leave` `l` ON `l`.`leave_ID` = `c`.`leaveID` ORDER BY `c`.`cell_ID`',
  );
  cells.clear();
  for (const r of rows) {
    const id = Number(r.cell_ID);
    cells.set(id, {
      id,
      inside: { x: Number(r.inX), y: Number(r.inY), z: Number(r.inZ) },
      outside: { x: Number(r.outX), y: Number(r.outY), z: Number(r.outZ) },
      // CellHandler: ohne passenden prison_leave-Eintrag blieb die Position 0/0/0
      leave: { x: Number(r.x ?? 0), y: Number(r.y ?? 0), z: Number(r.z ?? 0) },
    });
  }
  log.info(`Gefängniszellen geladen (${cells.size})`);
}
export const allCells = (): IterableIterator<Cell> => cells.values();

/** Gefängniskleidung (gleich in PressF12Event, CharacterHandler.load, menu_ped_put_in_cell) */
export function applyPrisonClothes(p: IvPlayer, gender: boolean): void {
  const set: [number, number, number][] = gender
    ? [
        [3, 5, 0],
        [4, 9, 4],
        [6, 8, 0],
        [8, 15, 0],
        [9, 0, 0],
        [11, 5, 0],
      ]
    : [
        [3, 0, 0],
        [4, 4, 5],
        [6, 1, 0],
        [8, 14, 0],
        [9, 0, 0],
        [11, 23, 0],
      ];
  for (const [slot, d, t] of set) setClothes(p, slot, d, t);
}

/**
 * Summe aus `crime_paragraph.jailtime` (Minuten) und `price` über die offenen Straftaten.
 * AKTEFALL 15.12.2026 (Betreiberwunsch): Einträge einer „Akte in Klärung“ (befristet, AKTEKLAERUNG) zählen weder zur Haftzeit noch zu
 * den Einsatzkosten und bleiben beim Einsperren offen in der Akte (setInCell archiviert sie nicht).
 */
export async function sentenceOf(characterId: number): Promise<{ minutes: number; price: number }> {
  const rows = await db().query(`SELECT \`category\`, \`paragraph\` FROM \`character_crime\` WHERE \`character_id\` = ? AND ${notInReviewSql()}`, [characterId]);
  let minutes = 0;
  let price = 0;
  for (const r of rows) {
    const par = findParagraph(Number(r.category), Number(r.paragraph));
    if (!par) continue;
    minutes += par.time;
    price += par.price;
  }
  return { minutes, price };
}

/** AKTEFALL 15.12.2026: Zahl offener Einträge einer Akte in Klärung (nur für den Hinweis beim Einsperren; Frist geprüft) */
async function reviewCrimeCount(characterId: number): Promise<number> {
  const [r] = await db().query(
    `SELECT COUNT(*) AS \`n\` FROM \`character_crime_case\` k JOIN \`character_crime\` cc ON cc.\`case_id\` = k.\`id\` WHERE k.\`character_id\` = ? AND ${clarifyActiveSql('k')}`,
    [characterId],
  );
  const n = Number(r?.n ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** menu_ped_put_in_cell */
export async function putInCell(c: Character, t: Character): Promise<void> {
  const p = c.player;
  if (!STATE_FRACTIONS.includes(c.fractionId)) return;
  if (!c.duty) return notify(p, 'red', 'Gefängnis', 'Du bist nicht im Dienst!'); // Audit 12.12.2026
  let cell: Cell | undefined;
  for (const x of cells.values()) {
    if (p.distanceTo(x.outside) <= CELL_DOOR_RANGE) {
      cell = x;
      break;
    }
  }
  if (!cell) {
    notify(p, 'red', 'Gefängnis', 'Bring die Person bitte zur Zelle!');
    return;
  }
  // 13.12.2026: Testserver – sich selbst einsperren ohne Handschellen (core/self-target.ts)
  const self = isAllowedSelf(c, t);
  if (!t.policeCuffed && !self) {
    notify(p, 'red', 'Gefängnis', 'Die Person wurde nicht festgenommen!');
    return;
  }
  if (t.player.distanceTo(p.position) > PRISONER_RANGE) {
    notify(p, 'red', 'Gefängnis', 'Bring die Person bitte zur Zelle!');
    return;
  }
  if (jailing.has(t.characterId)) return;
  jailing.add(t.characterId);
  try {
    const { minutes, price } = await sentenceOf(t.characterId);
    if (!t.online || (!t.policeCuffed && !self)) return;
    if (minutes === 0) {
      // AKTEFALL 15.12.2026: Hinweis, wenn nur Akten in Klärung Haftzeit hätten
      const inReview = await reviewCrimeCount(t.characterId);
      notify(p, 'red', 'Gefängnis', inReview > 0 ? 'Die Person hat keine Straftaten mit Haftzeit in der Akte! (Akten in Klärung zählen nicht)' : 'Die Person hat keine Straftaten mit Haftzeit in der Akte!');
      return;
    }
    const tp = t.player;
    notify(p, 'red', 'Gefängnis', 'Du hast den Gefangenen eingesperrt!');
    notify(tp, 'red', 'Gefängnis', 'Du wurdest eingesperrt!', 45);
    notify(tp, 'red', 'Gefängnis', `Zeit in der Zelle: ${minutes}`, 45);
    notify(tp, 'red', 'Gefängnis', `Kosten für den Einsatz: ${price}`, 45);
    tp.position = cell.inside;
    // Gesamtprüfung 13.12.2026: Haftzeit VOR setInCell setzen – setInCell setzt inPrison sofort und wartet dann auf
    // die DB; lief der 1-s-prisonCheck in dieser Lücke mit prisonTime 0, kam der Häftling sofort wieder frei.
    t.prisonTime += minutes * 60;
    await setInCell(t, cell, `Inhaftierung (${minutes} Min.)`, executorName(c));
    logService(c, 'prison_jail', `${minutes} HE, ${price} $`, t.fullName); // LAPSTAFF 14.12.2026: Dienstprotokoll
    t.bankTransaction('Kosten für den Polizeieinsatz', -price);
    stopAnimation(t);
    for (const [fid, setting] of COST_SHARES) {
      const pct = setting.get();
      if (pct <= 0) continue;
      await fractionBankTransaction(fid, (price * pct) / 100).catch((e) => log.error(`Anteil Einsatzkosten an Fraktion ${fid} nicht gebucht`, e));
    }
    setVoiceRange(tp, 'Normal');
    tp.triggerEvent('stats_voiceRange', 2);
    t.inv.addItem(ITEM_PRISON_PHONE, 1);
    // Fingerabdrücke bei Inhaftierung (7 Tage im Aktensystem)
    const fp = await t.pdInformation.generateFingerprint(db(), t.characterId).catch((e) => (log.error('Fingerabdruck nicht gespeichert', e), ''));
    if (fp) notify(p, 'blue', 'Aktensystem', `Fingerabdrücke aufgenommen: ${fp}`);
    applyPrisonClothes(tp, t.gender);
    // 13.12.2026: z. B. Haftbefehle vollstrecken (laptop/warrants.ts) – Fehler eines Hooks stoppen das Einsperren nicht
    await hooks.prisonerJailed.run(p, tp);
  } finally {
    jailing.delete(t.characterId);
  }
}

/** CharacterHandler.setInCell + removeCrimes (12.12.2026: Straftaten wandern ins Aktenarchiv, laptop/akte-archive.ts) */
async function setInCell(t: Character, cell: Cell, archiveReason: string, archivedBy: string): Promise<void> {
  t.inPrisonX = cell.inside.x;
  t.inPrisonY = cell.inside.y;
  t.inPrisonZ = cell.inside.z;
  t.inPrison = true;
  t.cuffed = false;
  t.policeCuffed = false;
  t.inPrisonCell = cell.id;
  t.player.triggerEvent('player_setCuffed', false);
  // Gesamtprüfung 13.12.2026: prisonStint zählt die Einweisungen (V078) – eine Kaution gilt nur für die Haft, für die
  // sie festgesetzt wurde (justice/bail.ts); nicht Teil des Charakter-Speicherns, daher direkt hier in der DB.
  await db().execute('UPDATE `characters` SET `inPrison` = 1, `prisonStint` = `prisonStint` + 1, `inPrisonCell` = ?, `inPrisonX` = ?, `inPrisonY` = ?, `inPrisonZ` = ? WHERE `id` = ?', [
    cell.id,
    Math.round(cell.inside.x * 10_000) / 10_000,
    Math.round(cell.inside.y * 10_000) / 10_000,
    Math.round(cell.inside.z * 10_000) / 10_000,
    t.characterId,
  ]);
  // AKTEFALL 15.12.2026: Akten in Klärung werden nicht abgesessen – ihre Einträge bleiben offen in der Akte
  await archiveCrimes(t.characterId, archiveReason, archivedBy, undefined, false, { skipReview: true });
}

/** Bolingbroke (x 1520–1909, y 2369–2797) oder Mission Row (x 416–491, y −1023…−965) – Bestandsgrenzen */
export function inPrisonArea(pos: Vec3): boolean {
  const xIn = (pos.x < 1909.1196 && pos.x > 1520.281) || (pos.x < 491.79495 && pos.x > 416.09634);
  const yIn = (pos.y < 2797.7617 && pos.y > 2369.8677) || (pos.y < -965.0796 && pos.y > -1023.93835);
  return xIn && yIn;
}

function removePrisonPhone(c: Character): void {
  if (c.inv.hasItem(ITEM_PRISON_PHONE)) c.inv.removeItem(ITEM_PRISON_PHONE);
  if (c.inv.hasBackpack() && c.inv.hasBackpackItem(ITEM_PRISON_PHONE)) c.inv.removeBackpackItem(ITEM_PRISON_PHONE);
}

/** CharacterHandler.checkTime – Gefängnisteil (`time` in Sekunden) */
export function prisonTick(c: Character, time = 1): void {
  if (!c.online || !c.loaded || !c.inPrison || c.dead) return;
  if (c.prisonTime - time > 0) {
    c.prisonTime -= time;
    return;
  }
  c.prisonTime = 0;
  c.inPrison = false;
  const p = c.player;
  if (inPrisonArea(p.position)) {
    const cell = cells.get(c.inPrisonCell);
    if (cell) p.position = cell.leave;
    notify(p, 'green', 'Gefängnis', 'Du bist aus dem Knast!');
  } else {
    notify(p, 'green', 'Gefängnis', 'Du bist wieder Frei!');
  }
  removePrisonPhone(c);
  // Gesamtprüfung 13.12.2026: Systeme reagieren auf die Entlassung (z. B. offene Kaution verfällt, justice/bail.ts);
  // Fehler eines Hooks werden in HookList.run protokolliert und stoppen die Entlassung nicht.
  void hooks.prisonerReleased.run(p, c.characterId);
}

export function registerPrison(): void {
  onClient('menu_ped_put_in_cell', [arg.int()] as const, async (p, accId) => {
    const c = characterOf(p);
    const t = characters.get(accId);
    if (!c || !t || selfBlocked(c, t)) return;
    await putInCell(c, t);
  });
  // CharacterHandler.load: Gefängniskleidung 5 s nach dem Einloggen
  hooks.characterSpawned.add('prison', (p: IvPlayer) => {
    setTimeout(() => {
      const c = characterOf(p);
      if (c?.inPrison && !c.aduty) applyPrisonClothes(p, c.gender);
    }, 5000);
  });
  // Gesamtprüfung 13.12.2026 (Takt-Drift, Performance-Review Fund 7): Resthaft (prisonTime, Sekunden – DB-Format
  // unverändert ganzzahlig) um die echte vergangene Zeit verringern statt fest 1 s je Lauf.
  const clock = elapsedClock();
  every('prisonCheck', 1000, () => {
    const seconds = clock.take();
    for (const c of [...characters.values()]) prisonTick(c, seconds);
  });
}
