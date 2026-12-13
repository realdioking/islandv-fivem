import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { trackAchievement } from '../character/achievements';
import { command } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, players, type IvPlayer } from '../core/player';
import { every } from '../core/timers';
import { interceptDeath, resurrect } from '../death/index';
import { onPressE } from '../keypress/press-e';
import { WEAPON_NAMES, weaponHash } from '../weapons/hashes';
import { allowTemporaryWeapon } from '../weapons/index';

/**
 * EVT-01 Paintball – Lobby-System (Spezifikation docs/specs/EVT-01-paintball.md). Quellen:
 * RemoteEvent/Paintball/PaintballLobbyEvent.cs, Handler/Paintball/*, Load/LoadPaintball.cs, PlayerDeath.HandlePaintballRespawn,
 * ChatEvent /quitarena. Das automatische Altsystem (yesNo_enterPaintball,
 * SaveThreads.checkPaintballLobby) war im Bestand nicht erreichbar und wird nicht übernommen (OPEN-E7).
 *
 * Abweichungen (KNOWN_ISSUES SEC-88/89, BUG-125):
 * - P-01: Der Ersteller zahlt den Pot wie jeder Beitretende; ausgezahlt wird die tatsächlich eingezahlte Summe.
 * - P-02: Nur die Waffen des Lobby-Menüs; deren Wechsel bannt in der Arena nicht mehr (weapons/index.ts, anticheat).
 * - P-04/P-06: Erstellen/Beitreten nur am Eingang (4 m), nicht tot/gefesselt/in Haft/im Fahrzeug/Fraktionskampf;
 *   Passwort-Beitritt prüft Platz und Zustand erneut.
 * - P-07: Gesundheit/Weste von vor dem Eintritt werden beim Verlassen wiederhergestellt.
 * - P-08/P-10/P-11/P-12: Verbindungsende verlässt die Lobby, ein einziger Takt, Kill nur innerhalb derselben Lobby.
 */
const log = createLogger('paintball');

export const ENTRANCE = { x: 1197.0332, y: -3253.6548, z: 7.095191 };
const FALLBACK = { x: -2090.25, y: -1016.39746, z: 8.971186 };
const ENTRY_RANGE = 4;
const AMMO = 9000;
const RESPAWN_MS = 6000;
const DIM_BASE = 1000;

/** PaintballLobbyMenu.vue (Primär/Sekundär) → Waffenname im Port */
const PRIMARY = ['Sniperrifle', 'Assaultrifle', 'Gusenberg', 'Minismg', 'Bullpuprifle', 'Advancedrifle', 'Carbinerifle', 'Specialcarbine', 'Combatpdw', 'Pumpshotgun', 'Sawedoffshotgun', 'Assaultshotgun', 'Compactrifle', 'Mg', 'Combatmg'];
const SECONDARY = ['NavyRevolver', 'Pistol', 'Combatpistol', 'Appistol', 'Snspistol', 'Heavypistol', 'Vintagepistol', 'Marksmanpistol', 'Revolver', 'Doubleaction', 'Pericopistol', 'Ceramicpistol'];
const ALIAS: Record<string, string> = { sawedoffshotgun: 'Sawnoffshotgun', pericopistol: 'Gadgetpistol' };
export function weaponOf(name: string, list: string[]): string | undefined {
  if (!list.some((w) => w.toLowerCase() === name.toLowerCase())) return undefined;
  const k = name.toLowerCase();
  return ALIAS[k] ?? WEAPON_NAMES.find((w) => w.toLowerCase() === k);
}

interface Arena { id: number; name: string; spawns: { x: number; y: number; z: number }[] }
export interface Lobby {
  id: number;
  creatorName: string;
  arenaId: number;
  password: string;
  maxPlayers: number;
  primary: string;
  secondary: string;
  pot: number;
  /** tatsächlich eingezahlt */
  paid: number;
  minutes: number;
  running: boolean;
  startedAt: number;
  players: number[];
}
interface Saved { health: number; armor: number }

