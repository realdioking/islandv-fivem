import { characters, characterOf, type Character } from '../character/character';
import { command } from '../chat/registry';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { players, type IvPlayer, type Vec3 } from '../core/player';
import { createWorldObject } from '../core/world-entities';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { can, defineRights } from '../core/rights';
import { STATE_AND_MEDIC_FRACTIONS } from '../../shared/fractions';
import { arg } from '../../shared/validation';
import { distance3 as dist } from '../../shared/math';
import { SPIKE_STRIP_ITEM, SPIKE_TYRE_MASK_MAX, tyresOf } from '../../shared/spike-strip';
import { vehicleByEntity } from '../vehicles/vehicle';
import { memberRight } from '../fraction/member-rights';
import { R_PLACE_OBJECTS } from '../fraction/gameplay-rights';

const R = defineRights('Welt', {
  remobj: { label: '/remobj – platzierte Objekte in der Nähe entfernen', minRank: 6 },
});

/**
 * Platzierbare Objekte (Handler/Elements/PlacedElementsHandler.cs, Var.placedObjects): Absperrung 95, Pilon 236,
 * Licht 237, Nagelband 239 (ItemTools.cs:938/1391-1450). Abbauen mit E in 2 m durch dieselbe Fraktion
 * (PressEEvent.cs:169), Gegenstand zurück. /remobj (Admin ab 6) entfernt alles in 5 m (ChatEvent.cs:2091).
 *
 * Abweichungen (BUG-139): /remobj löschte im Bestand jeweils das Objekt *vor* dem gefundenen (`i - 1`, bei i = 0
 * Ausnahme) – jetzt das gefundene. Abbauen meldete den Erfolg auch, wenn das Löschen scheiterte – jetzt erst danach.
 * Wie im Bestand: Objekte leben bis zum Neustart.
 *
 * Nagelband mit Reifenwirkung (13.12.2026, Betreiber-freigegeben; im Bestand nur ein Objekt): Der Server schickt die Liste
 * der ausgelegten Nagelbänder nur bei Änderung (Auslegen, Abbauen, /remobj) bzw. beim Charakter-Laden an die Clients
 * (spikes_set). Nur der Fahrer eines Fahrzeugs prüft clientseitig in der Nähe eines Bandes (client/modules/spike-strips.ts)
 * und meldet überfahrene Reifen (spikes_hit). Der Server prüft grob (Fahrer, Band existiert, Fahrzeug in SPIKE_HIT_RANGE)
 * und verteilt den Schaden (spikes_burst an Spieler in der Nähe; bei Spielerfahrzeugen zusätzlich der gespeicherte
 * Reifenzustand wheel0–3 per State Bag). Gleiche Wirkung für alle Fahrzeuge, auch Polizei; schusssichere Reifen
 * (bulletproofTyres) platzen nicht. Ein manipulierter Client kann so nur die Reifen des eigenen Fahrzeugs zerstören.
 */
const log = createLogger('placed-objects');
interface Spec {
  model: number;
  /** Drehung um 180° (Licht, Nagelband) */
  turn: boolean;
  /** Höhe über der Spielerposition vor dem Bestands-Abzug von 1 m */
  lift: number;
  /** null = jeder darf aufstellen (Nagelband) */
  fractions: ReadonlySet<number> | null;
  text: string;
}
const STATE_AND_MEDIC = new Set(STATE_AND_MEDIC_FRACTIONS);
export const PLACEABLES: Record<number, Spec> = {
  95: { model: 682373179, turn: false, lift: 0, fractions: STATE_AND_MEDIC, text: 'Du hast eine Absperrung platziert!' },
  236: { model: 1245865676, turn: false, lift: 0, fractions: STATE_AND_MEDIC, text: 'Du hast einen Pilon platziert!' },
  237: { model: 145818549, turn: true, lift: 0, fractions: STATE_AND_MEDIC, text: 'Du hast ein Licht platziert!' },
  239: { model: 1276148988, turn: true, lift: 0.01, fractions: null, text: 'Du hast ein Nagelband platziert!' },
};
const PICKUP_RANGE = 2;
const ADMIN_RANGE = 5;

