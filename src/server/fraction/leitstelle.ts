import { characterOf, characters, type Character } from '../character/character';
import { hooks } from '../core/hooks';
import { command } from '../chat/registry';
import { emitAll } from '../core/events';
import { notify } from '../core/notify';
import { defineSetting, onSettingChange } from '../core/server-settings';
import { every, stop } from '../core/timers';
import { onStreifenChanged } from '../laptop/streifen';
import { allVehicles, onVehicleRemoved } from '../vehicles/vehicle';
import { leitstelleNumberText } from './core';
import { logService } from './service-log';
import { memberRight } from './member-rights';
import { APP_RIGHTS } from '../laptop/app-rights';
import { streifenByFaction, type Streife } from './streifen';
import { PATROL_PARTNER_LABEL, patrolPartnerFor } from './army-patrol';

/**
 * FRA-05 Leitstelle (ChatEvent.cs "/leitstelle", Objects/LeitstelleBlips.cs, SaveThreads.updateLeitstelleBlips,
 * PlayerDisconnect.cs).
 *
 * - /leitstelle: im Dienst einer Fraktion 1–10 übernehmen bzw. abgeben; im Spezialdienst die Spezial-Leitstelle (999).
 *   Eine bestehende Leitstelle derselben Art wird abgesetzt.
 * - Fahrzeugblips: Leitstelle oder Rang ≥ 9 im Dienst sehen die ausgeparkten Fraktionsfahrzeuge, die einer Streife
 *   zugeordnet sind (Name der Streife, Farbe nach Status). Bestand: alle 100 ms an ALLE Spieler (auch leere Listen).
 *   Port: alle 100 ms nur an Berechtigte; eine leere Liste genau einmal, wenn die Berechtigung endet (gleiche Anzeige,
 *   ohne 10 Nachrichten pro Sekunde an jeden Spieler).
 * - Gesamtprüfung 13.12.2026 (Performance-Fund 2): Die Liste wird je Fraktion einmal pro Takt berechnet (eine Schleife
 *   über alle Fahrzeuge statt einer je Betrachter, Streifen über Map statt find) und nur gesendet, wenn sie sich für den
 *   Betrachter geändert hat. Takt als Einstellung `fraction.leitstelleBlipInterval` (Standard 250 ms = 4 Hz, 100–500 ms).
 *   Begründung 4 Hz: Die Blips stehen auf Karte/Minimap; ein Fahrzeug mit 150 km/h (≈ 42 m/s) springt je Update
 *   ≈ 10 m – auf der großen Karte (Leitstellen-Ansicht) unter einem Blip-Durchmesser, auf der Minimap ein kleiner
 *   Sprung. 2 Hz (≈ 21 m) ist für die Übersicht noch ausreichend, wirkt beim Mitfahren auf der Minimap aber ruckelig;
 *   deshalb 4 Hz als Standard, 2 Hz als Untergrenze, 10 Hz (Bestand) bleibt einstellbar.
 *   Koordinaten werden auf 0,1 m gerundet, damit Messrauschen stehender Fahrzeuge keine Sendung auslöst.
 * - Verlassen des Servers gibt die Leitstelle frei (Meldung an die Fraktion).
 * ChatEvent.UpdatePlayerBlips ist im Bestand leer (Client-Aufrufe auskommentiert) – nichts zu portieren.
 */

/** Bestandstakt (10 Hz) – kleinster einstellbarer Wert */
export const BLIP_INTERVAL_MS = 100;
/** Gesamtprüfung 13.12.2026: Standardtakt 250 ms (4 Hz), Begründung im Kopfkommentar */
export const BLIP_INTERVAL_DEFAULT_MS = 250;
const S_BLIP_INTERVAL = defineSetting({
  key: 'fraction.leitstelleBlipInterval',
  label: 'Leitstelle: Fahrzeugblips aktualisieren alle (ms)',
  category: 'Fraktionen',
  type: 'int',
  default: BLIP_INTERVAL_DEFAULT_MS,
  min: BLIP_INTERVAL_MS,
  max: 500,
  hint: '250 = 4×/s (Standard), 100 = 10×/s wie im Bestand, 500 = 2×/s',
});
export const blipIntervalMs = (): number => S_BLIP_INTERVAL.get();

const fullName = (c: Character) => `${c.firstname} ${c.lastname}`;

