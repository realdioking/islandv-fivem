import { trackAchievement } from '../character/achievements';
import { defineSettingTool } from '../admin/settings-tools';
import { characterOf, characters, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { command, joinFrom, tryInt } from '../chat/registry';
import { logAdmin } from '../admin/log';
import { MOVE_RULES } from '../anticheat/movement';
import { anticheatLog } from '../anticheat/report';
import { db, type Queryable } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type Vec3 } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { MINUTES_MS, quickTest, scaledSetting, tune, tunedSetting } from '../core/tuning';
import { onlineOnDuty } from '../fraction/core';
import { addHeatFor, HEAT } from '../fraction/heat';
import { itemDef } from '../inventory/catalog';
import { vehicleByEntity } from '../vehicles/vehicle';
import { Fraction, STATE_FRACTIONS } from '../../shared/fractions';
import { roundMoney } from '../../shared/math';
import { payDirtyExact } from './laundering';

/**
 * CRIME2 (13.12.2026, Betreiberwunsch) – Schmuggel über See und Luft gegen das Army-Radar. Spezifikation
 * docs/specs/CRIME2-schmuggel-geldwaesche.md.
 *
 * Am Startpunkt einer Route (/schmuggel start) gibt es eine Schmuggelkiste (Item 711); sie muss mit einem Boot (Route „sea“)
 * bzw. Heli/Flugzeug (Route „air“) zum Abgabepunkt. Ein Servertakt alle 2 s liest die Spielerposition: Fahrzeugtyp
 * (Fahrzeugregister, sonst GetVehicleType), Annäherung ans Ziel im passenden Fahrzeug (seit Gesamtprüfung 13.12.2026), Radarzonen (Ortung der Army im
 * Dienst über das vorhandene Client-Event radar_mark), Abgabe im Radius. Fehlschläge sind fair: Kiste weg, keine Strafe
 * außer der Abklingzeit. Abfangen = Durchsuchen/Beschlagnahmen der Kiste über das normale Inventar.
 */
const log = createLogger('smuggling');

export const SMUGGLE_CRATE_ITEM = 711;
export const TICK_MS = 2000;
/**
 * Gesamtprüfung 13.12.2026 – Sprungprüfung je Takt: erlaubt sind `MOVE_RULES.aircraftSpeed · Δt + MOVE_RULES.vehicleSlack`
 * (Standard 200 m/s ≈ 720 km/h + 25 m, per /acset einstellbar, dieselben Werte wie das Bewegungs-Anti-Cheat). Das
 * schnellste Luftfahrzeug in GTA liegt deutlich darunter, die Grenze entspricht dem bisherigen MAX_STEP_M (400 m je 2 s)
 * und wächst mit Δt, damit Server-Hänger (längerer Takt) keinen Fehlalarm auslösen. Darüber ohne Ortswechsel durch den
 * Server = unplausibel → Lieferung ungültig + log_anticheat (kein Strike, kein Bann – wie races.ts invalidRun).
 */
const jumpAllowed = (dtMs: number) => MOVE_RULES.aircraftSpeed * (Math.max(dtMs, TICK_MS) / 1000) + MOVE_RULES.vehicleSlack;
/** Markierungs-IDs abseits der /abfangen-Markierungen (fraction/air-sea-radar.ts zählt ab 1) */
const MARK_BASE = 7_100_000;

export type SmuggleKind = 'sea' | 'air';
export type ZoneKind = SmuggleKind | 'both';
export interface SmuggleRoute {
  id: number;
  name: string;
  kind: SmuggleKind;
  start: Vec3;
  drop: Vec3 | null;
  enabled: boolean;
}
export interface RadarZone {
  id: number;
  name: string;
  x: number;
  y: number;
  radius: number;
  kind: ZoneKind;
}

const CAT = 'Schmuggel';
const int = (key: string, label: string, def: number, min: number, max: number, hint?: string) =>
  defineSetting({ key, label, category: CAT, type: 'int', default: def, min, max, ...(hint ? { hint } : {}) });