export interface Placed extends Vec3 {
  /** laufende Nummer (Nagelband-Liste an die Clients) */
  id: number;
  heading: number;
  entity: number;
  ownerCharacterId: number;
  fractionId: number;
  itemId: number;
}
const placed: Placed[] = [];
let nextId = 1;
export const placedObjects = (): readonly Placed[] => placed;
export function clearPlacedObjects(): void {
  placed.length = 0;
  lastHit.clear();
}

function deleteEntity(e: number): void {
  if (e && DoesEntityExist(e)) DeleteEntity(e);
}

export function usePlaceable(p: IvPlayer, c: Character, itemId: number): boolean {
  const spec = PLACEABLES[itemId];
  if (!spec) return false;
  // FRAKRECHTE 16.12.2026: Rang 2 → Recht „Absperrungen … aufstellen“ (Vorgabe Rang 2); Nagelband bleibt frei
  if (spec.fractions && !(spec.fractions.has(c.fractionId) && memberRight(c, R_PLACE_OBJECTS))) return false;
  if (!canStartUse(c)) return false;
  startTimedUse(c, itemId, {
    dict: 'amb@medic@standing@kneel@base',
    anim: 'base',
    flag: 49,
    ms: 5000,
    freeze: true,
    done: () => {
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
      if (!c.inv.consumeOne(itemId)) return;
      const at = p.position;
      const pos = { x: at.x, y: at.y, z: at.z + spec.lift - 1 };
      const heading = (p.heading + (spec.turn ? 180 : 0)) % 360;
      const entity = createWorldObject(spec.model, pos, heading, 'Platzierte Objekte');
      placed.push({ ...pos, id: nextId++, heading, entity, ownerCharacterId: c.characterId, fractionId: c.fractionId, itemId });
      if (itemId === SPIKE_STRIP_ITEM) broadcastSpikeStrips();
      notify(p, 'green', 'Gegenstand', spec.text);
    },
  });
  return true;
}

/** PressE: alle eigenen Fraktionsobjekte in 2 m abbauen */
export function pickUpPlaced(p: IvPlayer, c: Character): boolean {
  let any = false;
  let spikes = false;
  for (let i = placed.length - 1; i >= 0; i--) {
    const o = placed[i]!;
    if (p.distanceTo(o) > PICKUP_RANGE || o.fractionId !== c.fractionId) continue;
    deleteEntity(o.entity);
    placed.splice(i, 1);
    c.inv.addItem(o.itemId, 1);
    notify(p, 'green', 'Gegenstand', 'Du hast den Gegenstand abgebaut!');
    any = true;
    if (o.itemId === SPIKE_STRIP_ITEM) spikes = true;
  }
  if (spikes) broadcastSpikeStrips();
  return any;
}

/** /remobj */
export function removePlacedNear(p: IvPlayer): number {
  let n = 0;
  let spikes = false;
  for (let i = placed.length - 1; i >= 0; i--) {
    const o = placed[i]!;
    if (p.distanceTo(o) > ADMIN_RANGE) continue;
    deleteEntity(o.entity);
    placed.splice(i, 1);
    n++;
    if (o.itemId === SPIKE_STRIP_ITEM) spikes = true;
  }
  if (spikes) broadcastSpikeStrips();
  return n;
}

/* ---------- Nagelband: Reifenwirkung (13.12.2026) ---------- */

/** Fahrzeug darf beim Melden höchstens so weit vom Band entfernt sein (Latenz bei hoher Geschwindigkeit eingerechnet) */
export const SPIKE_HIT_RANGE = 20;
/** Spieler in diesem Umkreis bekommen den Reifenschaden sofort (weiter entfernte über den State Bag beim Hereinstreamen) */
const SPIKE_SYNC_RANGE = 400;
/** Mindestabstand zweier angenommener Treffer desselben Fahrzeugs am selben Band (ms) */
const SPIKE_HIT_COOLDOWN = 300;
/** Reifenindex (GTA) → Platz im gespeicherten Reifenzustand wheel0–3 (client/modules/vehicles.ts TYRE_INDEX) */
const SAVED_WHEEL_SLOT: Record<number, number> = { 0: 0, 1: 1, 4: 2, 5: 3 };
const lastHit = new Map<string, number>();