/** LeitstelleBlips.GetBlipColorForStatus */
export function blipColor(status: string, isEmergency: boolean): number {
  if (isEmergency) return 1;
  switch (status) {
    case 'busy':
      return 5;
    case 'unavailable':
      return 1;
    default:
      return 2;
  }
}

// FRAKRECHTE 16.12.2026: Rang 9 als Recht vehicleBlips (laptop/app-rights.ts)
export const canSeeVehicleBlips = (c: Character) => c.duty && (c.isLeitstelle || memberRight(c, APP_RIGHTS.vehicleBlips));

export type BlipEntry = [vehicleId: number, x: number, y: number, z: number, name: string, vehicleType: number, color: number];

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Blipliste einer Fraktion (Datenteil von LeitstelleBlips.UpdateVehicleBlipsForPlayer).
 * Gesamtprüfung 13.12.2026: einmal je Fraktion berechnet, Streifen per Map (vorher find je Fahrzeug).
 */
export function fractionBlipData(fractionId: number): BlipEntry[] {
  const streifen: Streife[] = streifenByFaction(fractionId);
  if (streifen.length === 0) return [];
  const byVehicle = new Map<number, Streife>();
  for (const x of streifen) if (!byVehicle.has(x.vehicleId)) byVehicle.set(x.vehicleId, x); // wie find: erster Treffer
  const data: BlipEntry[] = [];
  for (const v of allVehicles()) {
    if (v.fractionId !== fractionId) continue;
    const s = byVehicle.get(v.id);
    if (!s || !v.exists()) continue;
    const pos = v.position();
    data.push([v.id, round1(pos.x), round1(pos.y), round1(pos.z), s.name, v.vehicleType, blipColor(s.status ?? 'available', s.IsEmergency)]);
  }
  return data;
}

/**
 * ARMYPAT-Karte 18.12.2026 (Betreiber: „wenn army streifendienst freigabe hat soll PD deren streife sehen und andersrum“):
 * Bei aktiver Army-Streifendienst-Freigabe sehen SAPD und Army zusätzlich die Streifenfahrzeuge der jeweils anderen,
 * Name mit Fraktionskürzel („Army · Adam-1“). Wer Marker sieht, bestimmt weiter canSeeVehicleBlips.
 */
export function viewerBlipData(fractionId: number): BlipEntry[] {
  const own = fractionBlipData(fractionId);
  const partner = patrolPartnerFor(fractionId);
  if (partner === null) return own;
  const label = PATROL_PARTNER_LABEL[partner] ?? '';
  return [...own, ...fractionBlipData(partner).map((e): BlipEntry => [e[0], e[1], e[2], e[3], `${label} · ${e[4]}`, e[5], e[6]])];
}

/** LeitstelleBlips.UpdateVehicleBlipsForPlayer (Datenteil) */
export function vehicleBlipData(c: Character): BlipEntry[] {
  if (!canSeeVehicleBlips(c)) return [];
  return viewerBlipData(c.fractionId);
}

/**
 * Zuletzt gesendete Liste je Charakter (serialisiert). Ersetzt das frühere `hadBlips`: Wer zuletzt Blips bekam, bekommt
 * beim Wegfall genau einmal eine leere Liste; unveränderte Listen werden nicht erneut gesendet (Gesamtprüfung 13.12.2026).
 */
const lastSent = new Map<number, string>();

/** Je Takt einmal je Fraktion berechnete Listen (Daten + Serialisierung) */
type FractionCache = Map<number, { data: BlipEntry[]; key: string }>;

function deliver(c: Character, cache?: FractionCache): void {
  let entry: { data: BlipEntry[]; key: string } | undefined;
  if (canSeeVehicleBlips(c)) {
    entry = cache?.get(c.fractionId);
    if (!entry) {
      const data = viewerBlipData(c.fractionId);
      entry = { data, key: JSON.stringify(data) };
      cache?.set(c.fractionId, entry);
    }
  }
  const data = entry && entry.data.length > 0 ? entry.data : [];
  const prev = lastSent.get(c.characterId);
  if (data.length === 0) {
    if (prev === undefined) return;
    c.player.triggerEvent('Client:LeitstelleBlips:Update', []);
    lastSent.delete(c.characterId);
    return;
  }
  if (prev === entry!.key) return; // unverändert – nichts senden
  c.player.triggerEvent('Client:LeitstelleBlips:Update', data);
  lastSent.set(c.characterId, entry!.key);
}