const arenas = new Map<number, Arena>();
export const lobbies = new Map<number, Lobby>();
let nextLobbyId = 1;
const kills = new Map<number, number>();
const lobbyOf = new Map<number, number>();
const pending = new Map<number, number>();
const saved = new Map<number, Saved>();
const menuOpen = new Set<IvPlayer>();
/** 13.12.2026: in der Arena getötet und noch nicht wiederbelebt (characterId) – leaveLobby belebt sie am Eingang */
const downed = new Set<number>();

export async function loadPaintball(q: Queryable = db()): Promise<void> {
  arenas.clear();
  const spawns = await q.query('SELECT `x`, `y`, `z`, `arenaID` FROM `paintball_respawn`');
  for (const r of await q.query('SELECT `id`, `name` FROM `paintball`')) {
    const id = Number(r.id);
    const name = String(r.name ?? '').replace(/W� ?rfelpark/, 'Würfelpark');
    arenas.set(id, { id, name, spawns: spawns.filter((s) => Number(s.arenaID) === id).map((s) => ({ x: Number(s.x), y: Number(s.y), z: Number(s.z) })) });
  }
  log.info(`${arenas.size} Paintball-Arenen geladen`);
}

const charById = (id: number) => [...characters.values()].find((c) => c.characterId === id);
const remaining = (l: Lobby, now = Date.now()) => l.minutes * 60 - Math.floor((now - l.startedAt) / 1000);

function lobbyData(l: Lobby) {
  return {
    lobbyID: l.id,
    creatorName: l.creatorName,
    arenaName: arenas.get(l.arenaId)?.name ?? 'Unbekannt',
    hasPassword: l.password !== '',
    currentPlayers: l.players.length,
    maxPlayers: l.maxPlayers,
    pot: l.pot,
    isRunning: l.running,
  };
}
const visibleLobbies = () => [...lobbies.values()].filter((l) => !l.running || (l.players.length > 0 && remaining(l) > 0)).map(lobbyData);

function updateLists(): void {
  const json = JSON.stringify(visibleLobbies());
  for (const p of [...menuOpen]) {
    if (!isConnected(p)) menuOpen.delete(p);
    else p.triggerEvent('paintball_lobby_updateList', json);
  }
}

function hudData(l: Lobby, c: Character) {
  return {
    ownKills: kills.get(c.characterId) ?? 0,
    time: Math.max(0, remaining(l)),
    member: l.players.map(charById).filter((x): x is Character => !!x).map((x) => ({ name: `${x.firstname} ${x.lastname}`, kills: kills.get(x.characterId) ?? 0 })),
  };
}
function updateHud(l: Lobby): void {
  for (const id of l.players) {
    const c = charById(id);
    if (c) c.player.triggerEvent('paintball_update', JSON.stringify(hudData(l, c)));
  }
}

function equip(c: Character, l: Lobby): void {
  const p = c.player;
  const arena = arenas.get(l.arenaId);
  const sp = arena && arena.spawns.length ? arena.spawns[Math.floor(Math.random() * arena.spawns.length)]! : FALLBACK;
  p.dimension = DIM_BASE + l.id;
  p.position = sp;
  RemoveAllPedWeapons(p.ped, true);
  GiveWeaponToPed(p.ped, weaponHash(l.primary), AMMO, false, false);
  if (l.secondary !== 'Unarmed') GiveWeaponToPed(p.ped, weaponHash(l.secondary), AMMO, false, false);
  p.setHealth(100);
  p.armor = 100;
}

/** Zustände, in denen kein Eintritt möglich ist (P-04) */
function blocked(p: IvPlayer, c: Character): boolean {
  // Probefahrt sitzt im Fahrzeug – durch die Fahrzeugprüfung abgedeckt
  return c.dead || c.cuffed || c.inPrison || c.adminJail || c.aduty || c.fracFight || GetVehiclePedIsIn(p.ped, false) !== 0;
}
const atEntrance = (p: IvPlayer) => p.distanceTo(ENTRANCE) <= ENTRY_RANGE;

function enter(c: Character, l: Lobby): void {
  const p = c.player;
  saved.set(c.characterId, { health: p.health, armor: p.armor });
  if (!l.players.includes(c.characterId)) l.players.push(c.characterId);
  lobbyOf.set(c.characterId, l.id);
  c.inPaintball = true;
  kills.set(c.characterId, 0);
  c.exitHouseAndJumppoint();
  p.triggerEvent('switch_weapon', true);
  equip(c, l);
}

