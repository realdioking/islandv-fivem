import { characterOf, characters } from '../character/character';
import { hooks } from '../core/hooks';
import { announceAll, notify } from '../core/notify';
import { players, type IvPlayer, type Vec3 } from '../core/player';
import { announceColor } from '../admin/commands/shared';
import { Fraction, STATE_FRACTIONS } from '../../shared/fractions';
import { arg } from '../../shared/validation';
import { defineSetting } from '../core/server-settings';
import { logService } from '../fraction/service-log';
import { effectiveMinRank, memberRight } from '../fraction/member-rights';
import { APP_RIGHTS } from './app-rights';
import { MINUTES_MS, scaledSetting, SECONDS_MS } from '../core/tuning';

/**
 * PLY-11 Laptop – Rundmeldungen und Sperrzonen (RemoteEvent/Laptop/Apps/LaptopRundmeldungEvent.cs).
 * Die Datei hat im Bestand keine eigenen [RemoteEvent]s: die Fraktions-Apps rufen die Funktionen mit ihrem Präfix auf
 * (laptop_lspd_sendNotification → sendNotification(p, text, 'lspd'), laptop_GOVERMENT_announceZone →
 * announceZone(p, name, radius, 'GOVERMENT') usw.).
 *
 * Abweichungen mit Grund:
 * - BUG: Neu verbundene/gespawnte Spieler bekamen im Bestand keine Sperrzonen-Blips (client:createZoneBlip ging nur
 *   beim Anlegen an die damals verbundenen Spieler). Hier beim Spawn nachgereicht (hooks.characterSpawned).
 * - BUG: SendZonesToAllPlayers schickte die Liste nur unter dem Präfix des Auslösers (z.B. laptop_lspd_setZones auch an
 *   FIB/DOJ/Army). Die Liste ist global; damit jede geöffnete Sperrzonen-Ansicht aktuell bleibt, geht sie an jeden
 *   Berechtigten unter allen Sperrzonen-Präfixen (lspd, fib, GOVERMENT, army).
 * - „Es existiert aktuell keine Sperrzone.“ war ein SendChatMessage (RAGE-Chat ausgeblendet) – hier als Benachrichtigung.
 * - Texte werden serverseitig begrenzt (Bestand: unbegrenzt, Ansage an alle Spieler).
 */

/** Zeitabstand der wiederholten Sperrzonen-Ansage (Bestand: 10 * 60 * 1000, Kommentar sagte fälschlich 5 Minuten). */
export const ZONE_ANNOUNCE_INTERVAL_MS = 10 * 60 * 1000;
/** 13.12.2026: Einstellungen (Kategorie „Rundmeldung“), Standard = bisherige Werte; Intervall gilt für neu angelegte Sperrzonen */
const CATEGORY = 'Rundmeldung';
const zoneAnnounceMs = scaledSetting('rundmeldung.zoneAnnounceMinutes', 'Sperrzone: Ansage wiederholen alle', CATEGORY, MINUTES_MS, ZONE_ANNOUNCE_INTERVAL_MS, { min: 1, max: 120 }, 'gilt für danach angelegte Sperrzonen');
const rundmeldungCooldownMs = scaledSetting('rundmeldung.cooldownSeconds', 'Rundmeldung/Szenario-Ansage: Abstand je Person', CATEGORY, SECONDS_MS, 30_000, { min: 0, max: 3600 }, '0 = ohne Abstand');
const S_ZONES_PER_FRACTION = defineSetting({ key: 'rundmeldung.zonesPerFraction', label: 'Sperrzonen gleichzeitig je Fraktion (max.)', category: CATEGORY, type: 'int', default: 5, min: 1, max: 50 });
/** Sicherheitsgrenzen für Texte, die an alle Spieler gehen (Bestand: keine). */
export const RUNDMELDUNG_MAX_TEXT = 1000;
export const ZONE_NAME_MAX = 100;
/** Präfixe der Apps mit Sperrzonen-Ansicht (rundmeldung.js: lspd, fib, GOVERMENT, army). */
export const ZONE_PREFIXES = ['lspd', 'fib', 'GOVERMENT', 'army'] as const;

export interface ZoneData {
  id: number;
  name: string;
  position: Vec3;
  radius: number;
  creatorName: string;
  creatorFractionID: number;
}

