import { playAnimation } from '../character/animation';
import { trackAchievement } from '../character/achievements';
import { characters, type Character } from '../character/character';
import { trackEntity, untrackEntity } from '../core/entity-registry';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { tunedSetting } from '../core/tuning';
import { addBlip } from '../core/world-entities';
import { itemDef } from '../inventory/catalog';
import { onPressE } from '../keypress/press-e';
import { addHeatFor, HEAT } from '../fraction/heat';
import { addLspdCall } from '../phone/service';
import { weaponHash } from '../weapons/hashes';
import { distance3 } from '../../shared/math';
import { recordHuntKill } from './competitions';
import { ANIMALS, GUT_RANGE, HUNT_STATE_KEY, HUNTING_AREAS, HUNTING_DEALER, HUNTING_WEAPON, type AnimalDef, type HuntingArea } from '../../shared/hunting';

/**
 * Jagd mit Jagdschein (Betreiberauftrag 13.12.2026, Migration V052). Freie Tätigkeit ohne Rathaus-Job.
 *
 * - Jagdschein: characters.hunting, ausgestellt von der DMV (laptop/driving.ts Lizenz 8, Recht dmvHunting), entzieh- und
 *   sperrbar in der Akte (laptop/akte.ts Lizenz 9), sichtbar im Lizenzfenster (interaction/documents.ts).
 * - Jagdgewehr (Musket, Item 377) und Jagdmunition (378) gibt es im Waffenladen nur mit Jagdschein (economy/shop.ts).
 * - Gebiete (shared/hunting.ts HUNTING_AREAS) mit Blip. Tiere (Hirsch, Wildschwein, Kojote) erzeugt der Server – nur,
 *   solange ein Jäger im Gebiet ist (Jagdschein ODER Jagdgewehr dabei, damit Wilderei möglich bleibt), höchstens
 *   `hunting.maxPerArea` je Gebiet und `hunting.maxTotal` insgesamt, ein Tier je Gebiet und Respawn-Takt.
 *   Ohne Jäger im Gebiet (2 min) und nach Ablauf der Lebensdauer werden die Tiere gelöscht; Kadaver nach
 *   `hunting.carcassMinutes`. Jedes Tier steht im Entity-Register (System „Jagd“). Kein permanenter Tick: ein Timer
 *   alle 5 s.
 * - Der Client (modules/hunting.ts) setzt neue Tiere auf den Boden, gibt sie frei und lässt sie im Gebiet umherziehen
 *   (nur der Besitzer-Client, State-Bag `ivHunt` = Gebiets-ID); zusätzlich der E-Hinweis am Kadaver.
 * - Ausnehmen (E in 2,5 m): serverseitig geprüft – Tier stammt aus dem Register, existiert, ist tot, wird nicht schon
 *   ausgenommen, Spieler zu Fuß, Messer dabei (Einstellung), Platz für die Ausbeute. Nur mit dem Jagdgewehr erlegte
 *   Tiere sind verwertbar (Todesursache am Server). Dauer `hunting.gutSeconds` mit Animation; danach wird der Kadaver
 *   gelöscht (kein doppeltes Ausnehmen).
 * - Wilderei (kein gültiger Jagdschein): Ausnehmen geht, mit `hunting.poachingReportChance` % geht ein Notruf an die
 *   LSPD-Leitstelle (addLspdCall wie Ladenraub/Fahrzeugdiebstahl).
 * - Verkauf: vorhandener Item-Händler „Wildhändler“ (item_seller, V052; economy/itemseller.ts, 2 s je Stück).
 *
 * Verdienst (BALANCING.md-Rahmen 6.000–9.000 $/h, Preise shared/hunting.ts HUNTING_PRICES):
 *   Ausbeute je Tier: Hirsch 2 × 110 + 200 = 420 $, Wildschwein 2 × 95 + 140 = 330 $, Kojote 260 $.
 *   Erwartungswert bei Spawn-Gewichten 50/30/20: 0,5 × 420 + 0,3 × 330 + 0,2 × 260 = 361 $ je Tier.
 *   Suchen, Anpirschen, Schuss, 10 s Ausnehmen ≈ 2,5 min je Tier → 24 Tiere/h brutto; abzüglich Verkaufsfahrt
 *   (≈ 10 min je Stunde, Inventar ≈ 10 Tiere) ≈ 20 Tiere/h ≈ 7.200 $/h; Munition ≈ 1,5 Schuss je Tier (15 $/Schuss)
 *   ≈ 450 $/h → netto ≈ 6.750 $/h. Einmalig Jagdgewehr 4.500 $. Der Respawn-Takt (60 s, höchstens 4 Tiere je Gebiet)
 *   begrenzt zugleich, dass mehrere Jäger im selben Gebiet sich die Tiere teilen.
 *
 * Ingame zu prüfen: Koordinaten (Gebiete, Wildhändler), Bodenplatzierung, Todeserkennung am Server
 * (GetEntityHealth/GetPedCauseOfDeath für Tiere), Blip-Symbole.
 */