export function openMenu(p: IvPlayer, c: Character): boolean {
  if (!atEntrance(p)) return false;
  void c;
  p.triggerEvent('window_show', 'PaintballLobbyMenu', JSON.stringify({ lobbies: visibleLobbies(), arenas: [...arenas.values()].map((a) => ({ id: a.id, name: a.name })) }));
  menuOpen.add(p);
  return true;
}

export function createLobby(p: IvPlayer, c: Character, arenaId: number, password: string, maxPlayers: number, primaryStr: string, secondaryStr: string, pot: number, minutes: number): void {
  const err = (t: string) => notify(p, 'red', 'Fehler', t);
  if (c.inPaintball || lobbyOf.has(c.characterId)) return err('Du bist bereits in einer Lobby!');
  if (!atEntrance(p) || blocked(p, c)) return;
  if (!arenas.has(arenaId)) return err('Ungültige Arena!');
  if (maxPlayers < 2 || maxPlayers > 12) return err('Spieleranzahl muss zwischen 2 und 12 liegen!');
  if (minutes < 5 || minutes > 30) return err('Spielzeit muss zwischen 5 und 30 Minuten liegen!');
  pot = Math.max(0, Math.floor(pot));
  if (pot > 0 && (pot < 500 || pot > 10000)) return err('Pot muss zwischen 500$ und 10000$ liegen!');
  const primary = weaponOf(primaryStr, PRIMARY);
  const secondary = weaponOf(secondaryStr, SECONDARY);
  if (!primary || !secondary) return err('Ungültige Waffe!');
  if (pot > 0 && c.moneyHand < pot) return err(`Du hast nicht genug Geld für den Pot! Benötigt: $${pot}`);
  if (pot > 0) c.handTransaction('Paintball Lobby Eintritt', -pot);
  const l: Lobby = { id: nextLobbyId++, creatorName: `${c.firstname} ${c.lastname}`, arenaId, password, maxPlayers, primary, secondary, pot, paid: pot, minutes, running: false, startedAt: 0, players: [] };
  lobbies.set(l.id, l);
  enter(c, l);
  startLobby(l);
  updateLists();
}

function startLobby(l: Lobby): void {
  if (l.running) return;
  l.running = true;
  l.startedAt = Date.now();
  for (const id of l.players) {
    const c = charById(id);
    if (!c) continue;
    equip(c, l);
    kills.set(id, 0);
    c.player.triggerEvent('hud_show', 'Paintball', JSON.stringify(hudData(l, c)));
    notify(c.player, 'green', 'Paintball', 'Das Spiel beginnt!');
  }
}

function joinInternal(p: IvPlayer, c: Character, l: Lobby): void {
  if (l.pot > 0) {
    if (c.moneyHand < l.pot) {
      notify(p, 'red', 'Fehler', `Du hast nicht genug Geld! Benötigt: $${l.pot}`);
      return;
    }
    c.handTransaction('Paintball Lobby Eintritt', -l.pot);
    l.paid += l.pot;
  }
  enter(c, l);
  notify(p, 'green', 'Paintball', 'Du bist der Lobby beigetreten!');
  if (l.running) {
    p.triggerEvent('hud_show', 'Paintball', JSON.stringify(hudData(l, c)));
    updateHud(l);
  }
  for (const id of l.players) {
    const o = charById(id);
    if (o) notify(o.player, 'yellow', 'Paintball', `${c.firstname} ${c.lastname} ist der Lobby beigetreten! (${l.players.length}/${l.maxPlayers})`);
  }
  updateLists();
}

function canJoin(p: IvPlayer, c: Character, l: Lobby | undefined): l is Lobby {
  if (c.inPaintball || lobbyOf.has(c.characterId)) {
    notify(p, 'red', 'Fehler', 'Du bist bereits in einer Lobby!');
    return false;
  }
  if (!atEntrance(p) || blocked(p, c)) return false;
  if (!l) {
    notify(p, 'red', 'Fehler', 'Lobby nicht gefunden!');
    return false;
  }
  if (l.players.length >= l.maxPlayers) {
    notify(p, 'red', 'Fehler', 'Die Lobby ist voll!');
    return false;
  }
  return true;
}