const S = {
  rewardSea: int('smuggling.rewardSea', 'Belohnung Seeroute ($)', 10_000, 0, 10_000_000),
  rewardAir: int('smuggling.rewardAir', 'Belohnung Luftroute ($)', 15_000, 0, 10_000_000),
  rewardDirty: defineSetting({ key: 'smuggling.rewardDirty', label: 'Belohnung als Schwarzgeld', category: CAT, type: 'bool', default: true, hint: 'aus = Bargeld' }),
  minArmy: int('smuggling.minArmyOnDuty', 'Army im Dienst (min.)', 1, 0, 100, 'Schnellmodus: 0'),
  minState: int('smuggling.minStateOnDuty', 'Staat im Dienst (SAPD/FIB/DOJ/Army, min.)', 4, 0, 200, 'Schnellmodus: 0'),
  maxActive: int('smuggling.maxActive', 'Gleichzeitige Aufträge serverweit (max.)', 3, 1, 50),
  startRadius: int('smuggling.startRadius', 'Startpunkt: Reichweite (m)', 10, 2, 100),
  // SEAROUTE 15.12.2026: Seerouten starten auf offener See (Übergabe vom Frachter) – vom Boot aus größere Reichweite
  startRadiusSea: int('smuggling.startRadiusSea', 'Startpunkt Seeroute: Reichweite (m)', 40, 5, 300),
  radiusSea: int('smuggling.deliveryRadiusSea', 'Abgabe Boot: Radius (m)', 30, 5, 500),
  radiusAir: int('smuggling.deliveryRadiusAir', 'Abgabe Luftfahrzeug: Radius (m)', 60, 5, 500),
  craftShare: int('smuggling.minCraftSharePercent', 'Mindestanteil der Strecke im passenden Fahrzeug (%)', 50, 0, 100, 'Annäherung ans Ziel: Luftlinie beim Start bis zum Abgaberadius'),
  airMinAltitude: int('smuggling.airMinAltitude', 'Radar erfasst Luftfahrzeuge erst über (m Höhe)', 80, 0, 3000, 'Höhe über dem Meeresspiegel; darunter unsichtbar'),
  pingEvery: int('smuggling.pingIntervalSeconds', 'Radar: Ortung an die Army alle (Sekunden)', 10, 2, 600),
  pingVisible: int('smuggling.pingVisibleSeconds', 'Radar: Ortung sichtbar (Sekunden)', 8, 2, 600),
};
tune('Schmuggel: Army im Dienst (min.)', 1, 0);
tune('Schmuggel: Staat im Dienst (min.)', 4, 0);
const minArmy = () => (quickTest() ? 0 : S.minArmy.get());
const minState = () => (quickTest() ? 0 : S.minState.get());
const playerCooldown = tunedSetting('smuggling.playerCooldown', 'Schmuggel: Abklingzeit je Spieler (ms)', CAT, MINUTES_MS, 60 * 60_000, 30_000, { min: 0, max: 1440 });
const fractionCooldown = tunedSetting('smuggling.fractionCooldown', 'Schmuggel: Abklingzeit je Fraktion (ms)', CAT, MINUTES_MS, 30 * 60_000, 30_000, { min: 0, max: 1440 });
const timeLimit = scaledSetting('smuggling.timeLimit', 'Schmuggel: Zeitlimit je Auftrag', CAT, MINUTES_MS, 40 * 60_000, { min: 5, max: 240 });

const R = defineRights('Schmuggel', {
  manage: { key: 'smuggling.manage', label: '/schmuggeladmin – Schmuggelrouten und Radarzonen verwalten', minRank: 6 },
});

const routes = new Map<number, SmuggleRoute>();
const zones = new Map<number, RadarZone>();
export const smuggleRoutes = (): SmuggleRoute[] => [...routes.values()];
export const radarZones = (): RadarZone[] => [...zones.values()];

const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const usable = (r: SmuggleRoute): r is SmuggleRoute & { drop: Vec3 } => r.enabled && r.drop !== null;
const kindText = (k: SmuggleKind) => (k === 'sea' ? 'Boot' : 'Heli oder Flugzeug');

/* ---------- Laden ---------- */

const n = (v: unknown) => Number(v);
export async function loadSmuggling(q: Queryable = db()): Promise<{ routes: number; zones: number }> {
  const rr = await q.query('SELECT * FROM `smuggle_route`');
  routes.clear();
  for (const r of rr) {
    const hasDrop = r.drop_x != null && r.drop_y != null && r.drop_z != null;
    routes.set(n(r.id), {
      id: n(r.id),
      name: String(r.name ?? ''),
      kind: r.kind === 'air' ? 'air' : 'sea',
      start: { x: n(r.start_x), y: n(r.start_y), z: n(r.start_z) },
      drop: hasDrop ? { x: n(r.drop_x), y: n(r.drop_y), z: n(r.drop_z) } : null,
      enabled: n(r.enabled) === 1,
    });
  }
  const zr = await q.query('SELECT * FROM `smuggle_radar_zone`');
  zones.clear();
  for (const z of zr) {
    const kind: ZoneKind = z.kind === 'air' ? 'air' : z.kind === 'both' ? 'both' : 'sea';
    zones.set(n(z.id), { id: n(z.id), name: String(z.name ?? ''), x: n(z.x), y: n(z.y), radius: n(z.radius), kind });
  }
  return { routes: routes.size, zones: zones.size };
}

/* ---------- Fahrzeug ---------- */

/** GetVehicleType (Server) → vehicleType des Bestands (2 Boot, 3 Heli, 4 Flugzeug) */
const NATIVE_TYPE: Record<string, number> = { boat: 2, submarine: 2, heli: 3, plane: 4 };

export interface Craft {
  kind: SmuggleKind;
  vehicleId: number;
  label: string;
  type: number;
}
/** Boot/Luftfahrzeug, in dem der Charakter sitzt (serverseitig über das Modell bestimmt) */
export function craftOf(c: Character): Craft | null {
  const ent = GetVehiclePedIsIn(c.player.ped, false);
  if (!ent) return null;
  const v = vehicleByEntity(ent);
  const type = v ? v.vehicleType : (NATIVE_TYPE[String(GetVehicleType(ent))] ?? 0);
  if (type === 2) return { kind: 'sea', vehicleId: v?.id ?? 0, label: v ? v.displayName || v.modelName : 'Boot', type };
  if (type === 3 || type === 4) return { kind: 'air', vehicleId: v?.id ?? 0, label: v ? v.displayName || v.modelName : type === 3 ? 'Heli' : 'Flugzeug', type };
  return null;
}

