import { allowExplosions } from '../anticheat/combat';
import { logAdmin } from '../admin/log';
import { characterOf, characters, type Character } from '../character/character';
import { rpLabel, takeTargetOrSelf } from '../character/lookup';
import { applySkin, setPedModel } from '../character/skin';
import { command } from '../chat/registry';
import { loadConfig } from '../core/config';
import { sendWebhook } from '../core/discord';
import { emitAll } from '../core/events';
import { hooks } from '../core/hooks';
import { setAllLights } from '../core/lights';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import { isConnected, type Vec3 } from '../core/player';
import { world } from '../core/world';
import { ZOMBIE_POSITIONS } from '../death/index';
import { radioOff } from '../inventory/item-effects';
import { onPressE } from '../keypress/press-e';
import { endCall } from '../phone/calls';
import { allVehicles } from '../vehicles/vehicle';
import { weaponHash } from '../weapons/hashes';
import { allowTemporaryWeapon } from '../weapons/index';
import { addEventObjectHere } from './event-objects';
import { killedAsZombie, killedZombie, rememberZombie, resetZombieState, ZOMBIE_MODEL, zombieIds, zombieNames } from './zombies';
import { can, defineRights } from '../core/rights';

const R = defineRights('Events', {
  event: { label: '/event – Events/Minigames starten, stoppen, Objekte setzen, Zone/Ort/Ergebnis', minRank: 6, roles: ['eventver'] },
  infect: { label: '/infect – Spieler im Halloween-Event infizieren', minRank: 5, roles: ['eventver'] },
});

/**
 * EVT-02 Halloween/Zombie/Purge (docs/specs/EVT-02-events-training.md §2–§3). Quellen: ChatEvent /event + /infect,
 * SaveThreads.toxicZoneTimer/refreshEventPlayers, PressEEvent (Purge-Waffe), CharacterHandler (Login als Zombie).
 *
 * Abweichungen (KNOWN_ISSUES SEC-90, BUG-126):
 * - E-01: Ein laufendes Event (oder dessen Zeitplan) kann nicht erneut gestartet werden.
 * - E-02: Stop setzt alles zurück: Zeitplan, Zone, Ort, Zombie-Liste, Zähler, Wetter, Purge-Waffen.
 * - E-03: Purge-Waffe einmal pro Charakter und Event, als befristete Waffe (kein sofortiger Entzug).
 * - E-07: Ergebnis-Zähler werden in der Todeslogik erhöht; Webhook aus der Konfiguration (islandv_webhook_events).
 * - E-18: Weste wird nicht negativ.
 * - Giftzone verschont Tote und Admins im Dienst; wer durch das Gift zum Zombie wird, bekommt auch clientseitig
 *   den Zombie-Status (player_setZombie, Sprint) – Bestand setzte nur den Skin.
 */
const HALLOWEEN = 'halloween';
const NOTFALL = 'Notfalldurchsage';
const COLOR = '#773f3f';
const ANNOUNCE_S = 45;
const PURGE_POS: Vec3 = { x: 441.85898, y: -979.5375, z: 30.689583 };
const PURGE_WEAPON = 'Specialcarbine_mk2';
const PURGE_AMMO = 1200;
export const DEFAULT_TOXIC_LOC: Vec3 = { x: 189.26236, y: -943.6417, z: 30.687023 };
const START_ZONE = 6000;
const DEFAULT_MIN_ZONE = 950;
const SHRINK = 11.5;

export const toxic = { actualZone: START_ZONE, minZone: DEFAULT_MIN_ZONE, loc: { ...DEFAULT_TOXIC_LOC } as Vec3 };
const toxicTicks = new Map<number, number>();
const purgeTaken = new Set<number>();
const schedule: ReturnType<typeof setTimeout>[] = [];
let toxicTimer: ReturnType<typeof setInterval> | undefined;
let refreshTimer: ReturnType<typeof setInterval> | undefined;
let weatherBefore: string | undefined;

const online = (): Character[] => [...characters.values()].filter((c) => c.loaded && isConnected(c.player));
const at = (ms: number, fn: () => void) => schedule.push(setTimeout(fn, ms));
const notfall = (text: string) => announceAll(NOTFALL, text, COLOR, ANNOUNCE_S);

