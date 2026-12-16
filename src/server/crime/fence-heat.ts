import type { Character } from '../character/character';
import { characters } from '../character/character';
import { rpLabel } from '../character/lookup';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { HOURS_MS, scaledSetting } from '../core/tuning';
import { every } from '../core/timers';
import { remainingText } from '../economy/shoprob';
import { isRaidForce, minRaidOfficers, raidForces } from '../fraction/gangwar';
import { R_RAID } from '../fraction/gameplay-rights';
import { effectiveMinRank, memberRight } from '../fraction/member-rights';
import { addHeat, addHeatFor, HEAT, heatEntry, heatPer, resetHeat, tipAt } from '../fraction/heat';
import { onPressF10 } from '../keypress/press-f10';
import { reloadPeds } from '../world/places';
import { Fraction } from '../../shared/fractions';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import { fenceAt, fencePoints, type FencePoint } from './fence';

/**
 * HEAT2 (Betreiberauftrag 14.12.2026, docs/specs/HEAT2-alle-illegalen.md) – Heat und Razzia am Hehler „für alle“.
 * Eigene Datei, weil crime/fence.ts parallel bearbeitet wird; fence.ts ruft nur drei Stellen auf (siehe Spec §5):
 * onFenceSale nach gebuchtem Verkauf, fenceClosedText vor dem Verkauf/Menü, fencePoliceHint für Beamte am Hehler.
 *
 * (a) Heat je Verkauf: Der Verkäufer (Gang bzw. Charakter) bekommt heat.fenceSalePer1000 je 1.000 $ (anteilig), der
 *     Standort selbst (Subjekt `h:<Standort-ID>`) heat.fencePointPer1000 – die Spur sammelt sich am Ort aus ALLEN
 *     Verkäufen. Beide Tipps/Razzia-Hinweise (heat.ts) zeigen den Hehler-Ort als Gebiet und nennen „Hehlerei“.
 * (b) „Hehler hochnehmen“: SAPD/FIB im Dienst (nicht im Admindienst), Recht raidOrder (Vorgabe Rang ≥ RAID_MIN_RANK; FRAKRECHTE 16.12.2026), am Hehler (fenceAt,
 *     2 m, Dimension 0), mindestens gangwar.raidMinOfficers Beamte im Dienst (seit 15.12.2026 inkl. Army, GOV nur im Special Duty) (dieselben Regeln/Funktionen wie die
 *     Dealer-Razzia in fraction/gangwar.ts) und für DIESEN Standort ist ein Tipp aktiv (Heat-Stufe ≥ 1) → F10.
 *     Folge: Standort für fence.bustClosed Stunden geschlossen (Ped verschwindet), Heat des Standorts 0. Die Heat der
 *     Verkäufer sinkt NICHT (Betreiberauftrag).
 * Umzug: Ein hochgenommener Standort gilt als „verbrannt“. Nach Ablauf der Schließzeit öffnet er nur wieder, wenn es
 *     keinen anderen offenen Standort gibt (dann kehrt der Hehler zurück). Wird ein anderer Standort hochgenommen, zieht
 *     der Hehler an den am längsten verbrannten, nicht mehr gesperrten Standort um (der öffnet wieder).
 *     Mit nur einem Standort: geschlossen für die Schließzeit, danach wieder offen.
 *
 * Sicherheit: Nur Server-Daten (Fraktion, Dienst, Rang, Position, Heat). Nicht-Staat bekommt am Hehler keine Reaktion
 * auf F10 (andere F10-Handler laufen weiter). Gespeichert in `fence_closure` (V092), übersteht Neustarts.
 */
const log = createLogger('fence-heat');
const POLICE: readonly number[] = [Fraction.SAPD, Fraction.FIB];
const TICK_MS = 60_000;

export const closedMs = scaledSetting('fence.bustClosed', 'Hehler hochgenommen: geschlossen für', 'Hehler', HOURS_MS, 6 * 3_600_000, { min: 1, max: 168 });

/** Heat-Subjekt eines Hehler-Standorts (crime_heat.subject, VARCHAR(16)) */
export const fenceSubject = (pointId: number): string => `h:${pointId}`;

interface Closure {
  closedUntil: number;
  burned: boolean;
  bustedAt: number;
  bustedBy: number | null;
}
const closures = new Map<number, Closure>();
/** zuletzt gesetzte Ped-Sichtbarkeit je Standort (nur bei Änderung in die DB schreiben) */
const pedShown = new Map<number, boolean>();

/* ---------- (a) Heat je Verkauf ---------- */