export function joinLobby(p: IvPlayer, c: Character, lobbyId: number): void {
  const l = lobbies.get(lobbyId);
  if (!canJoin(p, c, l)) return;
  if (l.password !== '') {
    pending.set(c.characterId, l.id);
    return;
  }
  joinInternal(p, c, l);
}

export function joinWithPassword(p: IvPlayer, c: Character, password: string): void {
  const id = pending.get(c.characterId) ?? 0;
  if (id === 0) return notify(p, 'red', 'Fehler', 'Keine ausstehende Lobby-Anfrage!');
  pending.delete(c.characterId);
  const l = lobbies.get(id);
  if (!l) return notify(p, 'red', 'Fehler', 'Lobby nicht gefunden!');
  if (l.password !== password) return notify(p, 'red', 'Fehler', 'Falsches Passwort!');
  if (!canJoin(p, c, l)) return;
  joinInternal(p, c, l);
}

/** leaveLobby; teleport = false beim Verbindungsende */
export function leaveLobby(c: Character, notifyPlayer: boolean, teleport = true): void {
  const id = lobbyOf.get(c.characterId);
  if (id === undefined) return;
  const p = c.player;
  const l = lobbies.get(id);
  lobbyOf.delete(c.characterId);
  kills.delete(c.characterId);
  if (l) {
    l.players = l.players.filter((x) => x !== c.characterId);
    if (notifyPlayer) notify(p, 'yellow', 'Paintball', 'Du hast die Arena verlassen!');
    updateHud(l);
    if (l.players.length === 0) lobbies.delete(l.id);
    updateLists();
  }
  c.inPaintball = false;
  const s = saved.get(c.characterId);
  saved.delete(c.characterId);
  const wasDown = downed.delete(c.characterId);
  if (!teleport || !isConnected(p)) {
    // Gesamtprüfung 13.12.2026: Verbindungsende in der Arena – inPaintball ist jetzt false, das Speichern nähme sonst die
    // zuletzt erfasste Arena-Position (lastKnownPosition) und der Spieler stünde beim nächsten Login in Dimension 0 auf
    // den Arena-Koordinaten. Gespeichert wird stattdessen der Eingang (wie beim normalen Verlassen).
    c.lastKnownPosition = { ...ENTRANCE };
    return;
  }
  RemoveAllPedWeapons(p.ped, true);
  c.weapons.giveAll();
  p.triggerEvent('switch_weapon', false);
  c.exitHouseAndJumppoint();
  p.position = ENTRANCE;
  p.dimension = 0;
  p.triggerEvent('hud_close', 'Paintball');
  // 13.12.2026: Tod kurz vor Rundenende/Verlassen – der Respawn-Timer greift nach dem Verlassen nicht mehr,
  // daher hier am Eingang wiederbeleben (wie im Timer) mit vollem Leben; die Weste von vor dem Eintritt bleibt (P-07).
  if (wasDown) {
    resurrect(p, ENTRANCE);
    p.setHealth(100);
    if (s) p.armor = s.armor;
    return;
  }
  if (s) {
    p.setHealth(s.health);
    p.armor = s.armor;
  }
}

export function endLobby(l: Lobby): void {
  let winner: Character | undefined;
  let best = -1;
  for (const id of l.players) {
    const c = charById(id);
    if (!c) continue;
    const k = kills.get(id) ?? 0;
    if (k > best) {
      best = k;
      winner = c;
    }
  }
  if (winner && l.paid > 0) {
    notify(winner.player, 'green', 'Paintball', `Du hast ${l.paid}$ gewonnen!`);
    winner.handTransaction('Paintball Gewonnen', l.paid);
  }
  for (const id of [...l.players]) {
    const c = charById(id);
    if (c) leaveLobby(c, false);
  }
  lobbies.delete(l.id);
  updateLists();
}

/** 1-s-Takt aller Lobbys (startLobbyGame / checkLobbies) */
export function tickPaintball(now = Date.now()): void {
  for (const l of [...lobbies.values()]) {
    l.players = l.players.filter((id) => charById(id));
    if (l.players.length === 0) {
      lobbies.delete(l.id);
      continue;
    }
    if (!l.running) continue;
    if (remaining(l, now) <= 0) endLobby(l);
    else updateHud(l);
  }
}

