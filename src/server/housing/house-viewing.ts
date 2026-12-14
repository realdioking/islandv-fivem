import { arg } from '../../shared/validation';
import { characterOf, type Character } from '../character/character';
import { command } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { MINUTES_MS, SECONDS_MS, scaledSetting, tunedSetting } from '../core/tuning';
import { world } from '../core/world';
import { onPressE } from '../keypress/press-e';
import { allHouses, HOUSE_BUCKET_BASE, houseAtDoor, houseById, houseWindowData, interiorById, setHouseViewingHooks, type House } from './houses';

/**
 * HOME2 (14.12.2026, docs/specs/HOME2-haus-umkleide-besichtigung-berufserfahrung.md) – Hausbesichtigung.
 *
 * Ablauf: Am Hausfenster (E an der Tür) eines unverkauften Hauses „Besichtigen“ (oder /besichtigen an der Tür). Der
 * Spieler kommt allein in einem eigenen Routing-Bucket (VIEWING_BUCKET_BASE + Account-ID) ins Interior des Hauses,
 * sieht einen Countdown (Client housing.ts) und öffnet mit E das Hausfenster im Besichtigungsmodus: „Kaufen“ bzw.
 * „Finanzieren“ (bestehender Kaufablauf, houses.ts buyHouse / economy/loans.ts buyHouseFinanced – dort ist das
 * besichtigte Haus statt der Tür erlaubt) und „Verlassen“. Nach dem Kauf bleibt er im nun eigenen Haus (Haus-Bucket).
 *
 * Sicherheit / Missbrauch:
 * - Alles serverseitig: Haus an der Tür (3 m, SEC-48), unverkauft, kein MLO-Haus, Interior vorhanden.
 * - Nicht tot, gefesselt, in Haft (Gefängnis, Adminjail, CP-Jail), im Fahrzeug, in Paintball/Fraktionskampf/
 *   Probefahrt/Camper/Interior, kein aktiver Haftbefehl (V049 `warrants`, wie laptop/warrants.ts activeWarrantsFor).
 *   So taugt die Besichtigung nicht als Versteck oder Fluchtweg.
 * - Abklingzeit je Charakter ab Start (Einstellung, Standard 5 Minuten; übersteht Aus-/Einloggen).
 * - Im Besichtigungs-Bucket ist man nie „im Haus“ (inHouseId bleibt -1): Lager, Umkleide, Garage, Ausbau, Mieter und
 *   Abschließen sind dadurch gesperrt (alle prüfen Haus-ID bzw. Tür). E öffnet nur das Besichtigungsfenster.
 * - Rückweg an den Startpunkt bei Ablauf, „Verlassen“, Tod und Respawn. Beim Verbindungsende wird der Startpunkt als
 *   Position gespeichert (lastKnownPosition wie events/paintball.ts), nie das Interior; während der Besichtigung
 *   verhindert inInterior das Speichern der Interior-Position im regelmäßigen Speicherlauf.
 * - Hat ein anderes System den Spieler inzwischen woandershin gesetzt (anderer Bucket, z. B. Adminjail), wird beim
 *   Ende nur der Zustand aufgeräumt und nicht zurückteleportiert.
 */
const log = createLogger('house-viewing');

/** Routing-Buckets der Besichtigungen (frei: 200k Häuser, 300k Lager, 400k Fraktion, 500k Camper, 700k Labor, 800k Gangwar) */
export const VIEWING_BUCKET_BASE = 900_000;
const CATEGORY = 'Immobilien';
const S_ENABLED = defineSetting({ key: 'houses.viewingEnabled', label: 'Hausbesichtigung erlaubt', category: CATEGORY, type: 'bool', default: true, hint: 'Knopf „Besichtigen“ an unverkauften Häusern' });
/** Dauer einer Besichtigung (ms) */
export const VIEWING_MS = scaledSetting('houses.viewingSeconds', 'Hausbesichtigung: Dauer', CATEGORY, SECONDS_MS, 120_000, { min: 30, max: 600 });
/** Abklingzeit zwischen zwei Besichtigungen je Charakter (ms); Schnellmodus 10 s */
export const VIEWING_COOLDOWN_MS = tunedSetting('houses.viewingCooldownMinutes', 'Hausbesichtigung: Abklingzeit (ms)', CATEGORY, MINUTES_MS, 5 * 60_000, 10_000, { min: 0, max: 240 });