const log = createLogger('hunting');

const CATEGORY = 'Jagd';
const S_MAX_PER_AREA = defineSetting({
  key: 'hunting.maxPerArea',
  label: 'Jagd: höchstens lebende Tiere je Gebiet',
  category: CATEGORY,
  hint: 'Server-Peds – sparsam halten',
  type: 'int',
  default: 4,
  min: 1,
  max: 10,
});
const S_MAX_TOTAL = defineSetting({
  key: 'hunting.maxTotal',
  label: 'Jagd: höchstens Tiere insgesamt (lebend und Kadaver)',
  category: CATEGORY,
  type: 'int',
  default: 12,
  min: 1,
  max: 40,
});
const S_POACHING_CHANCE = defineSetting({
  key: 'hunting.poachingReportChance',
  label: 'Jagd: Wahrscheinlichkeit einer SAPD-Meldung bei Wilderei (%)',
  category: CATEGORY,
  hint: 'Je ausgenommenem Tier ohne gültigen Jagdschein',
  type: 'int',
  default: 35,
  min: 0,
  max: 100,
});
const S_REQUIRE_KNIFE = defineSetting({
  key: 'hunting.requireKnife',
  label: 'Jagd: Ausnehmen nur mit Messer',
  category: CATEGORY,
  hint: 'M9, Klappmesser, Machete, Kampfaxt (Waffe oder Item)',
  type: 'bool',
  default: true,
});
const SECONDS_MS = { name: 'Sekunden', scale: 1000 };
const respawnMs = tunedSetting('hunting.respawnSeconds', 'Jagd: Respawn-Takt je Gebiet (ms)', CATEGORY, SECONDS_MS, 60_000, 5_000, { min: 10, max: 900 });
const gutMs = tunedSetting('hunting.gutSeconds', 'Jagd: Dauer Ausnehmen (ms)', CATEGORY, SECONDS_MS, 10_000, 3_000, { min: 3, max: 60 });
const carcassMs = tunedSetting('hunting.carcassMinutes', 'Jagd: Kadaver verschwindet nach (ms)', CATEGORY, { name: 'Minuten', scale: 60_000 }, 300_000, 60_000, { min: 1, max: 30 });
const lifetimeMs = tunedSetting('hunting.lifetimeMinutes', 'Jagd: Lebensdauer eines Tieres (ms)', CATEGORY, { name: 'Minuten', scale: 60_000 }, 1_200_000, 120_000, { min: 5, max: 120 });

/** Ohne Jäger im Gebiet so lange warten, bis die Tiere gelöscht werden */
const IDLE_DESPAWN_MS = 120_000;
/** Spawn-Abstand zum Jäger (m): außer Sicht, aber im Gebiet */
const SPAWN_MIN = 50;
const SPAWN_MAX = 120;
const TICK_MS = 5000;
/** Ped-Typ Tier (GTA ePedType 28) */
const PED_TYPE_ANIMAL = 28;
const SYSTEM = 'Jagd';
/** Messer zum Ausnehmen: Waffennamen und Items (item_list 217 M9, 218 Machete, 219 Klappmesser, 220 Kampfaxt) */
const KNIFE_WEAPONS = ['Knife', 'Switchblade', 'Dagger', 'Machete', 'Hatchet', 'Stone_hatchet', 'Battleaxe'];
const KNIFE_ITEMS = [217, 218, 219, 220];
const GUT_ANIM = { dict: 'amb@medic@standing@kneel@base', name: 'base' };

/** Natives hinter einer Schnittstelle (Tests ersetzen sie) */
export interface HuntNatives {
  spawn(model: string, pos: Vec3, heading: number, areaId: number): number;
  exists(h: number): boolean;
  coords(h: number): Vec3;
  dead(h: number): boolean;
  /** Todesursache = Jagdgewehr */
  killedWithRifle(h: number): boolean;
  remove(h: number): void;
}