/** Nach einem gebuchten Hehler-Verkauf (fence.ts settleFenceSaleNow, nach dem INSERT in fence_sale) */
export function onFenceSale(c: Pick<Character, 'fractionId' | 'characterId'>, value: number, point: Pick<FencePoint, 'id' | 'pos'>, now = Date.now()): void {
  addHeatFor(c, heatPer(value, 1000, HEAT.fenceSalePer1000), point.pos, 'fence');
  addHeat(fenceSubject(point.id), heatPer(value, 1000, HEAT.fencePointPer1000), point.pos, now, Math.random, 'fence');
}

/* ---------- Schließung / Umzug ---------- */

const strictlyOpen = (id: number, now: number): boolean => {
  const s = closures.get(id);
  return !s || (s.closedUntil <= now && !s.burned);
};

/** 'raid' = Schließzeit läuft, 'moved' = verbrannt und der Hehler arbeitet an einem anderen Standort, null = offen */
export function fenceClosedReason(pointId: number, now = Date.now()): 'raid' | 'moved' | null {
  const s = closures.get(pointId);
  if (!s) return null;
  if (s.closedUntil > now) return 'raid';
  if (s.burned && fencePoints().some((p) => p.id !== pointId && strictlyOpen(p.id, now))) return 'moved';
  return null;
}
export const isFenceClosed = (pointId: number, now = Date.now()): boolean => fenceClosedReason(pointId, now) !== null;

/** Spielertext, wenn der Standort geschlossen ist (sonst null) – fence.ts vor Menü und Verkauf */
export function fenceClosedText(pointId: number, now = Date.now()): string | null {
  const reason = fenceClosedReason(pointId, now);
  if (reason === 'raid') return `Hier ist alles verrammelt – der Hehler ist aufgeflogen und untergetaucht. (noch etwa ${remainingText(closures.get(pointId)!.closedUntil - now)})`;
  if (reason === 'moved') return 'Hier ist niemand mehr – der Hehler ist nach einer Razzia umgezogen.';
  return null;
}

async function saveClosure(pointId: number, q: Queryable): Promise<void> {
  const s = closures.get(pointId);
  if (!s) return;
  await q.execute(
    'INSERT INTO `fence_closure` (`point_id`, `closed_until`, `burned`, `busted_at`, `busted_by`) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `closed_until` = VALUES(`closed_until`), `burned` = VALUES(`burned`), `busted_at` = VALUES(`busted_at`), `busted_by` = VALUES(`busted_by`)',
    [pointId, toDbDateTime(new Date(s.closedUntil)), s.burned ? 1 : 0, toDbDateTime(new Date(s.bustedAt)), s.bustedBy],
  );
}

export async function loadFenceClosures(q: Queryable = db()): Promise<number> {
  const rows = await q.query('SELECT `point_id`, `closed_until`, `burned`, `busted_at`, `busted_by` FROM `fence_closure`');
  closures.clear();
  pedShown.clear();
  for (const r of rows) {
    closures.set(Number(r.point_id), {
      closedUntil: parseDbDate(r.closed_until)?.getTime() ?? 0,
      burned: Number(r.burned) === 1,
      bustedAt: parseDbDate(r.busted_at)?.getTime() ?? 0,
      bustedBy: r.busted_by == null ? null : Number(r.busted_by),
    });
  }
  return closures.size;
}

/** Ped der Standorte nach Zustand ein-/ausblenden (nur geänderte; Standorte ohne Schließungs-Eintrag bleiben wie sie sind) */
export async function syncFencePeds(now = Date.now(), q: Queryable = db()): Promise<number> {
  let changed = 0;
  for (const p of fencePoints()) {
    if (!p.pedId) continue;
    const show = !isFenceClosed(p.id, now);
    const known = pedShown.get(p.id);
    if (known === show || (known === undefined && show && !closures.has(p.id))) continue;
    await q.execute('UPDATE `ped` SET `disabled` = ? WHERE `id` = ?', [show ? 0 : 1, p.pedId]);
    pedShown.set(p.id, show);
    changed++;
  }
  if (changed > 0) await reloadPeds(q);
  return changed;
}

/* ---------- (b) Hehler hochnehmen ---------- */

const isPoliceOnDuty = (c: Character): boolean => POLICE.includes(c.fractionId) && c.duty && !c.aduty;
const tipActive = (pointId: number): boolean => {
  const e = heatEntry(fenceSubject(pointId));
  return !!e && (e.level >= 1 || e.heat >= tipAt());
};