/** Zone erfasst dieses Fahrzeug an dieser Position? (Luft nur oberhalb der Mindesthöhe) */
export function detectingZone(craft: Craft, pos: Vec3): RadarZone | undefined {
  if (craft.kind === 'air' && pos.z < S.airMinAltitude.get()) return undefined;
  return radarZones().find((z) => (z.kind === 'both' || z.kind === craft.kind) && dist2(pos, z) <= z.radius);
}

/* ---------- Aufträge ---------- */

interface Job {
  seq: number;
  c: Character;
  route: SmuggleRoute & { drop: Vec3 };
  startedAt: number;
  expiresAt: number;
  last: Vec3;
  /** Gesamtprüfung 13.12.2026: Zeitpunkt und Dimension der letzten Positionsprobe (Sprungprüfung) */
  lastAt: number;
  lastDim: number;
  /** Luftlinie zum Ziel beim Start (Grundlage des Mindestanteils) */
  initialDist: number;
  /** kleinste bisher erreichte Luftlinie zum Ziel */
  best: number;
  /**
   * Gesamtprüfung 13.12.2026: im passenden Fahrzeug erreichte Annäherung ans Ziel (Reduktion der kleinsten Luftlinie).
   * Vorher zählte jede Bewegung (Kreisen im Boot neben dem Ziel reichte); jetzt nur neue Bestnähe – Hin- und
   * Herfahren bringt nichts, Strecke im Auto senkt die Bestnähe ohne Anrechnung.
   */
  craftDist: number;
  lastPing: number;
  zone: number | null;
  unmark: ReturnType<typeof setTimeout> | null;
  /** Hinweis „zu wenig im passenden Fahrzeug“ schon gezeigt */
  warned: boolean;
}
/** characterId → laufender Auftrag */
const jobs = new Map<number, Job>();
const playerCd = new Map<number, number>();
const fractionCd = new Map<number, number>();
let seq = 0;

export const activeSmuggle = (characterId: number) => jobs.get(characterId);
const crates = (c: Character) => c.inv.getItemAmount(SMUGGLE_CRATE_ITEM) + c.inv.getBackpackItemAmount(SMUGGLE_CRATE_ITEM);
/** Gesamtprüfung 13.12.2026: alle Kisten aus Tasche und Rucksack (vorher nur eine – eine zweite, weitergegebene blieb) */
function removeAllCrates(c: Character): void {
  if (c.inv.getItemAmount(SMUGGLE_CRATE_ITEM) > 0) c.inv.removeItem(SMUGGLE_CRATE_ITEM);
  if (c.inv.getBackpackItemAmount(SMUGGLE_CRATE_ITEM) > 0) c.inv.removeBackpackItem(SMUGGLE_CRATE_ITEM);
}
const minutesText = (ms: number) => `${Math.max(1, Math.ceil(ms / 60_000))} min`;

function logSmuggle(job: Job, result: string, reward: number, dirty: boolean): void {
  db()
    .execute('INSERT INTO `log_smuggling` (`character_id`, `fraction_id`, `route_id`, `result`, `reward`, `dirty`) VALUES (?, ?, ?, ?, ?, ?)', [
      job.c.characterId,
      job.c.fractionId,
      job.route.id,
      result,
      reward,
      dirty ? 1 : 0,
    ])
    .catch((e: unknown) => log.error('log_smuggling nicht geschrieben', e));
}

const armyOnDuty = (): Character[] => [...characters.values()].filter((o) => o.loaded && o.fractionId === Fraction.ARMY && o.duty && isConnected(o.player));

function unmarkArmy(job: Job): void {
  if (job.unmark) clearTimeout(job.unmark);
  job.unmark = null;
  for (const o of [...characters.values()].filter((x) => x.loaded && x.fractionId === Fraction.ARMY && isConnected(x.player))) o.player.triggerEvent('radar_unmark', MARK_BASE + job.seq);
}

function pingArmy(job: Job, craft: Craft, pos: Vec3): void {
  const label = craft.kind === 'sea' ? 'Radar: unbekanntes Boot' : 'Radar: unbekanntes Luftfahrzeug';
  const json = JSON.stringify([MARK_BASE + job.seq, craft.vehicleId, label, Math.round(pos.x), Math.round(pos.y), Math.round(pos.z), craft.type]);
  for (const o of armyOnDuty()) o.player.triggerEvent('radar_mark', json);
  if (job.unmark) clearTimeout(job.unmark);
  job.unmark = setTimeout(() => {
    job.unmark = null;
    unmarkArmy(job);
  }, S.pingVisible.get() * 1000);
}