const fiveM: HuntNatives = {
  spawn(model, pos, heading, areaId) {
    const h = trackEntity(CreatePed(PED_TYPE_ANIMAL, GetHashKey(model), pos.x, pos.y, pos.z, heading, true, true), 'ped', SYSTEM);
    if (!h) return 0;
    // Bis der Besitzer-Client das Tier auf den Boden gesetzt hat (modules/hunting.ts) – sonst fällt es durch die Welt
    FreezeEntityPosition(h, true);
    // 0 = löschen, wenn kein Spieler mehr in Reichweite ist (spart Entities; das Register räumt nach)
    SetEntityOrphanMode(h, 0);
    Entity(h).state.set(HUNT_STATE_KEY, areaId, true);
    return h;
  },
  exists: (h) => DoesEntityExist(h),
  coords(h) {
    const [x, y, z] = GetEntityCoords(h);
    return { x: x!, y: y!, z: z! };
  },
  dead: (h) => GetEntityHealth(h) <= 0 || (GetPedCauseOfDeath(h) | 0) !== 0,
  killedWithRifle: (h) => (GetPedCauseOfDeath(h) | 0) === weaponHash(HUNTING_WEAPON),
  remove(h) {
    untrackEntity(h);
    if (DoesEntityExist(h)) DeleteEntity(h);
  },
};
let natives: HuntNatives = fiveM;

export interface Animal {
  handle: number;
  areaId: number;
  def: AnimalDef;
  spawnedAt: number;
  /** erster Tick, an dem das Tier tot war */
  deadSince: number | null;
  /** characterId, der gerade ausnimmt */
  guttingBy: number | null;
}
const animals = new Map<number, Animal>();
const areaState = new Map<number, { lastSpawn: number; lastHunter: number }>();

const dist2d = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const inArea = (pos: Vec3, a: HuntingArea) => dist2d(pos, a) <= a.radius;

/** Gültiger Jagdschein (Spalte hunting; eine Sperre setzt die DMV/Akte ohnehin nur ohne Lizenz) */
export const hasHuntingLicense = (c: Character): boolean => c.hunting;

/** Spieler, für den im Gebiet Tiere erscheinen: Jagdschein oder Jagdgewehr dabei, lebt, Standard-Dimension */
export function isHunter(c: Character): boolean {
  if (!c.loaded || !c.online || c.dead) return false;
  if (c.player.dimension !== 0) return false;
  return c.hunting || c.weapons.has(HUNTING_WEAPON);
}

/** Tierart nach Spawn-Gewicht würfeln */
export function rollAnimal(random: () => number = Math.random): AnimalDef {
  const total = ANIMALS.reduce((s, a) => s + a.weight, 0);
  let r = random() * total;
  for (const a of ANIMALS) {
    if (r < a.weight) return a;
    r -= a.weight;
  }
  return ANIMALS[ANIMALS.length - 1]!;
}

/** Spawnpunkt 50–120 m vom Jäger, innerhalb des Gebiets (bis zu 8 Versuche, sonst zufällig im Gebiet) */
export function spawnPoint(area: HuntingArea, hunter: Vec3, random: () => number = Math.random): Vec3 {
  for (let i = 0; i < 8; i++) {
    const ang = random() * Math.PI * 2;
    const d = SPAWN_MIN + random() * (SPAWN_MAX - SPAWN_MIN);
    const pt = { x: hunter.x + Math.cos(ang) * d, y: hunter.y + Math.sin(ang) * d, z: hunter.z };
    if (inArea(pt, area)) return pt;
  }
  const ang = random() * Math.PI * 2;
  const d = Math.sqrt(random()) * area.radius;
  return { x: area.x + Math.cos(ang) * d, y: area.y + Math.sin(ang) * d, z: Math.max(area.z, hunter.z) };
}

function removeAnimal(a: Animal): void {
  animals.delete(a.handle);
  natives.remove(a.handle);
}