interface Viewing {
  houseId: number;
  bucket: number;
  returnPos: Vec3;
  returnHeading: number;
  endsAt: number;
  timer: ReturnType<typeof setTimeout>;
}
/** laufende Besichtigungen je Charakter-ID */
const viewings = new Map<number, Viewing>();
/** Start der letzten Besichtigung je Charakter-ID (Abklingzeit) */
const lastStart = new Map<number, number>();
/** Start läuft (Haftbefehl-Abfrage) – Doppelklick */
const starting = new Set<number>();

export const viewingOf = (c: Character): Viewing | undefined => viewings.get(c.characterId);
const inVehicle = (p: IvPlayer) => GetVehiclePedIsIn(p.ped, false) !== 0;

/** Aktiver Haftbefehl (Bedingung wie laptop/warrants.ts activeWarrantsFor, Index idx_warrants_target_status) */
export async function hasActiveWarrant(characterId: number, q: Queryable = db()): Promise<boolean> {
  const rows = await q.query("SELECT 1 FROM `warrants` WHERE `target_character_id` = ? AND `status` = 'active' AND `expires_at` > NOW() LIMIT 1", [characterId]);
  return rows.length > 0;
}

/** Grund, warum der Charakter gerade nicht besichtigen darf (ohne DB); null = erlaubt */
export function viewingBlocker(p: IvPlayer, c: Character, now = Date.now()): string | null {
  if (c.dead) return 'Das geht gerade nicht!';
  if (c.cuffed || c.policeCuffed) return 'Gefesselt kannst du kein Haus besichtigen!';
  if (c.inPrison || c.adminJail || c.cpjail) return 'Das geht gerade nicht!';
  if (inVehicle(p)) return 'Steig zuerst aus deinem Fahrzeug aus!';
  if (c.inPaintball || c.fracFight || c.inVehicleTest || c.inCamper || c.inInterior || c.inHouseId > -1 || c.inStorageId > 0) return 'Das geht gerade nicht!';
  const last = lastStart.get(c.characterId);
  const cooldown = VIEWING_COOLDOWN_MS();
  if (last !== undefined && now - last < cooldown) {
    const s = Math.ceil((cooldown - (now - last)) / 1000);
    return `Du kannst erst in ${s >= 60 ? `${Math.ceil(s / 60)} Minuten` : `${s} Sekunden`} wieder ein Haus besichtigen.`;
  }
  return null;
}

/** Haus besichtigbar? (unverkauft, ohne Firma, kein MLO, Interior vorhanden) */
export function viewable(h: House): boolean {
  return !h.sold && h.ownerCharacterId === 0 && h.ownerBusinessId === 0 && !h.mlo && interiorById(h.interior) !== undefined;
}