export function makeZombie(c: Character, toPosition?: Vec3): void {
  c.isZombie = true;
  rememberZombie(c);
  setPedModel(c.player, ZOMBIE_MODEL);
  c.player.triggerEvent('player_setZombie', true);
  if (toPosition) c.player.position = toPosition;
}

/** 3-min-Punkt: EMP */
function emp(): void {
  world.eventName = HALLOWEEN;
  setAllLights(true);
  for (const v of allVehicles()) v.setEngine(false, false);
  for (const c of online()) {
    c.player.triggerEvent('sound_play', 'piepton', 20, true);
    endCall(c);
    radioOff(c);
  }
  emitAll('player_setEvent', HALLOWEEN);
  // Phase 1b: Explosionen des Events sind erlaubt (Anti-Cheat prüft sonst die Waffe)
  allowExplosions(60_000);
  emitAll('vehicle_explosion');
  startEventTimers();
}

function startEventTimers(): void {
  // refreshEventPlayers: Zombies alle 4 min voll geheilt
  refreshTimer = setInterval(() => {
    for (const c of online()) {
      if (!c.isZombie) continue;
      c.player.setHealth(100);
      c.player.armor = 100;
      c.health = 100;
      c.armor = 100;
    }
  }, 4 * 60 * 1000);
}

export function isHalloweenScheduled(): boolean {
  return schedule.length > 0 || world.eventName === HALLOWEEN;
}

export function startHalloween(): boolean {
  if (isHalloweenScheduled()) return false;
  notfall('Es gibt eine Überspannung des Reaktors! Wir bitten alle Bürger Abstand vom Elektrizitätswerk zu halten!');
  at(60_000, () => notfall('Eine Abschaltung des EMP ist nicht mehr möglich!'));
  at(120_000, () => notfall('Der EMP wird jede Sekunde hochgehen!'));
  at(180_000, () => {
    notfall('Vorsicht! Der EMP wurde ausgelöst!');
    emp();
  });
  at(300_000, () => {
    emitAll('sound_play', 'halloween', 10, false);
    notfall('Durch den EMP wurden die Lüftungen und Sicherheitssystem im Labor beschädigt! Bringt euch in Sicherheit!');
  });
  at(360_000, () => {
    emitAll('sound_stop');
    notfall('Wir bitten alle Bürger sich in der Stadt einzufinden! Aus dem Labor tritt Gift aus!');
    toxicTimer = setInterval(toxicTick, 2000);
  });
  at(420_000, () => {
    weatherBefore = world.weather;
    world.weather = 'HALLOWEEN';
    emitAll('player_weather', 'HALLOWEEN');
    notfall('Zu ihrem Schutz können sie sich im Los Santos in der Innenstadt einfinden!');
  });
  at(480_000, () => notfall('Findet euch bitte in der Nähe des SAPD ein!'));
  at(540_000, () => notfall('Waffen können sie bei den zuständigen Behörden beantragen!'));
  at(600_000, () => emitAll('sound_play', 'halloween_durchsage', 13, false));
  at(647_000, () => emitAll('sound_stop'));
  at(720_000, () => notfall('Vorsicht! Die Giftwolke legt sich um die Stadt!'));
  return true;
}

export function stopHalloween(): void {
  for (const t of schedule) clearTimeout(t);
  schedule.length = 0;
  if (toxicTimer) clearInterval(toxicTimer);
  if (refreshTimer) clearInterval(refreshTimer);
  toxicTimer = refreshTimer = undefined;
  world.eventName = '';
  emitAll('player_setEvent', '');
  emitAll('player_setZombie', false);
  emitAll('sound_stop');
  setAllLights(false);
  announceAll('Ankündigung', 'Das Event ist vorbei!', COLOR, ANNOUNCE_S);
  for (const c of online()) {
    if (purgeTaken.has(c.characterId)) RemoveWeaponFromPed(c.player.ped, weaponHash(PURGE_WEAPON));
    if (c.isZombie) {
      c.isZombie = false;
      applySkin(c.player, c);
    }
  }
  if (weatherBefore !== undefined) {
    world.weather = weatherBefore;
    emitAll('player_weather', weatherBefore);
    weatherBefore = undefined;
  }
  toxic.actualZone = START_ZONE;
  toxic.minZone = DEFAULT_MIN_ZONE;
  toxic.loc = { ...DEFAULT_TOXIC_LOC };
  toxicTicks.clear();
  purgeTaken.clear();
  resetZombieState();
}