/** Timer: Register aufräumen, je Gebiet höchstens ein Tier nachsetzen */
export function tickHunting(now = Date.now(), random: () => number = Math.random): void {
  for (const a of [...animals.values()]) {
    if (!natives.exists(a.handle)) {
      animals.delete(a.handle);
      untrackEntity(a.handle);
      continue;
    }
    if (a.guttingBy !== null) continue;
    if (natives.dead(a.handle)) {
      a.deadSince ??= now;
      if (now - a.deadSince >= carcassMs()) removeAnimal(a);
    } else if (now - a.spawnedAt >= lifetimeMs()) {
      removeAnimal(a);
    }
  }
  const hunters = [...characters.values()].filter(isHunter);
  for (const area of HUNTING_AREAS) {
    const st = areaState.get(area.id) ?? { lastSpawn: 0, lastHunter: 0 };
    areaState.set(area.id, st);
    const here = hunters.filter((c) => inArea(c.player.position, area));
    if (here.length === 0) {
      if (now - st.lastHunter >= IDLE_DESPAWN_MS) for (const a of [...animals.values()]) if (a.areaId === area.id && a.guttingBy === null) removeAnimal(a);
      continue;
    }
    st.lastHunter = now;
    const alive = [...animals.values()].filter((a) => a.areaId === area.id && a.deadSince === null).length;
    if (alive >= S_MAX_PER_AREA.get() || animals.size >= S_MAX_TOTAL.get()) continue;
    if (now - st.lastSpawn < respawnMs()) continue;
    const hunter = here[Math.floor(random() * here.length)]!;
    const def = rollAnimal(random);
    const handle = natives.spawn(def.model, spawnPoint(area, hunter.player.position, random), random() * 360, area.id);
    st.lastSpawn = now;
    if (!handle) {
      log.warn(`${def.name} im ${area.name} konnte nicht erzeugt werden`);
      continue;
    }
    animals.set(handle, { handle, areaId: area.id, def, spawnedAt: now, deadSince: null, guttingBy: null });
  }
}

function hasKnife(c: Character): boolean {
  return KNIFE_WEAPONS.some((w) => c.weapons.has(w)) || KNIFE_ITEMS.some((i) => c.inv.hasItem(i) || c.inv.hasBackpackItem(i));
}

/** Platz für die ganze Ausbeute (Hauptinventar oder Rucksack, wie beim Angeln) */
function lootFits(c: Character, def: AnimalDef): boolean {
  const weight = def.loot.reduce((s, [id, n]) => s + (itemDef(id)?.weight ?? 0) * n, 0);
  if (c.inv.getInventoryWeight() + weight <= c.inv.getMaxInventoryWeight()) return true;
  return c.inv.hasBackpack() && c.inv.getBackpackWeight() + weight <= c.inv.getBackPackSize();
}

/** Nächster toter Kadaver aus dem Register in Reichweite */
function carcassNear(pos: Vec3): Animal | undefined {
  let best: Animal | undefined;
  let bestD = GUT_RANGE;
  for (const a of animals.values()) {
    if (!natives.exists(a.handle) || !natives.dead(a.handle)) continue;
    const d = distance3(pos, natives.coords(a.handle));
    if (d <= bestD) {
      best = a;
      bestD = d;
    }
  }
  return best;
}

/**
 * E am Kadaver: Ausnehmen starten. true = E wurde hier verarbeitet (auch bei Ablehnung mit Meldung).
 * random: Wilderei-Meldung (Tests).
 */
export function pressEHunting(p: IvPlayer, c: Character, random: () => number = Math.random): boolean {
  const a = carcassNear(p.position);
  if (!a) return false;
  if (a.guttingBy === c.characterId) return true;
  if (a.guttingBy !== null) {
    notify(p, 'red', 'Jagd', 'Dieses Tier wird bereits ausgenommen!');
    return true;
  }
  if (c.dead || c.cuffed || c.policeCuffed || GetVehiclePedIsIn(p.ped, false) !== 0) return true;
  if (c.itemUse) {
    notify(p, 'red', 'Jagd', 'Du bist noch beschäftigt!');
    return true;
  }
  if (S_REQUIRE_KNIFE.get() && !hasKnife(c)) {
    notify(p, 'red', 'Jagd', 'Du brauchst ein Messer, um das Tier auszunehmen!');
    return true;
  }
  if (!natives.killedWithRifle(a.handle)) {
    notify(p, 'red', 'Jagd', `Dieses Tier (${a.def.name}) wurde nicht mit einem Jagdgewehr erlegt und ist unbrauchbar.`);
    removeAnimal(a);
    return true;
  }
  if (!lootFits(c, a.def)) {
    notify(p, 'red', 'Jagd', 'Du hast nicht genug Platz für die Ausbeute!');
    return true;
  }
  startGutting(c, a, random);
  return true;
}