export function sendVehicleBlips(c: Character): void {
  deliver(c);
}

/** LeitstelleBlips.UpdateBlipsForAllLeitstelle */
export function updateBlipsForAll(): void {
  const cache: FractionCache = new Map();
  for (const c of characters.values()) if (c.loaded) deliver(c, cache);
}

/** LeitstelleBlips.RemoveVehicleBlipForAllClients */
export function removeVehicleBlipForAll(vehicleId: number): void {
  emitAll('Client:LeitstelleBlips:Remove', vehicleId);
  // Gesamtprüfung 13.12.2026: Clients haben den Blip entfernt – nächste Liste unbedingt neu senden (wie bisher jeder Takt)
  for (const [id, key] of lastSent) lastSent.set(id, key + '#removed');
}

/** ChatEvent "/leitstelle" */
export function toggleLeitstelle(c: Character): void {
  const p = c.player;
  if (!c.duty) return notify(p, 'red', 'Fehler', 'Du musst im Dienst sein, um die Leitstelle übernehmen oder abgeben zu können.');
  if (c.fractionId < 1 || c.fractionId > 10) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung diesen Befehl zu benutzen.');
  const target = c.specialduty ? 99 : c.fractionId;
  const number = leitstelleNumberText(target) || '000';
  const fraction = c.fractionId;
  const name = fullName(c);

  if (c.isLeitstelle) {
    c.isLeitstelle = false;
    sendVehicleBlips(c);
    logService(c, 'dispatch_release', number); // LAPSTAFF 14.12.2026: Dienstprotokoll
    for (const o of characters.values()) {
      if (o.fractionId === fraction) notify(o.player, 'yellow', 'Leitstelle', `Die Leitstelle (${number}) wurde von ${name} abgegeben.`);
    }
    return;
  }

  const current = [...characters.values()].find(
    (o) => o.isLeitstelle && ((target === 99 && o.specialduty) || (target !== 99 && o.fractionId === target && !o.specialduty)),
  );
  if (current) {
    current.isLeitstelle = false;
    sendVehicleBlips(current);
    notify(current.player, 'red', 'Leitstelle', `Die Leitstelle wurde dir von ${name} entzogen.`);
    notify(p, 'orange', 'Leitstelle', `${fullName(current)} wurde als Leitstelle abgesetzt.`);
  }

  c.isLeitstelle = true;
  sendVehicleBlips(c);
  logService(c, 'dispatch_take', current ? `${number}, ${fullName(current)} abgesetzt` : number); // LAPSTAFF 14.12.2026: Dienstprotokoll
  for (const o of characters.values()) {
    if (o.fractionId === fraction) notify(o.player, 'blue', 'Leitstelle', `${name} hat die Leitstelle (${number}) übernommen.`);
  }
}

/** PlayerDisconnect.cs: Leitstelle freigeben */
export function releaseOnLeave(c: Character): void {
  lastSent.delete(c.characterId);
  if (!c.isLeitstelle) return;
  c.isLeitstelle = false;
  const number = leitstelleNumberText(c.fractionId) || '000';
  for (const o of characters.values()) {
    if (o !== c && o.fractionId === c.fractionId) notify(o.player, 'red', 'Leitstellen-System', `Die Leitstelle (${number}) wurde freigegeben.`);
  }
}

export function resetLeitstelleForTests(): void {
  lastSent.clear();
}

/** Takt (neu) starten – bei Änderung der Einstellung sofort mit neuem Intervall */
function startBlipTimer(): void {
  stop('leitstelle-blips');
  every('leitstelle-blips', blipIntervalMs(), updateBlipsForAll);
}

export function registerLeitstelle(): void {
  command('/leitstelle', ({ c }) => toggleLeitstelle(c));
  hooks.playerLeaving.add('leitstelle', (p) => {
    const c = characterOf(p);
    if (c) releaseOnLeave(c);
  });
  onStreifenChanged((ch) => {
    for (const id of ch.removeBlipVehicleIds) removeVehicleBlipForAll(id);
    updateBlipsForAll();
  });
  onVehicleRemoved((v) => {
    if (v.fractionId > 0) {
      removeVehicleBlipForAll(v.id);
      updateBlipsForAll();
    }
  });
  startBlipTimer();
  onSettingChange(S_BLIP_INTERVAL.spec.key, startBlipTimer);
}