/** Staffel nach Verweildauer außerhalb der Endzone (ST:188-197) */
export function toxicDamage(ticks: number): number {
  if (ticks >= 540) return 20;
  if (ticks >= 360) return 10;
  if (ticks >= 300) return 8;
  if (ticks >= 240) return 6;
  if (ticks >= 180) return 4;
  if (ticks >= 120) return 2;
  return 1;
}

/** SaveThreads.toxicZoneTimer – alle 2 s */
export function toxicTick(): void {
  if (world.eventName !== HALLOWEEN) return;
  for (const c of online()) {
    if (c.isZombie || c.dead || c.aduty) continue;
    const p = c.player;
    const pos = p.position;
    const dist = Math.hypot(pos.x - toxic.loc.x, pos.y - toxic.loc.y, pos.z - toxic.loc.z);
    const high = pos.z >= 100;
    if (!(dist > toxic.actualZone || high || GetVehiclePedIsIn(p.ped, false) !== 0)) continue;
    let damage = 1;
    if (toxic.actualZone <= toxic.minZone || high) {
      const t = (toxicTicks.get(c.characterId) ?? 0) + 1;
      toxicTicks.set(c.characterId, t);
      damage = toxicDamage(t);
    }
    const armor = p.armor;
    if (armor > 0) {
      p.armor = Math.max(0, armor - damage);
      c.armor = p.armor;
    } else if (c.health - damage > 0) {
      c.health -= damage;
      p.setHealth(c.health);
    } else {
      c.health = 100;
      p.setHealth(100);
      // Bestand: Next(0, Count-1) ließ den letzten Punkt aus (E-11)
      makeZombie(c, ZOMBIE_POSITIONS[Math.floor(Math.random() * ZOMBIE_POSITIONS.length)]);
    }
  }
  if (toxic.actualZone - SHRINK > toxic.minZone) toxic.actualZone -= SHRINK;
}

function list(entries: string[]): string {
  return entries.join(', ');
}
export function halloweenResults(): { name: string; text: string }[] {
  const chars = online();
  const label = (c: Character) => `${c.firstname} ${c.lastname}`;
  return [
    { name: 'Lebend', text: list(chars.filter((c) => !c.isZombie).map(label)) },
    { name: 'Tod', text: list([...zombieNames.values()]) },
    { name: 'Zombies gekillt', text: list(chars.filter((c) => (killedZombie.get(c.characterId) ?? 0) > 0).map((c) => `${label(c)}: ${killedZombie.get(c.characterId)}`)) },
    { name: 'Spieler gekillt', text: list(chars.filter((c) => (killedAsZombie.get(c.characterId) ?? 0) > 0).map((c) => `${label(c)}: ${killedAsZombie.get(c.characterId)}`)) },
  ];
}

/** Purge-Waffe am LSPD (PE:574-587) */
function pressEPurge(_p: unknown, c: Character): boolean {
  const p = c.player;
  if (world.eventName !== HALLOWEEN || c.isZombie || p.distanceTo(PURGE_POS) > 1.5) return false;
  if (purgeTaken.has(c.characterId)) {
    notify(p, 'red', 'Purge', 'Du hast dir bereits eine Waffe geholt!');
    return true;
  }
  purgeTaken.add(c.characterId);
  GiveWeaponToPed(p.ped, weaponHash(PURGE_WEAPON), PURGE_AMMO, false, false);
  SetPedAmmo(p.ped, weaponHash(PURGE_WEAPON), PURGE_AMMO);
  notify(p, 'red', 'Purge', 'Du hast dir eine Special Carbine zum Schutz geholt!');
  return true;
}

const log = createLogger('halloween');

/**
 * 13.12.2026 – Event-Objekt setzen und erst nach dem INSERT bestätigen. Vorher kam die Erfolgsmeldung sofort und ein
 * DB-Fehler ging als unbehandelte Promise-Ablehnung verloren (Objekt fehlte, Admin glaubte es gesetzt).
 */
async function placeEventObject(c: Character, kind: 'pumpkin' | 'snow', ev: (color: 'yellow' | 'red', text: string) => void, okText: string): Promise<void> {
  try {
    await addEventObjectHere(c, kind);
  } catch (e) {
    log.error(`Event-Objekt (${kind}) nicht gespeichert`, e);
    if (isConnected(c.player)) ev('red', 'Das Objekt konnte nicht gespeichert werden!');
    return;
  }
  if (isConnected(c.player)) ev('yellow', okText);
}