export async function startViewing(p: IvPlayer, c: Character, houseId: number): Promise<void> {
  if (!S_ENABLED.get()) return notify(p, 'red', 'Besichtigung', 'Hausbesichtigungen sind derzeit nicht möglich.');
  if (viewings.has(c.characterId) || starting.has(c.characterId)) return notify(p, 'red', 'Besichtigung', 'Du besichtigst bereits ein Haus!');
  const h = houseAtDoor(p, houseId);
  if (!h) return;
  if (h.sold) return notify(p, 'red', 'Besichtigung', 'Besichtigen kannst du nur Häuser, die zum Verkauf stehen.');
  if (!viewable(h)) return notify(p, 'red', 'Besichtigung', 'Dieses Haus kann nicht besichtigt werden.');
  const blocked = viewingBlocker(p, c);
  if (blocked) return notify(p, 'red', 'Besichtigung', blocked);
  starting.add(c.characterId);
  let warrant: boolean;
  try {
    warrant = await hasActiveWarrant(c.characterId);
  } finally {
    starting.delete(c.characterId);
  }
  if (warrant) return notify(p, 'red', 'Besichtigung', 'Gegen dich liegt ein Haftbefehl vor – der Makler zeigt dir kein Haus.');
  // nach der Abfrage erneut prüfen (Verbindung, Ort, Zustand, Verkauf in der Zwischenzeit)
  if (!isConnected(p) || characterOf(p) !== c || viewings.has(c.characterId)) return;
  const again = houseAtDoor(p, houseId);
  const interior = again && viewable(again) ? interiorById(again.interior) : undefined;
  if (!again || !interior || viewingBlocker(p, c) !== null) return;

  const now = Date.now();
  const duration = VIEWING_MS();
  const bucket = VIEWING_BUCKET_BASE + c.accountId;
  const v: Viewing = {
    houseId: again.id,
    bucket,
    returnPos: p.position,
    returnHeading: p.heading,
    endsAt: now + duration,
    timer: setTimeout(() => endViewing(c, 'expired'), duration),
  };
  viewings.set(c.characterId, v);
  lastStart.set(c.characterId, now);
  pruneCooldowns(now);
  // inInterior: der regelmäßige Speicherlauf speichert die Interior-Position nicht (character.positionToSave)
  c.inInterior = true;
  p.dimension = bucket;
  p.position = { x: interior.x, y: interior.y, z: interior.z };
  p.heading = interior.r;
  p.triggerEvent('house_setIPL', interior.ipl);
  c.exitHouseAndJumppoint();
  c.shortFreeze();
  p.triggerEvent('house_viewing_start', again.id, Math.round(duration / 1000));
  notify(p, 'green', 'Besichtigung', `Besichtigung von Haus ${again.id}: ${Math.round(duration / 1000)} Sekunden. Mit E kannst du kaufen oder die Besichtigung verlassen.`, 10);
  log.info(`${c.fullName} (#${c.characterId}) besichtigt Haus ${again.id}`);
}

type EndReason = 'expired' | 'left' | 'died' | 'respawn';
const END_TEXT: Record<EndReason, string> = {
  expired: 'Die Besichtigungszeit ist abgelaufen.',
  left: 'Du hast die Besichtigung beendet.',
  died: 'Die Besichtigung wurde beendet.',
  respawn: 'Die Besichtigung wurde beendet.',
};

/** Besichtigung beenden und an den Startpunkt zurück (nur, wenn der Spieler noch im Besichtigungs-Bucket ist) */
export function endViewing(c: Character, reason: EndReason): void {
  const v = viewings.get(c.characterId);
  if (!v) return;
  viewings.delete(c.characterId);
  clearTimeout(v.timer);
  const p = c.player;
  if (!isConnected(p)) return;
  p.triggerEvent('house_viewing_end');
  if (p.dimension !== v.bucket) {
    // ein anderes System hat den Spieler bereits versetzt – nur aufräumen, sofern er nirgends „drin“ ist
    if (c.inHouseId <= -1 && c.inStorageId <= 0 && c.inFractionBaseId <= -1) c.inInterior = false;
    return;
  }
  c.inInterior = false;
  p.dimension = 0;
  p.position = v.returnPos;
  p.heading = v.returnHeading;
  c.exitHouseAndJumppoint();
  if (reason !== 'respawn') notify(p, 'yellow', 'Besichtigung', END_TEXT[reason]);
}

/** Gekauft während der Besichtigung: im nun eigenen Haus bleiben (Haus-Bucket, normaler Aufenthalt) */
function purchasedDuringViewing(c: Character, h: House): void {
  const v = viewings.get(c.characterId);
  if (!v || v.houseId !== h.id) return;
  viewings.delete(c.characterId);
  clearTimeout(v.timer);
  const p = c.player;
  if (!isConnected(p)) return;
  p.triggerEvent('house_viewing_end');
  if (p.dimension !== v.bucket) return;
  c.inInterior = true;
  c.inHouseId = h.id;
  p.dimension = HOUSE_BUCKET_BASE + h.id;
  notify(p, 'green', 'Haus', 'Willkommen in deinem neuen Zuhause! Die Tür ist noch abgeschlossen – mit L schließt du auf.', 10);
}