let nextZoneId = 1;
const activeZones: ZoneData[] = [];
const zoneAnnounceTimers = new Map<number, ReturnType<typeof setInterval>>();

/** Aktuelle Sperrzonen (Kopie). */
export function activeZoneList(): ZoneData[] {
  return activeZones.map((z) => ({ ...z, position: { ...z.position } }));
}

/** GetFractionName */
export function rundmeldungFractionName(fractionID: number): string {
  switch (fractionID) {
    case 1: return 'LSMC';
    case 2: return 'LSPD';
    case 3: return 'FIB';
    case 4: return 'DRIVING';
    case 6: return 'DOJ';
    case 7: return 'ARMY';
    case 9: return 'SPECIAL';
    default: return 'UNBEKANNT';
  }
}

/** IsAllowedFractionForEvent: nur die eigene Fraktion des Präfixes */
export function isAllowedFractionForEvent(fractionID: number | null | undefined, eventPrefix: string): boolean {
  if (fractionID === null || fractionID === undefined || fractionID === 0) return false;
  switch (String(eventPrefix).toLowerCase()) {
    case 'lspd': return fractionID === Fraction.SAPD;
    case 'fib': return fractionID === Fraction.FIB;
    case 'goverment': return fractionID === Fraction.DOJ;
    case 'army': return fractionID === Fraction.ARMY;
    case 'driving': return fractionID === Fraction.DMV;
    case 'lsmc': return fractionID === Fraction.SAMD;
    default: return false;
  }
}


/** Standard; live über rundmeldung.cooldownSeconds */
export const RUNDMELDUNG_COOLDOWN_MS = 30_000;
const lastRundmeldung = new Map<number, number>();
/** Höchstzahl gleichzeitiger Sperrzonen je Fraktion – Standard; live über rundmeldung.zonesPerFraction */
export const ZONES_PER_FRACTION = 5;

/** SendNotification: Rundmeldung an alle (eigene Fraktion des Präfixes, ab Rang 7) */
export function sendNotification(p: IvPlayer, text: string, eventPrefix: string): void {
  const c = characterOf(p);
  if (!c) return;
  if (!isAllowedFractionForEvent(c.fractionId, eventPrefix) || !memberRight(c, APP_RIGHTS.broadcast)) return; // FRAKRECHTE 16.12.2026: Vorgabe Rang 7
  // Audit 12.12.2026: nur im Dienst, mit Abstand zwischen zwei Meldungen (gegen Spam an alle Spieler)
  if (!c.duty) return notify(p, 'red', 'Rundmeldung', 'Du bist nicht im Dienst!');
  if (typeof text !== 'string' || text.trim() === '' || text.length > RUNDMELDUNG_MAX_TEXT) return;
  const last = lastRundmeldung.get(c.characterId) ?? 0;
  if (Date.now() - last < rundmeldungCooldownMs()) return notify(p, 'red', 'Rundmeldung', 'Bitte warte kurz vor der nächsten Rundmeldung.');
  lastRundmeldung.set(c.characterId, Date.now());
  logService(c, 'broadcast_send', text); // LAPSTAFF 14.12.2026: öffentliche Ansage an alle Spieler (kein Geheimnis), gekürzt auf 255 Zeichen
  // Staats-Rundmeldungen blau (Betreiberwunsch 12.12.2026; Bestand rot)
  announceAll(rundmeldungFractionName(c.fractionId), text, announceColor('blue'), 20);
}

function startZoneAnnounceTimer(zoneId: number, fractionName: string, announceText: string, color: string): void {
  stopZoneAnnounceTimer(zoneId);
  const timer = setInterval(() => {
    if (!activeZones.some((z) => z.id === zoneId)) {
      stopZoneAnnounceTimer(zoneId);
      return;
    }
    announceAll(fractionName, announceText, color, 20);
  }, zoneAnnounceMs());
  zoneAnnounceTimers.set(zoneId, timer);
}

function stopZoneAnnounceTimer(zoneId: number): void {
  const t = zoneAnnounceTimers.get(zoneId);
  if (t !== undefined) clearInterval(t);
  zoneAnnounceTimers.delete(zoneId);
}