/** Startbedingungen; liefert den Grund oder null */
export function smuggleBlocker(c: Character, route: SmuggleRoute | undefined, now = Date.now()): string | null {
  if (c.fractionId !== 0 && c.fractionId < 10) return 'Als Mitglied einer Staats- oder Dienstfraktion schmuggelst du nicht.';
  if (c.dead || c.cuffed || c.policeCuffed || c.aduty) return 'Das geht gerade nicht.';
  if (jobs.has(c.characterId)) return 'Du hast schon eine Lieferung.';
  if (!route) return 'Hier gibt es keine Ware. Mit /schmuggel siehst du den nächsten Startpunkt.';
  if (!usable(route)) return 'Diese Route ist gerade geschlossen.';
  const own = (playerCd.get(c.characterId) ?? 0) - now;
  if (own > 0) return `Du kannst erst in ${minutesText(own)} wieder schmuggeln.`;
  if (c.fractionId > 0) {
    const frac = (fractionCd.get(c.fractionId) ?? 0) - now;
    if (frac > 0) return `Deine Fraktion hatte gerade erst eine Lieferung. Nächste in ${minutesText(frac)}.`;
  }
  if (jobs.size >= S.maxActive.get()) return 'Gerade sind schon genug Lieferungen unterwegs. Versuch es später.';
  if (onlineOnDuty(Fraction.ARMY) < minArmy()) return 'Ohne Army im Dienst lohnt sich das Risiko nicht – später wieder.';
  if (STATE_FRACTIONS.reduce((s, f) => s + onlineOnDuty(f), 0) < minState()) return 'Es sind zu wenige Beamte im Dienst – später wieder.';
  if (!itemDef(SMUGGLE_CRATE_ITEM)) return 'Ware gerade nicht verfügbar.';
  if (!c.inv.canAddItem(SMUGGLE_CRATE_ITEM, 1)) return 'Du hast keinen Platz für die Kiste.';
  return null;
}

export const routeAt = (c: Character): SmuggleRoute | undefined =>
  c.player.dimension === 0 ? smuggleRoutes().find((r) => c.player.distanceTo(r.start) <= (r.kind === 'sea' ? S.startRadiusSea.get() : S.startRadius.get())) : undefined;

export function startSmuggle(c: Character, now = Date.now()): { ok: boolean; text: string } {
  const route = routeAt(c);
  const blocked = smuggleBlocker(c, route, now);
  if (blocked || !route || !usable(route)) return { ok: false, text: blocked ?? 'Hier gibt es keine Ware.' };
  // Gesamtprüfung 13.12.2026: Kisten ohne eigenen Auftrag (weitergegeben) verfallen wie beim Einloggen – sonst zählte die
  // fremde Kiste als zweite und der neue Auftrag scheiterte sofort
  removeAllCrates(c);
  if (!c.inv.addItemSelfSelect(SMUGGLE_CRATE_ITEM, 1)) return { ok: false, text: 'Du hast keinen Platz für die Kiste.' };
  const pos = c.player.position;
  const initialDist = dist2(pos, route.drop);
  const job: Job = {
    seq: ++seq,
    c,
    route,
    startedAt: now,
    expiresAt: now + timeLimit(),
    last: pos,
    lastAt: now,
    lastDim: c.player.dimension,
    initialDist,
    best: initialDist,
    craftDist: 0,
    lastPing: -Infinity,
    zone: null,
    unmark: null,
    warned: false,
  };
  jobs.set(c.characterId, job);
  playerCd.set(c.characterId, now + playerCooldown());
  if (c.fractionId > 0) fractionCd.set(c.fractionId, now + fractionCooldown());
  c.player.triggerEvent('player_setwaypoint', route.drop.x, route.drop.y);
  logSmuggle(job, 'started', 0, false);
  log.info(`Schmuggel: Charakter ${c.characterId} startet Route ${route.id} (${route.name})`);
  return {
    ok: true,
    text: `Du hast eine Schmuggelkiste – behalte sie bei dir (Tasche/Rucksack). Bring sie mit einem ${kindText(route.kind)} zum Ziel „${route.name}“ (Wegpunkt gesetzt) – ${minutesText(timeLimit())} Zeit. Vorsicht vor dem Army-Radar${route.kind === 'air' ? ', flieg tief' : ''}.`,
  };
}

/** Gesamtprüfung 13.12.2026: `invalid` = unplausible Bewegung (Teleport-Verdacht), `foreign` = fremde/zweite Kiste */
export type EndReason = 'delivered' | 'dead' | 'left' | 'timeout' | 'lost' | 'cancelled' | 'invalid' | 'foreign';
const END_TEXT: Record<Exclude<EndReason, 'delivered' | 'left'>, string> = {
  dead: 'Die Schmuggelkiste ist verloren – die Lieferung ist gescheitert.',
  timeout: 'Zu spät – der Abnehmer ist weg, die Kiste verschwindet.',
  lost: 'Die Schmuggelkiste ist weg – die Lieferung ist gescheitert.',
  cancelled: 'Du hast die Lieferung abgebrochen, die Kiste ist weg.',
  invalid: 'Lieferung ungültig – unplausible Bewegung erkannt. Die Kiste ist weg.',
  foreign: 'Du hast eine fremde Schmuggelkiste dabei – der Abnehmer lässt die Lieferung platzen. Die Kisten sind weg.',
};
/** Ergebnis im Schmuggel-Protokoll (log_smuggling.result; „invalid“ seit V079, fremde Kiste zählt als „lost“) */
const LOG_RESULT: Record<Exclude<EndReason, 'delivered'>, string> = {
  dead: 'dead',
  left: 'left',
  timeout: 'timeout',
  lost: 'lost',
  cancelled: 'cancelled',
  invalid: 'invalid',
  foreign: 'lost',
};