/** Verbindungsende: Zustand verwerfen, als Position den Startpunkt speichern (nie das Interior) */
function leaving(c: Character): void {
  const v = viewings.get(c.characterId);
  if (!v) return;
  viewings.delete(c.characterId);
  clearTimeout(v.timer);
  c.inInterior = false;
  c.lastKnownPosition = { ...v.returnPos };
}

function pruneCooldowns(now: number): void {
  const cooldown = VIEWING_COOLDOWN_MS();
  for (const [id, at] of lastStart) if (now - at >= cooldown) lastStart.delete(id);
}

/** E während der Besichtigung: Hausfenster im Besichtigungsmodus (Kaufen/Finanzieren/Verlassen) */
async function pressEViewing(p: IvPlayer, c: Character): Promise<boolean> {
  const v = viewings.get(c.characterId);
  if (!v) return false;
  const h = houseById(v.houseId);
  if (!h || world.eventName === 'halloween') return true;
  p.triggerEvent('window_show', 'House', JSON.stringify(await houseWindowData(c, h)));
  p.triggerEvent('mouse_set', true);
  return true;
}

export function registerHouseViewing(): void {
  setHouseViewingHooks({
    houseOf: (c) => viewings.get(c.characterId)?.houseId ?? -1,
    purchased: purchasedDuringViewing,
    windowInfo: (c, h) => {
      const v = viewings.get(c.characterId);
      return { viewing: v?.houseId === h.id, canView: !v && S_ENABLED.get() && viewable(h) };
    },
  });
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  onClient('house_view', [arg.int(0, 1_000_000)] as const, withChar(startViewing), { cost: 5 }); // DB-Abfrage (Haftbefehl)
  onClient('house_viewing_leave', [], withChar((_p, c) => endViewing(c, 'left')));
  // Während der Besichtigung hat E Vorrang (sonst griffe z. B. der Interior-Ausgang eines anderen Systems)
  onPressE('houseViewing', pressEViewing, true);
  command(
    '/besichtigen',
    async ({ p, c }) => {
      if (viewings.has(c.characterId)) return endViewing(c, 'left');
      const h = nearestDoorHouse(p);
      if (h) return startViewing(p, c, h.id);
      notify(p, 'red', 'Besichtigung', 'Stell dich an die Tür eines Hauses, das zum Verkauf steht.');
    },
    { group: 'Allgemein', usage: '/besichtigen', desc: 'freies Haus an der Haustür besichtigen bzw. die Besichtigung verlassen' },
  );
  hooks.characterDied.add('houseViewing', (p) => {
    const c = characterOf(p);
    if (c) endViewing(c, 'died');
  });
  hooks.characterRespawned.add('houseViewing', (p) => {
    const c = characterOf(p);
    if (c) endViewing(c, 'respawn');
  });
  hooks.playerLeaving.add('houseViewing', (p) => {
    const c = characterOf(p);
    if (c) leaving(c);
  });
}

/** /besichtigen: unverkauftes Haus an der Tür (Reichweite wie houseAtDoor), nächstes zuerst */
function nearestDoorHouse(p: IvPlayer): House | undefined {
  let best: { h: House; d: number } | undefined;
  for (const h of allHouses()) {
    if (h.sold || !houseAtDoor(p, h.id)) continue;
    const d = p.distanceTo({ x: h.x, y: h.y, z: h.z });
    if (!best || d < best.d) best = { h, d };
  }
  return best?.h;
}

/** Für Tests */
export function resetHouseViewings(): void {
  for (const v of viewings.values()) clearTimeout(v.timer);
  viewings.clear();
  lastStart.clear();
  starting.clear();
}