const spikeStrips = () => placed.filter((o) => o.itemId === SPIKE_STRIP_ITEM);
/** Liste für spikes_set: [id, x, y, z] je Band */
export const spikeStripPayload = (): string => JSON.stringify(spikeStrips().map((o) => [o.id, o.x, o.y, o.z]));

/** Nagelband-Liste an alle eingeloggten Charaktere (nur bei Änderung) */
export function broadcastSpikeStrips(): void {
  const payload = spikeStripPayload();
  for (const c of characters.values()) c.player.triggerEvent('spikes_set', payload);
}

const entityPos = (e: number): Vec3 => {
  const [x = 0, y = 0, z = 0] = GetEntityCoords(e) as number[];
  return { x, y, z };
};

/**
 * spikes_hit: Fahrer meldet überfahrene Reifen (Bitmaske GTA-Reifen 0–5) an Band stripId. Liefert die geplatzten
 * Reifen (leer = abgelehnt).
 */
export function hitSpikeStrip(p: IvPlayer, stripId: number, mask: number, now = Date.now()): number[] {
  const strip = placed.find((o) => o.id === stripId && o.itemId === SPIKE_STRIP_ITEM);
  if (!strip) return [];
  const veh = GetVehiclePedIsIn(p.ped, false);
  if (!veh || GetPedInVehicleSeat(veh, -1) !== p.ped) return [];
  const pos = entityPos(veh);
  if (dist(pos, strip) > SPIKE_HIT_RANGE) {
    log.warn(`Spieler ${p.id}: Nagelband ${stripId} gemeldet, Fahrzeug aber ${Math.round(dist(pos, strip))} m entfernt – abgelehnt`);
    return [];
  }
  const key = `${veh}:${stripId}`;
  if (now - (lastHit.get(key) ?? -Infinity) < SPIKE_HIT_COOLDOWN) return [];
  lastHit.set(key, now);
  for (const [k, t] of lastHit) if (now - t > 60_000) lastHit.delete(k);
  const st = Entity(veh).state;
  if (st.bulletproofTyres === true) return [];
  const tyres = tyresOf(mask);
  if (!tyres.length) return [];
  // Spielerfahrzeug: gespeicherten Reifenzustand mitführen (Hereinstreamen, Speichern, Reparatur über fix())
  const v = vehicleByEntity(veh);
  if (v) {
    let changed = false;
    for (const t of tyres) {
      const slot = SAVED_WHEEL_SLOT[t];
      if (slot !== undefined && v.wheels[slot] !== 1) {
        v.wheels[slot] = 1;
        changed = true;
      }
    }
    if (changed) v.publishDamage();
  }
  const netId = NetworkGetNetworkIdFromEntity(veh);
  const bits = tyres.reduce((m, t) => m | (1 << t), 0);
  for (const o of players.inRange(pos, SPIKE_SYNC_RANGE)) o.triggerEvent('spikes_burst', netId, bits);
  return tyres;
}

export function registerPlacedObjects(): void {
  onClient('spikes_hit', [arg.int(1), arg.int(1, SPIKE_TYRE_MASK_MAX)] as const, (p, stripId, mask) => {
    if (characterOf(p)) hitSpikeStrip(p, stripId, mask);
  });
  hooks.characterLoaded.add('spikeStrips', (p) => {
    if (spikeStrips().length) p.triggerEvent('spikes_set', spikeStripPayload());
  });
  for (const id of Object.keys(PLACEABLES).map(Number)) registerItemUse(id, (p, c) => void usePlaceable(p, c, id));
  onPressE('placedObjects', pickUpPlaced);
  command('/remobj', ({ p }) => {
    if (!can(p, R.remobj)) return;
    removePlacedNear(p);
  });
}