/** Auftrag beenden (ohne Belohnung); Kisten verschwinden bei Tod, Verlassen, Zeitlimit, Abbruch und Ungültigkeit */
export function endSmuggle(c: Character, reason: Exclude<EndReason, 'delivered'>): boolean {
  const job = jobs.get(c.characterId);
  if (!job) return false;
  jobs.delete(c.characterId);
  unmarkArmy(job);
  // Gesamtprüfung 13.12.2026: alle Kisten (eine zweite, weitergegebene darf nicht übrig bleiben)
  if (reason !== 'lost') removeAllCrates(c);
  logSmuggle(job, LOG_RESULT[reason], 0, false);
  if (reason !== 'left' && isConnected(c.player)) notify(c.player, 'red', 'Schmuggel', END_TEXT[reason], 12);
  return true;
}

/** Gesamtprüfung 13.12.2026: unplausible Bewegung → Lieferung ungültig, Anti-Cheat-Log (kein Strike/Bann, wie races.ts) */
function invalidSmuggle(job: Job, detail: string): void {
  log.warn(`Schmuggel Route ${job.route.id} ungültig für ${rpLabel(job.c)}: ${detail}`);
  anticheatLog(job.c, `Schmuggel Route ${job.route.id} („${job.route.name}“) ungültig: ${detail}`);
  endSmuggle(job.c, 'invalid');
}

function deliver(job: Job): void {
  const c = job.c;
  jobs.delete(c.characterId);
  unmarkArmy(job);
  removeAllCrates(c); // Gesamtprüfung 13.12.2026: alle Kisten (vorher nur eine)
  const reward = roundMoney(job.route.kind === 'sea' ? S.rewardSea.get() : S.rewardAir.get());
  const title = `Schmuggel Route ${job.route.id}`;
  // Gesamtprüfung 13.12.2026: betragsgenau – volle 100-$-Bündel als Schwarzgeld, Rest bar (vorher kaufmännisch auf 100 $
  // gerundet: 10.050 $ → 10.100 $ Schwarzgeld). Ohne Schwarzgeld-Einstellung oder bei Fehlschlag alles bar.
  let paid = { dirty: 0, cash: 0 };
  if (S.rewardDirty.get()) paid = payDirtyExact(c, reward, title);
  else if (reward > 0) {
    c.handTransaction(title, reward);
    paid = { dirty: 0, cash: reward };
  }
  logSmuggle(job, 'delivered', paid.dirty + paid.cash, paid.dirty > 0);
  // CRIMEX 13.12.2026: Erfolg „Schmuggel“ – nur echte Ablieferung (ungültige/abgebrochene Fahrten enden über endSmuggle)
  trackAchievement(c, 'smuggleDeliveries');
  // HEAT2 (14.12.2026): Spur je erfolgreicher Lieferung, Ort = Abgabepunkt (zusätzlich zum Army-Radar)
  addHeatFor(c, HEAT.smugglingDelivery, job.route.drop, 'smuggling');
  const parts = [paid.dirty > 0 ? `${paid.dirty.toLocaleString('de-DE')} $ Schwarzgeld` : '', paid.cash > 0 ? `${paid.cash.toLocaleString('de-DE')} $${paid.dirty > 0 ? ' bar' : ''}` : ''].filter((x) => x !== '');
  log.info(`Schmuggel: Charakter ${c.characterId} liefert Route ${job.route.id} ab (${parts.join(' + ') || '0 $'})`);
  notify(c.player, 'green', 'Schmuggel', `Ware abgeliefert! Du bekommst ${parts.join(' und ') || '0 $'}.`, 12);
}