export function registerHalloween(): void {
  command('/event', async ({ p, c, check }) => {
    if (check.length < 3) return;
    if (!can(p, R.event)) return;
    const [, action, name] = check as [string, string, string];
    const ev = (color: 'yellow' | 'red', text: string) => notify(p, color, 'Event', text);
    if (action === 'start') {
      if (name === HALLOWEEN) {
        if (!startHalloween()) return ev('red', 'Das Event läuft bereits!');
        logAdmin(p, 'Event', `${rpLabel(c)} hat das Halloween-Event gestartet!`);
      } else if (name === 'minigame') {
        world.minigame = true;
        ev('yellow', 'Du hast ein Minigame gestartet!');
      }
    } else if (action === 'stop') {
      if (name === HALLOWEEN) {
        stopHalloween();
        logAdmin(p, 'Event', `${rpLabel(c)} hat das Halloween-Event beendet!`);
      } else if (name === 'minigame') {
        world.minigame = false;
        ev('yellow', 'Du hast ein Minigame gestoppt!');
      }
    } else if (action === 'additem') {
      if (name === HALLOWEEN) {
        await placeEventObject(c, 'pumpkin', ev, 'Du hast einen Halloween Kürbis gesetzt!');
      } else if (name === 'xmas') {
        await placeEventObject(c, 'snow', ev, 'Du hast einen Schneehaufen gesetzt!');
      }
    } else if (action === 'location' && name === HALLOWEEN) {
      toxic.loc = p.position;
      ev('yellow', 'Du hast die Location geändert');
    } else if (action === 'zone' && name === HALLOWEEN) {
      const v = Number((check[3] ?? '').replace(',', '.'));
      if (!check[3] || !Number.isFinite(v) || v < 0) return ev('red', 'Bitte gib eine Größe ein!');
      toxic.minZone = v;
      ev('yellow', 'Du hast die Zone geändert');
    } else if (action === 'result' && name === HALLOWEEN) {
      const url = loadConfig().webhooks.events;
      for (const r of halloweenResults()) sendWebhook(url, r.name, { title: 'Halloween', description: r.text, color: '11922714' });
    }
  });

  command('/infect', ({ p, c, check }) => {
    if (!can(p, R.infect)) return;
    if (world.eventName !== HALLOWEEN) return;
    // PLAYERARG 16.12.2026: Vor- und Nachname oder Accountname; weiterhin nur geladene, verbundene Spieler
    const found = takeTargetOrSelf(check, c, 1, 0).target; // SELFTARGET 16.12.2026: ohne Ziel = man selbst
    const t = found && online().includes(found) ? found : undefined;
    if (!t) return;
    makeZombie(t);
    logAdmin(p, 'Event', `${rpLabel(c)} hat ${rpLabel(t)} infiziert!`);
  });

  onPressE('purge', pressEPurge);
  allowTemporaryWeapon((c, name) => name === PURGE_WEAPON && purgeTaken.has(c.characterId) && world.eventName === HALLOWEEN);

  // Login während Halloween: wer schon Zombie war, bleibt es (CharacterHandler, 6000 ms)
  hooks.characterLoaded.add('halloweenZombie', (p) => {
    const c = characterOf(p);
    if (!c || world.eventName !== HALLOWEEN) return;
    p.triggerEvent('player_setEvent', HALLOWEEN);
    if (!zombieIds.has(c.characterId)) return;
    setTimeout(() => {
      if (!isConnected(p) || characterOf(p) !== c || world.eventName !== HALLOWEEN) return;
      makeZombie(c);
    }, 6000);
  });
}

/** Für Tests */
export function resetHalloween(): void {
  for (const t of schedule) clearTimeout(t);
  schedule.length = 0;
  if (toxicTimer) clearInterval(toxicTimer);
  if (refreshTimer) clearInterval(refreshTimer);
  toxicTimer = refreshTimer = undefined;
  world.eventName = '';
  toxic.actualZone = START_ZONE;
  toxic.minZone = DEFAULT_MIN_ZONE;
  toxic.loc = { ...DEFAULT_TOXIC_LOC };
  toxicTicks.clear();
  purgeTaken.clear();
  weatherBefore = undefined;
  resetZombieState();
}
