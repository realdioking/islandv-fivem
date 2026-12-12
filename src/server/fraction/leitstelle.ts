import { characterOf, characters, type Character } from '../character/character';
import { hooks } from '../core/hooks';
import { command } from '../chat/registry';
import { emitAll } from '../core/events';
import { notify } from '../core/notify';
import { every } from '../core/timers';
import { onStreifenChanged } from '../laptop/streifen';
import { allVehicles, onVehicleRemoved } from '../vehicles/vehicle';
import { leitstelleNumberText } from './core';
import { streifenByFaction, type Streife } from './streifen';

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
 * - Verlassen des Servers gibt die Leitstelle frei (Meldung an die Fraktion).
 * ChatEvent.UpdatePlayerBlips ist im Bestand leer (Client-Aufrufe auskommentiert) – nichts zu portieren.
 */

export const BLIP_INTERVAL_MS = 100;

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

export const canSeeVehicleBlips = (c: Character) => c.duty && (c.isLeitstelle || c.fracRank >= 9);

export type BlipEntry = [vehicleId: number, x: number, y: number, z: number, name: string, vehicleType: number, color: number];

/** LeitstelleBlips.UpdateVehicleBlipsForPlayer (Datenteil) */
export function vehicleBlipData(c: Character): BlipEntry[] {
  if (!canSeeVehicleBlips(c)) return [];
  const streifen: Streife[] = streifenByFaction(c.fractionId);
  if (streifen.length === 0) return [];
  const data: BlipEntry[] = [];
  for (const v of allVehicles()) {
    if (v.fractionId !== c.fractionId || !v.exists()) continue;
    const s = streifen.find((x) => x.vehicleId === v.id);
    if (!s) continue;
    const pos = v.position();
    data.push([v.id, pos.x, pos.y, pos.z, s.name, v.vehicleType, blipColor(s.status ?? 'available', s.IsEmergency)]);
  }
  return data;
}

/** Wer zuletzt Blips bekam (bekommt beim Wegfall genau einmal eine leere Liste) */
const hadBlips = new Set<number>();

export function sendVehicleBlips(c: Character): void {
  const data = canSeeVehicleBlips(c) ? vehicleBlipData(c) : [];
  if (data.length === 0 && !hadBlips.has(c.characterId)) return;
  c.player.triggerEvent('Client:LeitstelleBlips:Update', data);
  if (data.length > 0) hadBlips.add(c.characterId);
  else hadBlips.delete(c.characterId);
}

/** LeitstelleBlips.UpdateBlipsForAllLeitstelle */
export function updateBlipsForAll(): void {
  for (const c of characters.values()) if (c.loaded) sendVehicleBlips(c);
}

/** LeitstelleBlips.RemoveVehicleBlipForAllClients */
export function removeVehicleBlipForAll(vehicleId: number): void {
  emitAll('Client:LeitstelleBlips:Remove', vehicleId);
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
    notify(current.player, 'orange', 'Leitstelle', `Die Leitstelle wurde dir von ${name} entzogen.`);
    notify(p, 'orange', 'Leitstelle', `${fullName(current)} wurde als Leitstelle abgesetzt.`);
  }

  c.isLeitstelle = true;
  sendVehicleBlips(c);
  for (const o of characters.values()) {
    if (o.fractionId === fraction) notify(o.player, 'blue', 'Leitstelle', `${name} hat die Leitstelle (${number}) übernommen.`);
  }
}

/** PlayerDisconnect.cs: Leitstelle freigeben */
export function releaseOnLeave(c: Character): void {
  hadBlips.delete(c.characterId);
  if (!c.isLeitstelle) return;
  c.isLeitstelle = false;
  const number = leitstelleNumberText(c.fractionId) || '000';
  for (const o of characters.values()) {
    if (o !== c && o.fractionId === c.fractionId) notify(o.player, 'red', 'Leitstellen-System', `Die Leitstelle (${number}) wurde freigegeben.`);
  }
}

export function resetLeitstelleForTests(): void {
  hadBlips.clear();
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
  every('leitstelle-blips', BLIP_INTERVAL_MS, updateBlipsForAll);
}