/** Servertakt (alle 2 s): Zeitlimit, Kiste, Strecke, Radar, Abgabe */
export function tickSmuggling(now = Date.now()): void {
  for (const job of [...jobs.values()]) {
    const c = job.c;
    if (!c.loaded || !isConnected(c.player)) {
      endSmuggle(c, 'left');
      continue;
    }
    if (now >= job.expiresAt) {
      endSmuggle(c, 'timeout');
      continue;
    }
    const held = crates(c);
    if (held <= 0) {
      endSmuggle(c, 'lost');
      continue;
    }
    // Gesamtprüfung 13.12.2026: mehr als eine Kiste = fremde Kiste (weitergegeben oder aus einem anderen Auftrag) → gescheitert.
    // Vorher blieb der Auftrag mit zwei Kisten nach Beschlagnahme einer Kiste aktiv.
    if (held > 1) {
      endSmuggle(c, 'foreign');
      continue;
    }
    const pos = c.player.position;
    const dim = c.player.dimension;
    const step = dist2(pos, job.last);
    const dt = now - job.lastAt;
    // Ortswechsel durch den Server (Teleport, Dimensionswechsel, Einsetzen ins Fahrzeug) seit der letzten Probe oder kurz
    // davor (das Setzen kommt verzögert an, Schonfrist wie das Bewegungs-Anti-Cheat): kein Cheat, aber auch keine Anrechnung
    const serverMoved = c.player.lastServerMove >= job.lastAt || now - c.player.lastServerMove < MOVE_RULES.graceMs;
    const sameWorld = dim === 0 && job.lastDim === 0;
    if (!serverMoved && sameWorld && !c.aduty && step > jumpAllowed(dt)) {
      invalidSmuggle(job, `${Math.round(step)} m in ${dt} ms (erlaubt ${Math.round(jumpAllowed(dt))} m)`);
      continue;
    }
    job.last = pos;
    job.lastAt = now;
    job.lastDim = dim;
    if (dim !== 0) continue;
    const remaining = dist2(pos, job.route.drop);
    const craft = craftOf(c);
    const fits = !!craft && craft.kind === job.route.kind;
    // Gesamtprüfung 13.12.2026: Fortschritt = neue Bestnähe zum Ziel im passenden Fahrzeug (Luftlinie-Reduktion)
    if (fits && !serverMoved && sameWorld) job.craftDist += Math.max(0, job.best - remaining);
    job.best = Math.min(job.best, remaining);
    if (!craft || !fits) {
      job.zone = null;
      continue;
    }
    const zone = detectingZone(craft, pos);
    if (zone) {
      if (job.zone !== zone.id) {
        for (const o of armyOnDuty()) notify(o.player, 'yellow', 'Army-Radar', `Kontakt in „${zone.name}“: ${craft.kind === 'sea' ? 'unbekanntes Boot' : 'unbekanntes Luftfahrzeug'}.`, 8);
      }
      if (now - job.lastPing >= S.pingEvery.get() * 1000) {
        job.lastPing = now;
        pingArmy(job, craft, pos);
      }
    }
    job.zone = zone?.id ?? null;
    const radius = job.route.kind === 'sea' ? S.radiusSea.get() : S.radiusAir.get();
    if (remaining > radius) continue;
    // Gesamtprüfung 13.12.2026: Mindestanteil bezogen auf die tatsächlich zurückzulegende Annäherung (Luftlinie beim Start
    // bis zum Abgaberadius) – so ist auch 100 % erreichbar; vorher Luftlinie Start → Ziel gegen jede gefahrene Strecke.
    const needed = (Math.max(0, job.initialDist - radius) * S.craftShare.get()) / 100;
    if (job.craftDist + 1e-6 < needed) {
      if (!job.warned) notify(c.player, 'red', 'Schmuggel', `Der Abnehmer will die Ware per ${kindText(job.route.kind)} – du warst zu wenig damit unterwegs.`, 8);
      job.warned = true;
      continue;
    }
    deliver(job);
  }
}

/** Status für /schmuggel */
export function smuggleStatus(c: Character, now = Date.now()): string {
  const job = jobs.get(c.characterId);
  if (job) {
    const d = Math.round(dist2(c.player.position, job.route.drop));
    return `Lieferung „${job.route.name}“ per ${kindText(job.route.kind)}: noch ${d} m bis zum Ziel, ${minutesText(job.expiresAt - now)} Zeit.`;
  }
  const open = smuggleRoutes().filter(usable);
  if (open.length === 0) return 'Gerade gibt es keine Schmuggelrouten.';
  const pos = c.player.position;
  const nearest = open.reduce((a, b) => (dist2(pos, a.start) <= dist2(pos, b.start) ? a : b));
  c.player.triggerEvent('player_setwaypoint', nearest.start.x, nearest.start.y);
  return `Nächster Startpunkt: „${nearest.name}“ (${nearest.kind === 'sea' ? 'See' : 'Luft'}, Wegpunkt gesetzt). Dort /schmuggel start. Routen: ${open.map((r) => r.name).join(' · ')}`;
}

/**
 * Kisten ohne Auftrag (Neustart, Verbindungsabbruch, weitergegebene Kiste) verfallen beim Einloggen.
 * Gesamtprüfung 13.12.2026: Ein noch eingetragener Auftrag desselben Charakters aus der vorherigen Sitzung (schnelles
 * Neu-Einloggen bzw. Charakterwechsel vor dem nächsten Takt) zählte bisher als „läuft“ – das Aufräumen wurde übersprungen,
 * der Takt beendete danach nur den alten Auftrag und die Kiste blieb im neu geladenen Inventar. Jetzt wird der alte
 * Auftrag als „left“ beendet und die Kisten verfallen.
 */
export function cleanupSmuggleOnLogin(c: Character): void {
  const job = jobs.get(c.characterId);
  if (job && job.c === c) return;
  if (job) endSmuggle(job.c, 'left');
  removeAllCrates(c);
}

/* ---------- Admin ---------- */