/** Erlaubter Sperrzonen-Radius in Metern (Bestand C#: 10–500; die Oberfläche erlaubte fälschlich 25–2000) */
export const ZONE_RADIUS_MIN = 10;
export const ZONE_RADIUS_MAX = 500;

/**
 * Kartengrenzen für Sperrzonen am Kartenmarker (Betreiberwunsch 13.12.2026). Großzügig um Los Santos/Blaine County
 * (ca. x −4000…4500, y −4000…8000) inklusive Küstengewässer und Cayo Perico (ca. x 3500…5800, y −6000…−4200).
 * Ein Marker außerhalb wird abgelehnt (manipulierter Client oder Marker weit draußen auf dem Meer).
 */
export const ZONE_MAP_BOUNDS = { minX: -5000, maxX: 6000, minY: -7000, maxY: 9000 } as const;

/**
 * Argumente von laptop_<präfix>_announceZone (lspd.ts, fib.ts, state-app.ts): Name, Radius, optional Marker-x/-y.
 * Die Marker-Werte prüft parseZoneMarker selbst, damit der Spieler bei ungültigem Marker eine Meldung bekommt.
 */
export const ZONE_ANNOUNCE_ARGS = [arg.str(ZONE_NAME_MAX), arg.int(0, 100_000), arg.optional(arg.any(), null), arg.optional(arg.any(), null)] as const;

/** Ergebnis der Marker-Prüfung: kein Marker, ungültiger Marker oder gültige x/y-Position */
export type ZoneMarker = { kind: 'none' } | { kind: 'invalid' } | { kind: 'ok'; x: number; y: number };

/**
 * Prüft die vom Client gelesene Kartenmarker-Position (IsWaypointActive/GetBlipInfoIdCoord). Beide Werte fehlen → kein
 * Marker (Fallback Spielerposition). Sonst müssen beide endliche Zahlen innerhalb von ZONE_MAP_BOUNDS sein.
 */
export function parseZoneMarker(x: unknown, y: unknown): ZoneMarker {
  const missing = (v: unknown) => v === undefined || v === null;
  if (missing(x) && missing(y)) return { kind: 'none' };
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return { kind: 'invalid' };
  const b = ZONE_MAP_BOUNDS;
  if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) return { kind: 'invalid' };
  return { kind: 'ok', x, y };
}

/**
 * AnnounceZone: Sperrzone (ab Rang 8). Mittelpunkt ist der Kartenmarker des Erstellers, falls gesetzt (13.12.2026),
 * sonst wie im Bestand die eigene Position. Die Höhe am Marker kennt der Server nicht – z = 0 (der Radius-Blip nutzt
 * nur x/y).
 */