/** Fehlertext oder null (Beamter darf hochnehmen); Voraussetzung: isPoliceOnDuty */
export function fenceBustBlocked(c: Character, point: FencePoint, now = Date.now()): string | null {
  if (c.dead || c.cuffed || c.policeCuffed) return 'Das geht gerade nicht.';
  // FRAKRECHTE 16.12.2026: Rangschwelle → Recht „Razzia/Zugriff anordnen“ (wie die Dealer-Razzia, Vorgabe Rang 5)
  if (!memberRight(c, R_RAID)) return `Einen Zugriff darfst du erst ab Rang ${effectiveMinRank(c.fractionId, R_RAID)} anordnen!`;
  if (isFenceClosed(point.id, now)) return 'Hier ist niemand mehr – der Hehler ist schon weg.';
  if (!tipActive(point.id)) return 'Ihr habt nichts gegen ihn in der Hand – erst ein Hinweis auf Hehlerei an diesem Ort rechtfertigt den Zugriff.';
  // RAZZIAARMY 15.12.2026: Army im Dienst und GOV im Special Duty zählen mit (wie bei der Dealer-Razzia); anordnen nur SAPD/FIB
  if (raidForces().length < minRaidOfficers()) return `Für einen Zugriff müssen mindestens ${minRaidOfficers()} Beamte im Dienst sein (SAPD/FIB/Army, GOV im Special Duty)!`;
  return null;
}

/** Standort hochnehmen: schließen, verbrennen, Heat des Standorts 0, Hehler zieht ggf. an einen verbrannten Standort zurück */
export async function bustFence(c: Character, point: FencePoint, now = Date.now(), q: Queryable = db()): Promise<void> {
  closures.set(point.id, { closedUntil: now + closedMs(), burned: true, bustedAt: now, bustedBy: c.characterId });
  resetHeat(fenceSubject(point.id)); // Spur am Ort verbraucht – die Heat der Verkäufer bleibt (Betreiberauftrag)
  // Umzug: der am längsten verbrannte, nicht mehr gesperrte andere Standort öffnet wieder
  const active = new Set(fencePoints().map((p) => p.id));
  const target = [...closures.entries()]
    .filter(([id, s]) => id !== point.id && active.has(id) && s.burned && s.closedUntil <= now)
    .sort((a, b) => a[1].bustedAt - b[1].bustedAt)[0];
  if (target) target[1].burned = false;
  for (const o of characters.values()) {
    if (!o.loaded || !isRaidForce(o) || !isConnected(o.player)) continue;
    notify(o.player, 'green', 'Zugriff', `Hehler hochgenommen: Der Hehler-Standort „${point.name}“ ist ausgehoben und vorerst geschlossen.`, 15);
  }
  log.info(`Hehler ${point.id} hochgenommen von ${rpLabel(c)} (#${c.characterId})${target ? ` – Hehler zieht nach Standort ${target[0]} um` : ''}`);
  try {
    await saveClosure(point.id, q);
    if (target) await saveClosure(target[0], q);
  } catch (e) {
    log.error(`Hehler ${point.id}: Schließung nicht gespeichert (gilt bis zum Neustart)`, e);
  }
  try {
    await syncFencePeds(now, q);
  } catch (e) {
    log.error('Hehler-Peds nicht aktualisiert', e);
  }
}

/** F10 am Hehler: nur SAPD/FIB im Dienst; alle anderen → false (keine Reaktion, nächster F10-Handler) */
export async function pressF10FenceBust(p: IvPlayer, c: Character, now = Date.now(), q: Queryable = db()): Promise<boolean> {
  if (!isPoliceOnDuty(c)) return false;
  const point = fenceAt(p);
  if (!point) return false;
  const blocked = fenceBustBlocked(c, point, now);
  if (blocked) {
    notify(p, 'red', 'Zugriff', blocked);
    return true;
  }
  await bustFence(c, point, now, q);
  return true;
}

/** Hinweis für Beamte im Dienst am (offenen) Hehler – fence.ts pressEFence vor der Zugangsprüfung */
export function fencePoliceHint(c: Character, pointId: number): string | null {
  if (!isPoliceOnDuty(c) || isFenceClosed(pointId)) return null;
  return tipActive(pointId) ? 'Ein Hinweis auf Hehlerei liegt vor – mit F10 kannst du den Hehler hochnehmen.' : null;
}

export function registerFenceHeat(): void {
  onPressF10('fenceBust', (p, c) => pressF10FenceBust(p, c));
  every('fenceHeat', TICK_MS, () => syncFencePeds().then(() => undefined));
}

/** Für Tests */
export function resetFenceHeat(): void {
  closures.clear();
  pedShown.clear();
}
export const fenceClosure = (pointId: number): Readonly<Closure> | undefined => closures.get(pointId);