const KIND_ARG: Record<string, SmuggleKind> = { see: 'sea', sea: 'sea', luft: 'air', air: 'air' };
const ZONE_ARG: Record<string, ZoneKind> = { ...KIND_ARG, beide: 'both', both: 'both' };

export function registerSmuggling(): void {
  every('smugglingTick', TICK_MS, () => {
    if (jobs.size > 0) tickSmuggling();
  });
  hooks.characterDied.add('smuggling', (p) => {
    const c = characterOf(p);
    if (c) endSmuggle(c, 'dead');
  });
  hooks.playerLeaving.add('smuggling', (p) => {
    const c = characterOf(p);
    if (c) endSmuggle(c, 'left');
  });
  hooks.characterLoaded.add('smuggling', (p) => {
    const c = characterOf(p);
    if (c) cleanupSmuggleOnLogin(c);
  });

  command('/schmuggel', ({ p, c, check }) => {
    const action = check[1] ?? '';
    if (action === 'start') {
      const r = startSmuggle(c);
      return notify(p, r.ok ? 'green' : 'red', 'Schmuggel', r.text, 15);
    }
    if (action === 'abbrechen') {
      if (!endSmuggle(c, 'cancelled')) notify(p, 'red', 'Schmuggel', 'Du hast keine Lieferung.');
      return;
    }
    notify(p, 'white', 'Schmuggel', smuggleStatus(c), 20);
  });

  // /schmuggeladmin route add <see|luft> <Name> | route ziel <ID> | route an|aus <ID> | route list
  //                 zone add <Radius> <see|luft|beide> <Name> | zone remove <ID> | zone list
  // SETTOOLS 15.12.2026: /schmuggeladmin in /settings → Schmuggel
  defineSettingTool({
    key: 'smuggling.routes',
    category: CAT,
    label: 'Schmuggelrouten',
    hint: 'Neue Route: Start = deine Position. Ziel danach in der Zeile „Ziel hier setzen“ am Abgabepunkt.',
    actions: () => [
      {
        id: 'add',
        label: 'Route an meiner Position anlegen',
        command: '/schmuggeladmin route add {kind} {name}',
        fields: [
          { name: 'kind', label: 'Art', type: 'choice', choices: [['see', 'See'], ['luft', 'Luft']] },
          { name: 'name', label: 'Name', type: 'text' },
        ],
      },
    ],
    rows: () =>
      smuggleRoutes().map((r) => ({
        label: `${r.id}: ${r.name} (${r.kind === 'sea' ? 'See' : 'Luft'}${r.drop ? '' : ', ohne Ziel'}${r.enabled ? '' : ', geschlossen'})`,
        actions: [
          { id: `ziel:${r.id}`, label: 'Ziel hier setzen', command: `/schmuggeladmin route ziel ${r.id}`, confirm: `Ziel von „${r.name}“ an deine Position setzen?` },
          r.enabled
            ? { id: `aus:${r.id}`, label: 'Schließen', command: `/schmuggeladmin route aus ${r.id}` }
            : { id: `an:${r.id}`, label: 'Öffnen', command: `/schmuggeladmin route an ${r.id}` },
          { id: `remove:${r.id}`, label: 'Löschen', command: `/schmuggeladmin route remove ${r.id}`, confirm: `Route „${r.name}“ löschen?`, danger: true },
        ],
      })),
  });
  defineSettingTool({
    key: 'smuggling.zones',
    category: CAT,
    label: 'Army-Radarzonen',
    hint: 'Mittelpunkt = deine Position.',
    actions: () => [
      {
        id: 'add',
        label: 'Zone an meiner Position anlegen',
        command: '/schmuggeladmin zone add {radius} {kind} {name}',
        fields: [
          { name: 'radius', label: 'Radius (m)', type: 'int', min: 50, max: 10_000 },
          { name: 'kind', label: 'Art', type: 'choice', choices: [['see', 'See'], ['luft', 'Luft'], ['beide', 'Beide']] },
          { name: 'name', label: 'Name', type: 'text' },
        ],
      },
    ],
    rows: () =>
      radarZones().map((z) => ({
        label: `${z.id}: ${z.name} (${z.kind === 'sea' ? 'See' : z.kind === 'air' ? 'Luft' : 'beide'}, ${z.radius} m)`,
        actions: [{ id: `remove:${z.id}`, label: 'Löschen', command: `/schmuggeladmin zone remove ${z.id}`, confirm: `Radarzone „${z.name}“ löschen?`, danger: true }],
      })),
  });

  command('/schmuggeladmin', async ({ p, c, check, words }) => {
    if (!can(p, R.manage)) return;
    const say = (ok: boolean, t: string) => notify(p, ok ? 'green' : 'red', 'Schmuggel', t, 15);
    const [, area = '', action = ''] = check;
    const pos = p.position;
    try {
      if (area === 'route' && action === 'list') {
        const list = smuggleRoutes();
        return say(true, list.length ? list.map((r) => `${r.id}: ${r.name} (${r.kind === 'sea' ? 'See' : 'Luft'}${r.drop ? '' : ', ohne Ziel'}${r.enabled ? '' : ', aus'})`).join(' · ') : 'Keine Routen.');
      }
      if (area === 'route' && action === 'add') {
        const kind = KIND_ARG[check[3] ?? ''];
        const name = joinFrom(words, 4).replace(/[<>]/g, '').trim().slice(0, 48);
        if (!kind || !name || p.dimension !== 0) return say(false, '/schmuggeladmin route add <see|luft> <Name> (Start = dein Standort, Dimension 0)');
        const r = await db().execute('INSERT INTO `smuggle_route` (`name`, `kind`, `start_x`, `start_y`, `start_z`, `enabled`, `created_by`) VALUES (?, ?, ?, ?, ?, 1, ?)', [name, kind, pos.x, pos.y, pos.z, c.characterId]);
        const id = Number(r.insertId);
        routes.set(id, { id, name, kind, start: pos, drop: null, enabled: true });
        logAdmin(p, 'Schmuggel', `${rpLabel(c)} hat Schmuggelroute ${id} „${name}“ angelegt`);
        return say(true, `Route ${id} angelegt. Ziel setzen: /schmuggeladmin route ziel ${id} am Abgabepunkt.`);
      }
      if (area === 'route' && (action === 'ziel' || action === 'an' || action === 'aus' || action === 'remove')) {
        const id = tryInt(check[3]);
        const route = id === null ? undefined : routes.get(id);
        if (!route) return say(false, `/schmuggeladmin route ${action} <ID> (siehe list)`);
        if (action === 'ziel') {
          if (p.dimension !== 0) return say(false, 'Nur in Dimension 0.');
          await db().execute('UPDATE `smuggle_route` SET `drop_x` = ?, `drop_y` = ?, `drop_z` = ? WHERE `id` = ?', [pos.x, pos.y, pos.z, route.id]);
          route.drop = pos;
        } else if (action === 'remove') {
          await db().execute('DELETE FROM `smuggle_route` WHERE `id` = ?', [route.id]);
          routes.delete(route.id);
        } else {
          route.enabled = action === 'an';
          await db().execute('UPDATE `smuggle_route` SET `enabled` = ? WHERE `id` = ?', [route.enabled ? 1 : 0, route.id]);
        }
        logAdmin(p, 'Schmuggel', `${rpLabel(c)}: Schmuggelroute ${route.id} „${route.name}“ – ${action}`);
        return say(true, `Route ${route.id}: ${action === 'ziel' ? 'Ziel gesetzt' : action === 'remove' ? 'gelöscht' : action === 'an' ? 'geöffnet' : 'geschlossen'}.`);
      }
      if (area === 'zone' && action === 'list') {
        const list = radarZones();
        return say(true, list.length ? list.map((z) => `${z.id}: ${z.name} (${z.kind}, ${z.radius} m)`).join(' · ') : 'Keine Radarzonen.');
      }
      if (area === 'zone' && action === 'add') {
        const radius = tryInt(check[3]);
        const kind = ZONE_ARG[check[4] ?? ''];
        const name = joinFrom(words, 5).replace(/[<>]/g, '').trim().slice(0, 48);
        if (radius === null || radius < 50 || radius > 10_000 || !kind || !name) return say(false, '/schmuggeladmin zone add <Radius 50–10000 m> <see|luft|beide> <Name>');
        const r = await db().execute('INSERT INTO `smuggle_radar_zone` (`name`, `x`, `y`, `radius`, `kind`, `created_by`) VALUES (?, ?, ?, ?, ?, ?)', [name, pos.x, pos.y, radius, kind, c.characterId]);
        const id = Number(r.insertId);
        zones.set(id, { id, name, x: pos.x, y: pos.y, radius, kind });
        logAdmin(p, 'Schmuggel', `${rpLabel(c)} hat Radarzone ${id} „${name}“ (${radius} m, ${kind}) gesetzt`);
        return say(true, `Radarzone ${id} gesetzt.`);
      }
      if (area === 'zone' && action === 'remove') {
        const id = tryInt(check[3]);
        if (id === null || !zones.has(id)) return say(false, '/schmuggeladmin zone remove <ID>');
        await db().execute('DELETE FROM `smuggle_radar_zone` WHERE `id` = ?', [id]);
        zones.delete(id);
        logAdmin(p, 'Schmuggel', `${rpLabel(c)} hat Radarzone ${id} entfernt`);
        return say(true, `Radarzone ${id} entfernt.`);
      }
      say(false, '/schmuggeladmin route add|ziel|an|aus|remove|list · zone add|remove|list');
    } catch (e) {
      log.error('/schmuggeladmin', e);
      say(false, 'Speichern fehlgeschlagen.');
    }
  });
}

/** Für Tests */
export function resetSmuggling(): void {
  for (const j of jobs.values()) if (j.unmark) clearTimeout(j.unmark);
  jobs.clear();
  playerCd.clear();
  fractionCd.clear();
  routes.clear();
  zones.clear();
}
/** Für Tests */
export function setSmuggleData(r: SmuggleRoute[], z: RadarZone[]): void {
  routes.clear();
  zones.clear();
  for (const x of r) routes.set(x.id, x);
  for (const x of z) zones.set(x.id, x);
}