export function announceZone(p: IvPlayer, zoneName: string, radius: number, eventPrefix: string, markerX?: unknown, markerY?: unknown): void {
  const c = characterOf(p);
  if (!c) return;
  if (!isAllowedFractionForEvent(c.fractionId, eventPrefix)) return;
  // FRAKRECHTE 16.12.2026: Einzelrecht oder Rangschwelle (Vorgabe Rang 8)
  if (!memberRight(c, APP_RIGHTS.zones)) return notify(p, 'red', 'Sperrzone', `Sperrzonen gibt es ab Rang ${effectiveMinRank(c.fractionId, APP_RIGHTS.zones)}.`);
  if (!c.duty) return notify(p, 'red', 'Sperrzone', 'Du bist nicht im Dienst!');
  const maxZones = S_ZONES_PER_FRACTION.get();
  if (activeZones.filter((z) => z.creatorFractionID === c.fractionId).length >= maxZones) {
    return notify(p, 'red', 'Sperrzone', `Deine Fraktion hat bereits ${maxZones} aktive Sperrzonen.`);
  }
  if (typeof radius !== 'number' || !Number.isFinite(radius) || radius < ZONE_RADIUS_MIN || radius > ZONE_RADIUS_MAX) {
    return notify(p, 'red', 'Sperrzone', `Radius ${ZONE_RADIUS_MIN}–${ZONE_RADIUS_MAX} m`);
  }
  if (typeof zoneName !== 'string' || zoneName.trim() === '' || zoneName.length > ZONE_NAME_MAX) return;
  const marker = parseZoneMarker(markerX, markerY);
  if (marker.kind === 'invalid') return notify(p, 'red', 'Sperrzone', 'Der Kartenmarker liegt außerhalb der Karte.');
  // C#: int-Parameter
  const r = Math.trunc(radius);

  const zone: ZoneData = {
    id: nextZoneId++,
    name: zoneName.trim(),
    position: marker.kind === 'ok' ? { x: marker.x, y: marker.y, z: 0 } : { ...p.position },
    radius: r,
    creatorName: `${c.firstname} ${c.lastname}`,
    creatorFractionID: c.fractionId,
  };
  activeZones.push(zone);
  logService(c, 'zone_announce', `${r} m`, zone.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(p, 'green', 'Sperrzone', marker.kind === 'ok' ? 'Sperrzone am Kartenmarker erstellt.' : 'Kein Kartenmarker gesetzt – Sperrzone an deiner Position erstellt.');

  const fractionName = rundmeldungFractionName(c.fractionId);
  const color = announceColor('blue');
  // Bestand: der ungetrimmte Name im Ansagetext
  const announceText = `${zoneName} (+${r}m) ist ab sofort eine Sperrzone. Unbefugtes betreten oder befahren wird mit einer Festnahme geahndet!`;
  announceAll(fractionName, announceText, color, 20);

  for (const target of players.all()) {
    target.triggerEvent('client:createZoneBlip', zone.id, zone.position.x, zone.position.y, zone.position.z, zone.radius);
  }

  startZoneAnnounceTimer(zone.id, fractionName, announceText, color);
  sendZonesToAllPlayers(eventPrefix);
}

/** CancelZone: Sperrzone aufheben (zoneId 0 = erste Zone, Legacy) */
export function cancelZone(p: IvPlayer, zoneId: number, eventPrefix: string): void {
  const c = characterOf(p);
  if (!c) return;
  if (!isAllowedFractionForEvent(c.fractionId, eventPrefix) || !memberRight(c, APP_RIGHTS.zones)) return; // FRAKRECHTE 16.12.2026
  // Audit 12.12.2026: nur im Dienst; Legacy-ID 0 hebt nur die erste Zone der eigenen Fraktion auf (nicht fremde)
  if (!c.duty) return notify(p, 'red', 'Sperrzone', 'Du bist nicht im Dienst!');

  const idx = !zoneId ? activeZones.findIndex((z) => z.creatorFractionID === c.fractionId) : activeZones.findIndex((z) => z.id === zoneId);
  if (idx < 0) {
    notify(p, 'red', 'Sperrzone', 'Es existiert aktuell keine Sperrzone.');
    return;
  }
  const [zone] = activeZones.splice(idx, 1);
  logService(c, 'zone_cancel', '', zone.name); // LAPSTAFF 14.12.2026: Dienstprotokoll

  const fractionName = rundmeldungFractionName(c.fractionId);
  const playerName = `${c.firstname} ${c.lastname}`;
  const announceText = `Die Sperrzone '${zone.name}' wurde aufgehoben. Vielen dank für ihre Kooperation und Geduld!`;
  const color = announceColor('blue');

  stopZoneAnnounceTimer(zone.id);
  announceAll(fractionName, announceText, color, 20);

  for (const entry of characters.values()) {
    if (entry.player.exists && STATE_FRACTIONS.includes(entry.fractionId)) {
      notify(entry.player, 'green', 'Sperrzone', `${playerName} hat die Sperrzone '${zone.name}' aufgehoben.`);
    }
  }

  for (const target of players.all()) {
    if (target.exists) target.triggerEvent('client:removeZoneBlip', zone.id);
  }

  sendZonesToAllPlayers(eventPrefix);
}

/** GetZones (ab Rang 8) */
export function getZones(p: IvPlayer, eventPrefix: string): void {
  const c = characterOf(p);
  if (!c) return;
  if (!isAllowedFractionForEvent(c.fractionId, eventPrefix) || !memberRight(c, APP_RIGHTS.zones)) return; // FRAKRECHTE 16.12.2026
  sendZonesToPlayer(p, eventPrefix);
}

function zonesJson(): string {
  return JSON.stringify(activeZones.map((z) => ({ id: z.id, name: z.name, radius: z.radius, creatorName: z.creatorName })));
}

function sendZonesToPlayer(p: IvPlayer, eventPrefix: string): void {
  p.triggerEvent(`laptop_${eventPrefix}_setZones`, zonesJson());
}

/** SendZonesToAllPlayers: Staatsfraktionen (2,3,6,7) ab Rang 8 */
function sendZonesToAllPlayers(eventPrefix: string): void {
  const json = zonesJson();
  const prefixes = new Set<string>([eventPrefix, ...ZONE_PREFIXES]);
  for (const c of characters.values()) {
    if (STATE_FRACTIONS.includes(c.fractionId) && memberRight(c, APP_RIGHTS.zones)) { // FRAKRECHTE 16.12.2026
      for (const prefix of prefixes) c.player.triggerEvent(`laptop_${prefix}_setZones`, json);
    }
  }
}

const SCENARIOS: Record<string, string> = {
  staatsbank: 'Die Staatsbank',
  juwelier: 'Der Juwelier',
  humanelabs: 'Das Humane Labs',
  casino: 'Das Casino',
  mazebank: 'Die Maze Bank',
};

/** SendMessage: vorgefertigte Szenario-Ansagen (ab Rang 8) */
export function sendMessage(p: IvPlayer, messageType: string, eventPrefix: string): void {
  const c = characterOf(p);
  if (!c) return;
  if (!isAllowedFractionForEvent(c.fractionId, eventPrefix) || !memberRight(c, APP_RIGHTS.broadcastScenario)) return; // FRAKRECHTE 16.12.2026: Vorgabe Rang 8
  // Audit 12.12.2026: nur im Dienst und mit demselben Abstand wie sendNotification (Ansage an alle Spieler)
  if (!c.duty) return notify(p, 'red', 'Rundmeldung', 'Du bist nicht im Dienst!');
  const known = ['warentransportstart', 'warentransport', 'warentransportend'].includes(messageType) || Object.prototype.hasOwnProperty.call(SCENARIOS, messageType);
  if (!known) return;
  const last = lastRundmeldung.get(c.characterId) ?? 0;
  if (Date.now() - last < rundmeldungCooldownMs()) return notify(p, 'red', 'Rundmeldung', 'Bitte warte kurz vor der nächsten Rundmeldung.');
  lastRundmeldung.set(c.characterId, Date.now());
  logService(c, 'broadcast_scenario', Object.prototype.hasOwnProperty.call(SCENARIOS, messageType) ? SCENARIOS[messageType] : messageType); // LAPSTAFF 14.12.2026
  const fractionName = rundmeldungFractionName(c.fractionId);
  switch (messageType) {
    case 'warentransportstart':
      announceAll(fractionName, 'Vorbereitungen für den staatlichen Warentransport laufen! Die Route wird gesichert. Unbefugtes Betreten wird geahndet.', announceColor('blue'), 20);
      break;
    case 'warentransport':
      announceAll(fractionName, 'Der staatliche Warentransport rollt! Annäherungen oder Störungen sind verboten und werden mit einer Festnahme geahndet!', announceColor('blue'), 20);
      break;
    case 'warentransportend':
      announceAll(fractionName, 'Der staatliche Warentransport ist abgeschlossen. Die Sperrungen werden aufgehoben.', announceColor('blue'), 20);
      break;
    default: {
      const scenarioName = Object.prototype.hasOwnProperty.call(SCENARIOS, messageType) ? SCENARIOS[messageType] : undefined;
      if (scenarioName === undefined) return;
      announceAll(fractionName, `${scenarioName} und die Umgebung sind ab sofort eine Sperrzone. Unbefugtes betreten oder befahren wird mit einer Festnahme geahndet!`, announceColor('blue'), 20);
    }
  }
}

/** Nur für Tests: Zustand zurücksetzen */
export function resetZonesForTests(): void {
  for (const id of [...zoneAnnounceTimers.keys()]) stopZoneAnnounceTimer(id);
  activeZones.length = 0;
  nextZoneId = 1;
  lastRundmeldung.clear();
}

/**
 * Keine eigenen RemoteEvents (siehe oben). Registriert nur das Nachreichen der Sperrzonen-Blips beim Spawn.
 */
export function registerLaptopRundmeldung(): void {
  hooks.characterSpawned.add('laptop-sperrzonen', (p) => {
    for (const z of activeZones) p.triggerEvent('client:createZoneBlip', z.id, z.position.x, z.position.y, z.position.z, z.radius);
  });
}