/** PlayerDeath.HandlePaintballRespawn */
export function paintballDeath(c: Character, killer: Character | undefined): boolean {
  if (!c.inPaintball) return false;
  const id = lobbyOf.get(c.characterId);
  const l = id !== undefined ? lobbies.get(id) : undefined;
  if (killer && killer !== c && killer.inPaintball && lobbyOf.get(killer.characterId) === id && l) {
    kills.set(killer.characterId, (kills.get(killer.characterId) ?? 0) + 1);
    trackAchievement(killer, 'paintballKills'); // Erfolge (13.12.2026)
    killer.player.setHealth(100);
    killer.player.armor = 100;
    killer.player.triggerEvent('player_syncHealth', 100, 100);
    updateHud(l);
  }
  downed.add(c.characterId);
  setTimeout(() => {
    // 13.12.2026: nicht mehr in der Arena → leaveLobby hat bereits am Eingang wiederbelebt, hier nichts doppelt tun
    if (!isConnected(c.player) || !c.inPaintball || !downed.has(c.characterId)) return;
    const lb = lobbies.get(lobbyOf.get(c.characterId) ?? -1);
    if (!lb) {
      leaveLobby(c, false);
      return;
    }
    downed.delete(c.characterId);
    const arena = arenas.get(lb.arenaId);
    resurrect(c.player, arena?.spawns[Math.floor(Math.random() * arena.spawns.length)] ?? FALLBACK);
    equip(c, lb);
  }, RESPAWN_MS);
  return true;
}

/** Erlaubte Waffen des Spielers in der Arena (Waffenwechsel/Anticheat ohne Bann) */
export function paintballWeaponAllowed(c: Character, name: string): boolean {
  const l = lobbies.get(lobbyOf.get(c.characterId) ?? -1);
  return !!l && c.inPaintball && (l.primary === name || l.secondary === name);
}

export function registerPaintball(): void {
  onPressE('paintball', openMenu);
  const withChar = <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => void) => (p: IvPlayer, ...a: A) => {
    const c = characterOf(p);
    if (c) fn(p, c, ...a);
  };
  onClient('paintball_lobby_getMenu', [], withChar((p, c) => void openMenu(p, c)));
  onClient('paintball_lobby_menuClosed', [], (p) => void menuOpen.delete(p));
  onClient(
    'paintball_lobby_create',
    [arg.int(), arg.str(64), arg.int(), arg.str(32), arg.str(32), arg.num(-1e9, 1e9), arg.int()] as const,
    withChar(createLobby),
  );
  onClient('paintball_lobby_join', [arg.int()] as const, withChar(joinLobby));
  onClient('paintball_lobby_joinWithPassword', [arg.str(64)] as const, withChar(joinWithPassword));
  onClient('paintball_lobby_cancelJoin', [arg.optional(arg.any(), null)] as const, withChar((_p, c) => void pending.delete(c.characterId)));

  command('/quitarena', ({ p, c }) => {
    if (c.inPaintball && lobbyOf.has(c.characterId)) leaveLobby(c, true);
    else notify(p, 'red', 'Fehler', 'Du bist in keiner Paintball Arena!');
  });

  // `,`/`.` in der Arena ohne Item: keypress/special.ts
  interceptDeath('paintball', paintballDeath);
  allowTemporaryWeapon(paintballWeaponAllowed);
  hooks.playerLeaving.add('paintball', (p) => {
    menuOpen.delete(p);
    const c = characterOf(p);
    if (!c) return;
    pending.delete(c.characterId);
    leaveLobby(c, false, false);
  });
  every('paintball', 1000, () => tickPaintball());
  void players;
}

/** Für Tests */
export function resetPaintball(): void {
  lobbies.clear();
  lobbyOf.clear();
  kills.clear();
  pending.clear();
  saved.clear();
  menuOpen.clear();
  downed.clear();
  nextLobbyId = 1;
}
export function setArenas(list: Arena[]): void {
  arenas.clear();
  for (const a of list) arenas.set(a.id, a);
}
export const killsOf = (c: Character) => kills.get(c.characterId) ?? 0;
