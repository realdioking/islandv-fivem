import { characterOf, characters, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { command, joinFrom, tryInt } from '../chat/registry';
import { logAdmin } from '../admin/log';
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
import { itemDef } from '../inventory/catalog';
import { vehicleByEntity } from '../vehicles/vehicle';
import { Fraction, STATE_FRACTIONS } from '../../shared/fractions';
import { roundMoney } from '../../shared/math';
import { giveDirtyMoney } from './laundering';

/**
 * CRIME2 (13.12.2026, Betreiberwunsch) – Schmuggel über See und Luft gegen das Army-Radar. Spezifikation
 * docs/specs/CRIME2-schmuggel-geldwaesche.md.
 *
 * Am Startpunkt einer Route (/schmuggel start) gibt es eine Schmuggelkiste (Item 711); sie muss mit einem Boot (Route „sea“)
 * bzw. Heli/Flugzeug (Route „air“) zum Abgabepunkt. Ein Servertakt alle 2 s liest die Spielerposition: Fahrzeugtyp
 * (Fahrzeugregister, sonst GetVehicleType), zurückgelegte Strecke im passenden Fahrzeug, Radarzonen (Ortung der Army im
 * Dienst über das vorhandene Client-Event radar_mark), Abgabe im Radius. Fehlschläge sind fair: Kiste weg, keine Strafe
 * außer der Abklingzeit. Abfangen = Durchsuchen/Beschlagnahmen der Kiste über das normale Inventar.
 */
const log = createLogger('smuggling');

export const SMUGGLE_CRATE_ITEM = 711;
export const TICK_MS = 2000;
/** größter angerechneter Weg je Takt (Teleport/Lag zählt nicht) */
const MAX_STEP_M = 400;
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
  radiusSea: int('smuggling.deliveryRadiusSea', 'Abgabe Boot: Radius (m)', 30, 5, 500),
  radiusAir: int('smuggling.deliveryRadiusAir', 'Abgabe Luftfahrzeug: Radius (m)', 60, 5, 500),
  craftShare: int('smuggling.minCraftSharePercent', 'Mindestanteil der Strecke im passenden Fahrzeug (%)', 50, 0, 100, 'Luftlinie Start → Ziel'),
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
  c.player.dimension === 0 ? smuggleRoutes().find((r) => c.player.distanceTo(r.start) <= S.startRadius.get()) : undefined;

export function startSmuggle(c: Character, now = Date.now()): { ok: boolean; text: string } {
  const route = routeAt(c);
  const blocked = smuggleBlocker(c, route, now);
  if (blocked || !route || !usable(route)) return { ok: false, text: blocked ?? 'Hier gibt es keine Ware.' };
  if (!c.inv.addItemSelfSelect(SMUGGLE_CRATE_ITEM, 1)) return { ok: false, text: 'Du hast keinen Platz für die Kiste.' };
  const job: Job = { seq: ++seq, c, route, startedAt: now, expiresAt: now + timeLimit(), last: c.player.position, craftDist: 0, lastPing: -Infinity, zone: null, unmark: null, warned: false };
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

export type EndReason = 'delivered' | 'dead' | 'left' | 'timeout' | 'lost' | 'cancelled';
const END_TEXT: Record<Exclude<EndReason, 'delivered' | 'left'>, string> = {
  dead: 'Die Schmuggelkiste ist verloren – die Lieferung ist gescheitert.',
  timeout: 'Zu spät – der Abnehmer ist weg, die Kiste verschwindet.',
  lost: 'Die Schmuggelkiste ist weg – die Lieferung ist gescheitert.',
  cancelled: 'Du hast die Lieferung abgebrochen, die Kiste ist weg.',
};

/** Auftrag beenden (ohne Belohnung); Kiste verschwindet bei Tod, Verlassen, Zeitlimit und Abbruch */
export function endSmuggle(c: Character, reason: Exclude<EndReason, 'delivered'>): boolean {
  const job = jobs.get(c.characterId);
  if (!job) return false;
  jobs.delete(c.characterId);
  unmarkArmy(job);
  if (reason !== 'lost' && crates(c) > 0) c.inv.takeFromAnyInventory(SMUGGLE_CRATE_ITEM, 1);
  logSmuggle(job, reason, 0, false);
  if (reason !== 'left' && isConnected(c.player)) notify(c.player, 'red', 'Schmuggel', END_TEXT[reason], 12);
  return true;
}

function deliver(job: Job): void {
  const c = job.c;
  jobs.delete(c.characterId);
  unmarkArmy(job);
  c.inv.takeFromAnyInventory(SMUGGLE_CRATE_ITEM, 1);
  const reward = roundMoney(job.route.kind === 'sea' ? S.rewardSea.get() : S.rewardAir.get());
  let dirty = 0;
  if (S.rewardDirty.get()) dirty = giveDirtyMoney(c, reward, `Schmuggel Route ${job.route.id}`);
  if (dirty === 0 && reward > 0) c.handTransaction(`Schmuggel Route ${job.route.id}`, reward);
  logSmuggle(job, 'delivered', dirty || reward, dirty > 0);
  log.info(`Schmuggel: Charakter ${c.characterId} liefert Route ${job.route.id} ab (${dirty || reward} $${dirty ? ' Schwarzgeld' : ''})`);
  notify(c.player, 'green', 'Schmuggel', `Ware abgeliefert! Du bekommst ${(dirty || reward).toLocaleString('de-DE')} $${dirty ? ' Schwarzgeld' : ''}.`, 12);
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
    if (crates(c) <= 0) {
      endSmuggle(c, 'lost');
      continue;
    }
    const pos = c.player.position;
    const step = dist2(pos, job.last);
    job.last = pos;
    if (c.player.dimension !== 0) continue;
    const craft = craftOf(c);
    if (!craft || craft.kind !== job.route.kind) {
      job.zone = null;
      continue;
    }
    if (step <= MAX_STEP_M) job.craftDist += step;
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
    if (dist2(pos, job.route.drop) > radius) continue;
    const needed = (dist2(job.route.start, job.route.drop) * S.craftShare.get()) / 100;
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
  // Kisten ohne Auftrag (Neustart, Verbindungsabbruch) verfallen beim Einloggen
  hooks.characterLoaded.add('smuggling', (p) => {
    const c = characterOf(p);
    if (!c || jobs.has(c.characterId)) return;
    const main = c.inv.getItemAmount(SMUGGLE_CRATE_ITEM);
    const back = c.inv.getBackpackItemAmount(SMUGGLE_CRATE_ITEM);
    if (main > 0) c.inv.removeItem(SMUGGLE_CRATE_ITEM);
    if (back > 0) c.inv.removeBackpackItem(SMUGGLE_CRATE_ITEM);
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