function startGutting(c: Character, a: Animal, random: () => number): void {
  const p = c.player;
  const ms = gutMs();
  a.guttingBy = c.characterId;
  c.itemUse = true;
  c.task += 1;
  const task = c.task;
  playAnimation(c, GUT_ANIM.dict, GUT_ANIM.name, { flag: 1, duration: ms, freeze: true, progressbar: true });
  setTimeout(() => {
    a.guttingBy = null;
    c.itemUse = false;
    if (!animals.has(a.handle) || !natives.exists(a.handle)) {
      if (animals.has(a.handle)) removeAnimal(a);
      if (isConnected(p)) notify(p, 'red', 'Jagd', 'Das Tier ist verschwunden.');
      return;
    }
    if (!isConnected(p) || c.task !== task || c.dead) return;
    if (distance3(p.position, natives.coords(a.handle)) > GUT_RANGE + 1) {
      notify(p, 'red', 'Jagd', 'Du hast dich zu weit vom Tier entfernt!');
      return;
    }
    if (!lootFits(c, a.def)) {
      notify(p, 'red', 'Jagd', 'Du hast nicht genug Platz für die Ausbeute!');
      return;
    }
    const at = natives.coords(a.handle);
    removeAnimal(a); // zuerst entfernen: kein zweites Ausnehmen
    const got: string[] = [];
    for (const [itemId, n] of a.def.loot) {
      if (c.inv.addItemSelfSelect(itemId, n)) got.push(`${n}× ${itemDef(itemId)?.name ?? itemId}`);
    }
    notify(p, 'green', 'Jagd', `Tier ausgenommen (${a.def.name}): ${got.join(", ")}.`);
    log.info(`${c.characterId} hat ${a.def.name} ausgenommen${hasHuntingLicense(c) ? '' : ' (ohne Jagdschein)'}`);
    if (hasHuntingLicense(c)) trackAchievement(c, 'huntKills'); // Erfolge (ACH): nur mit Jagdschein – Wilderei wird nicht belohnt
    // Wettbewerbe: Jagdpunkte nur für die Wertung (13.12.2026, economy/competitions.ts). Gesamtprüfung 13.12.2026: nur mit
    // Jagdschein wie der Erfolg darüber – vorher zählte auch Wilderei und konnte den Wochenpreis gewinnen.
    if (hasHuntingLicense(c)) recordHuntKill(c, a.def.kind, a.def.name);
    else {
      reportPoaching(c, at, a.def.name, random);
      // HEAT2 (14.12.2026): Wilderei (nur ohne Jagdschein) legt zusätzlich eine Spur, Ort = Kadaver
      addHeatFor(c, HEAT.poaching, at, 'poaching');
    }
  }, ms);
}

/** Wilderei: mit Einstellungs-Wahrscheinlichkeit Notruf in der LSPD-Leitstelle (Ort des Kadavers) */
export function reportPoaching(c: Character, at: Vec3, animalName: string, random: () => number = Math.random): boolean {
  if (random() * 100 >= S_POACHING_CHANCE.get()) return false;
  addLspdCall('Förster', `Wilderei beobachtet: Ein ${animalName} wurde ohne Jagdschein erlegt und ausgenommen.`, '', at);
  log.info(`Wilderei-Meldung an das SAPD (Charakter ${c.characterId})`);
  return true;
}

function despawnAll(): void {
  for (const a of [...animals.values()]) removeAnimal(a);
}

export function registerHunting(): void {
  for (const area of HUNTING_AREAS) addBlip(141, area, 0.9, 25, area.name, 255, true, 'farming');
  addBlip(141, HUNTING_DEALER, 0.8, 21, HUNTING_DEALER.name, 255, true, 'farming');
  onPressE('hunting', (p, c) => pressEHunting(p, c));
  every('hunting', TICK_MS, () => tickHunting());
  // Verbindungsende/Tod während des Ausnehmens: der Timer gibt das Tier nach Ablauf wieder frei (höchstens gutSeconds)
  hooks.serverShutdown.add('hunting', () => despawnAll());
}

/* ---------- Tests ---------- */
export function setHuntingNatives(n: HuntNatives | null): void {
  natives = n ?? fiveM;
}
export function resetHunting(): void {
  animals.clear();
  areaState.clear();
}
export const huntingAnimals = (): Animal[] => [...animals.values()];
