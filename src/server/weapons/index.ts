import { arg } from '../../shared/validation';
import { anticheatLog } from '../anticheat/report';
import { detect } from '../anticheat/strikes';
import { playAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { logBullets, logPackgun } from '../core/gamelog';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { every } from '../core/timers';
import { addFractionItem } from '../fraction/storage';
import { refreshInventory } from '../inventory';
import { InvSlot } from '../inventory/character-inventory';
import { registerWeaponItems } from './items';
import { registerDamage, weaponDamageFactors } from './damage';
import { registerEvidence } from './evidence';
import { bulletCounter } from './character-weapons';
import { FORBIDDEN_WEAPONS, MELEE_WEAPONS, weaponHash, weaponName } from './hashes';

/**
 * Vom Server befristet ausgegebene Waffen, die nicht im Waffenbesitz stehen (EVT-01 Paintball-Lobbywaffen,
 * EVT-02 Purge-Waffe): kein Bann, kein Entzug beim Wechsel. Systeme melden sich mit einer Prüffunktion an.
 */
const temporaryWeapons: ((c: Character, name: string) => boolean)[] = [];
export function allowTemporaryWeapon(fn: (c: Character, name: string) => boolean): void {
  temporaryWeapons.push(fn);
}
export const isTemporaryWeapon = (c: Character, name: string) => temporaryWeapons.some((fn) => fn(c, name));
import { packEntry } from './pack';
import { registerWeaponAttachments } from './attachments';
import { variantItemFor } from './variants';
import { registerAdminWeapons, syncAdminWeapons, takeAdminWeapons } from './admin-weapons';
import { can, defineRights } from '../core/rights';
import { command } from '../chat/registry';
import { STATE_FRACTIONS } from '../../shared/fractions';
import { memberRight } from '../fraction/member-rights';
import { R_SEIZE_WEAPONS } from '../fraction/gameplay-rights';

const R = defineRights('Waffen', {
  forbiddenWeapons: { label: 'Verbotene Waffen führen (keine Entfernung, kein Bann)', minRank: 8 },
  forbiddenNoBan: { label: 'Verbotene Waffe: nur entfernen statt bannen', minRank: 7, defaultRanks: [7] },
  firework: { label: 'Feuerwerkswerfer führen ohne Bann (auch ohne /rocket)', minRank: 1 },
  // WAFFEN2 19.12.2026
  iconCheck: { key: 'weapons.iconCheck', label: '/waffenicons – prüfen, welche Waffenbilder aus dem Spiel geladen wurden', minRank: 1 },
});

/**
 * WEAPON Teil 1 – Waffen der Charaktere (PLY-03 ohne Schadens-/Nahkampfauswertung):
 * Laden/Speichern, Ausrüsten beim Spawn, Waffenwechsel mit Anti-Cheat (PlayerSwitchWeapon.cs),
 * Munitionsstand (shootBullets), Fallschirm (player_removeParachute), Einpacken/Fallenlassen/Beschlagnahmen
 * (inventory_packgun/dropgun/removeGuns), Waffen- und Munitions-Items (ItemWeapon/ItemAmmunation), log_bullets.
 */
const log = createLogger('weapons');

const WEAPON_CHECK_MS = 2000;

const tooLaggy = (p: IvPlayer, limit: number) => GetPlayerPing(String(p.id)) > limit;

/** Was der Spieler gerade in der Hand hat (serverseitig über OneSync, nicht vom Client gemeldet) */
export function currentWeapon(c: Character): string | undefined {
  return weaponName(GetSelectedPedWeapon(c.player.ped));
}

/** Beamte im Dienst (Staatsfraktionen 1–10, wie DutyID) – dürfen die Combat MG führen (OPEN-W1, Betreiber 11.12.2026) */
export function isOfficerOnDuty(c: Character): boolean {
  return (c.duty || c.specialduty) && c.fractionId >= 1 && c.fractionId <= 10;
}

/** Zuletzt gesehene Waffe je Charakter, für Wechsel-Erkennung und Munitionsabgleich */
const lastWeapon = new Map<number, string>();

/**
 * PlayerSwitchWeapon. Ausgelöst vom Client-Melder und – falls ein manipulierter Client nichts meldet – von der
 * serverseitigen Kontrolle alle 2 s.
 */
export async function onWeaponSwitch(c: Character, oldName: string | undefined, newName: string | undefined, newAmmo: number | null): Promise<void> {
  const p = c.player;
  lastWeapon.set(c.characterId, newName ?? 'Unarmed');
  // PlayerSwitchWeapon: Zombies (Halloween) nur unbewaffnet – vor der Bann-Prüfung wie im Bestand
  if (c.isZombie) {
    if (newName && newName !== 'Unarmed') {
      RemoveAllPedWeapons(p.ped, true);
      c.weapons.selectUnarmed();
    }
    return;
  }
  // Phase 1b: im Admin-Knast/Checkpoint-Prison nur unbewaffnet (Waffen bleiben im Besitz)
  if ((c.adminJail || c.cpjail) && newName && newName !== 'Unarmed') {
    c.weapons.selectUnarmed();
    p.triggerEvent('switch_weapon', false);
    return;
  }
  if (newName && FORBIDDEN_WEAPONS.has(newName) && !isTemporaryWeapon(c, newName) && !can(p, R.forbiddenWeapons) && !(newName === 'Combatmg' && isOfficerOnDuty(c))) {
    if (!can(p, R.forbiddenNoBan)) await punishForbiddenWeapon(p, c, 'Unallowed Weapon');
    return;
  }
  // Ausnahme: per /rocket bzw. /rocketall verteiltes Feuerwerk (admin/commands/items.ts) – Bestand bannte die Empfänger
  if (newName === 'Firework' && !can(p, R.firework) && !isTemporaryWeapon(c, newName)) {
    await punishForbiddenWeapon(p, c, 'Unallowed Weapon');
    return;
  }
  if (c.inPaintball) return;
  if (!newName || newName === 'Unarmed') {
    c.weapons.selectUnarmed();
    p.triggerEvent('switch_weapon', false);
    return;
  }
  if (isTemporaryWeapon(c, newName)) {
    p.triggerEvent('switch_weapon', !MELEE_WEAPONS.has(newName));
    return;
  }
  if (!c.weapons.has(newName)) {
    RemoveWeaponFromPed(p.ped, weaponHash(newName));
    c.weapons.selectUnarmed();
    return;
  }
  void oldName; // Munition der alten Waffe kommt über iv:weapon:ammo
  if (newAmmo !== null && c.weapons.reportAmmo(newName, newAmmo) === 'cheat') {
    // Phase 1b: statt Systembann eindeutige Erkennung im Stufenmodell; Munition auf den Serverstand zurück
    // Audit 12.12.2026: der Ped-Vorrat gilt je Munitionstyp → Summe aller Waffen dieses Typs setzen
    SetPedAmmo(p.ped, weaponHash(newName), c.weapons.typeAmmo(newName));
    await detect(c, 'ammo', 'hard', `${newName}: Client ${newAmmo} / Server ${c.weapons.typeAmmo(newName)}`);
    return;
  }
  // Audit 12.12.2026: Typ-Vorrat statt Stand dieser einen Waffe (sonst Auffüllen des geteilten Vorrats beim Wechsel)
  if (!c.fracFight) SetPedAmmo(p.ped, weaponHash(newName), c.weapons.typeAmmo(newName));
  p.triggerEvent('switch_weapon', !MELEE_WEAPONS.has(newName));
}

/** Phase 1b: verbotene Waffe → Waffen weg, eindeutige Erkennung im Stufenmodell (Bestand: Systembann) */
async function punishForbiddenWeapon(p: IvPlayer, c: Character, reason: string): Promise<void> {
  const weapon = currentWeapon(c) ?? '?';
  RemoveAllPedWeapons(p.ped, true);
  c.weapons.selectUnarmed();
  await detect(c, 'weapon', 'hard', `${reason}: ${weapon}`);
}

/** inventory_dropgun: Waffe in der Hand fallen lassen (geht verloren, wie im Bestand) */
export async function dropGun(c: Character): Promise<void> {
  // Gesamtprüfung 13.12.2026: nicht während einer Item-Benutzung (z. B. Munition laden – die Packungen wären sonst weg)
  if (c.dead || c.dropGun || c.itemUse) return;
  const name = currentWeapon(c);
  if (!name || name === 'Unarmed') return;
  // WAFFEN2 19.12.2026: Admin-Waffe fallen lassen = abnehmen, der vorherige Stand bleibt
  if (c.weapons.isAdminWeapon(name)) takeAdminWeapons(c, name);
  else await c.weapons.remove(db(), name);
  c.dropGun = true;
  setTimeout(() => (c.dropGun = false), 2000);
  playAnimation(c, 'anim@mp_snowball', 'pickup_snowball', { flag: 15, duration: 2000, freeze: true });
  c.player.triggerEvent('player_working', true);
  setTimeout(() => c.player.triggerEvent('player_working', false), 2000);
}

/** Gangwar-Teilnehmer (Var.fractionFight) – meldet das Gangwar-System an */
/** Audit 12.12.2026: Waffe ist rechtmäßig – im Besitz oder vorübergehend erlaubt (Gangwar, Purge, /rocket …) */
export const weaponLegit = (c: Character, name: string): boolean => c.weapons.has(name) || isTemporaryWeapon(c, name);

export const gangwar = { isParticipant: (_c: Character): boolean => false };

/** inventory_packgun: Waffe in der Hand zurück ins Inventar, Munition als Magazine */
export async function packGun(c: Character): Promise<boolean> {
  const p = c.player;
  if (c.inPaintball) return false;
  // Gesamtprüfung 13.12.2026: nicht während einer Item-Benutzung – Munition laden + Waffe einpacken vernichtete die
  // Munitionspackungen (Abschluss buchte die Munition auf die nicht mehr vorhandene Waffe und nahm alle Packungen)
  if (c.itemUse) {
    notify(p, 'red', 'Inventar', 'Du benutzt gerade einen Gegenstand!');
    return false;
  }
  if (gangwar.isParticipant(c)) {
    anticheatLog(c, `${c.firstname} ${c.lastname}(${p.accountName ?? ''}) hat versucht eine Waffe im Gangwar zu packen!`);
    return false;
  }
  const name = currentWeapon(c);
  if (!name || !c.weapons.has(name)) return false;
  // WAFFEN2 19.12.2026: Admin-Waffen lassen sich nicht zerlegen (kein Item aus einer ausgegebenen Waffe)
  if (c.weapons.isAdminWeapon(name)) {
    notify(p, 'red', 'Inventar', 'Admin-Waffen können nicht zerlegt werden!');
    return false;
  }
  logPackgun(c.characterId, name);
  const entry = packEntry(c, name);
  if (!entry) return false; // Waffe ohne Item im Bestand (z. B. Combat Pistol außerhalb Fraktion 0): bleibt
  const ammo = c.weapons.ammo(name);
  if (entry.ammoAsItems) {
    if (ammo > 0) c.inv.addItem(entry.item, ammo);
  } else {
    // WAFFEN2 Etappe 4: Aufsätze bleiben auf dem Waffen-Item (eigenes Item je Kombination, weapons/variants.ts).
    // Kann es nicht angelegt werden, kommen Waffe und Aufsätze einzeln zurück – nichts geht verloren.
    const att = c.weapons.attachments(name);
    const item = await variantItemFor(entry.item, att);
    if (item === null) for (const a of att) c.inv.addItem(a, 1);
    c.inv.addItem(item ?? entry.item, 1);
    if (entry.mag) {
      const n = Math.floor(ammo / entry.mag.size);
      if (n >= 1) c.inv.addItem(entry.mag.item, c.inv.hasInventorySpace(InvSlot.Main, entry.mag.item, n) ? n : c.inv.getItemLimit(InvSlot.Main, entry.mag.item));
    }
  }
  await c.weapons.remove(db(), name);
  return true;
}

/** Wahrscheinlichkeit je beschlagnahmter Waffe, dass sie ins LSPD-Lager (Fraktion 2) geht (Bestand: Next(1,100) > 50) */
const CONFISCATE: readonly [weapon: string, item: number, onlyBelowFraction30?: boolean][] = [
  ['Assaultrifle', 11],
  ['Advancedrifle', 33, true],
  ['Gusenberg', 35],
  ['Minigun', 194],
  ['Microsmg', 196],
  ['Pumpshotgun', 32],
  ['Sniperrifle', 195],
  ['Revolver', 193],
  ['Combatpdw', 34, true],
];

/** inventory_removeGuns: Waffen einer gefesselten/toten Person beschlagnahmen */
export async function removeGuns(c: Character, target: Character, random: () => number = Math.random): Promise<void> {
  const p = c.player;
  // SEC-30: der Bestand prüfte keine Entfernung
  if (target.player === p || p.distanceTo(target.player.position) > 3) {
    notify(p, 'red', 'Distanz', 'Du bist zu weit entfernt!');
    return;
  }
  if (!(target.cuffed || target.policeCuffed || target.dead)) return;
  if (STATE_FRACTIONS.includes(c.fractionId)) {
    if (target.deathTime === 0 && target.dead) {
      notify(p, 'red', 'Waffen', 'Die Person ist bereits verstorben!');
      return;
    }
    // FRAKRECHTE 16.12.2026: Rang 3 → Recht „Waffen beschlagnahmen“ (Vorgabe Rang 3)
    if (!memberRight(c, R_SEIZE_WEAPONS)) return;
    // Audit 12.12.2026: erst Liste bilden und Waffen entfernen, dann ins Lager – sonst könnten parallele
    // Aufrufe während der awaits dieselben Waffen mehrfach einlagern
    // WAFFEN2 19.12.2026: Admin-Waffen werden vorher abgenommen (alter Stand) – sie dürfen kein Lager-Item erzeugen
    takeAdminWeapons(target, null);
    const seized = CONFISCATE.filter(([weapon, , below30]) => target.weapons.has(weapon) && !(below30 && target.fractionId >= 30));
    await target.weapons.removeAll(db());
    for (const [, item] of seized) {
      // Random.Next(1, 100) liefert 1–99; > 50 → 49 von 99 Fällen
      if (Math.floor(random() * 99) + 1 > 50) await addFractionItem(2, item, 1);
    }
  } else if (c.fractionId >= 11) {
    if (!STATE_FRACTIONS.includes(target.fractionId)) return;
    await target.weapons.removeAll(db());
  } else return;
  notify(p, 'green', 'Waffen', 'Die Waffen wurden entfernt!');
  notify(target.player, 'red', 'Waffen', 'Deine Waffen wurden beschlagnahmt!');
}

/** Für Tests */
export function forgetLastWeapons(): void {
  lastWeapon.clear();
}

/** Serverseitige Kontrolle (alle 2 s): Wechsel, die kein Client gemeldet hat */
export async function checkWeapons(): Promise<void> {
  for (const c of characters.values()) {
    if (!c.loaded || !isConnected(c.player)) continue;
    const name = currentWeapon(c);
    const seen = name ?? `#${GetSelectedPedWeapon(c.player.ped)}`;
    if (seen === lastWeapon.get(c.characterId)) continue;
    await onWeaponSwitch(c, lastWeapon.get(c.characterId), name, null);
  }
}

export function registerWeapons(): void {
  registerWeaponItems();
  registerWeaponAttachments(currentWeapon); // WAFFEN2 Etappe 4
  // WAFFEN2 19.12.2026: Ergebnis der Waffenbild-Erkennung des eigenen Clients (client/modules/game-icons.ts)
  registerAdminWeapons();
  allowTemporaryWeapon((c, name) => c.weapons.isAdminWeapon(name));
  hooks.characterLoaded.add('adminWeapons', (p) => {
    const c = characterOf(p);
    if (c) syncAdminWeapons(c);
  });
  command('/waffenicons', ({ p }) => {
    if (!can(p, R.iconCheck)) return;
    p.triggerEvent('weapons_gameIconReport');
  });
  registerDamage();
  registerEvidence();

  hooks.characterLoaded.add('weapons', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    await c.weapons.load(db());
    await c.pdInformation.load(db(), c.characterId);
  });
  hooks.characterSpawned.add('weapons', (p) => {
    const c = characterOf(p);
    if (!c) return;
    p.triggerEvent('iv:dmg:factors', JSON.stringify(weaponDamageFactors())); // NATIVEDMG 15.12.2026
    c.weapons.giveAll();
    lastWeapon.set(c.characterId, 'Unarmed');
  });
  hooks.playerLeaving.add('weapons', (p) => {
    const c = characterOf(p);
    if (c) lastWeapon.delete(c.characterId);
  });

  // Client meldet Wechsel samt Munition der alten und neuen Waffe
  onClient(
    'iv:weapon:switch',
    [arg.int(), arg.int(), arg.int(-1, 100000), arg.int(-1, 100000)] as const,
    async (p, oldHash, newHash, oldAmmo, newAmmo) => {
      const c = characterOf(p);
      if (!c) return;
      const oldName = weaponName(oldHash);
      const newName = weaponName(newHash);
      if (oldName && oldName !== newName && oldAmmo >= 0) c.weapons.reportAmmo(oldName, oldAmmo);
      // Nur übernehmen, was der Server selbst sieht (sonst wäre der Wechsel frei erfindbar)
      if (newName !== currentWeapon(c)) return;
      await onWeaponSwitch(c, oldName, newName, newAmmo >= 0 ? newAmmo : null);
    },
    { cost: 1 },
  );

  // shootBullets → Munitionsstand der Waffe in der Hand (sinkt nur)
  onClient(
    'iv:weapon:ammo',
    [arg.int(), arg.int(0, 100000)] as const,
    (p, hash, ammo) => {
      const c = characterOf(p);
      const name = weaponName(hash);
      if (!c || !name || name !== currentWeapon(c)) return;
      if (c.weapons.reportAmmo(name, ammo) === 'cheat') void onWeaponSwitch(c, undefined, name, ammo);
    },
    { cost: 1 },
  );

  // Nach einem Modellwechsel (neuer Ped) die eigenen Waffen erneut ausgeben
  onClient(
    'iv:weapon:resync',
    [],
    (p) => {
      const c = characterOf(p);
      if (c?.loaded) c.weapons.giveAll();
    },
    { cost: 5 },
  );

  onClient('player_removeParachute', [], async (p) => {
    const c = characterOf(p);
    if (c?.weapons.has('Parachute')) await c.weapons.remove(db(), 'Parachute', false);
  });

  onClient('inventory_dropgun', [], async (p) => {
    if (tooLaggy(p, 120)) return;
    const c = characterOf(p);
    if (c) await dropGun(c);
  });

  onClient('inventory_packgun', [], async (p) => {
    if (tooLaggy(p, 499) || GetVehiclePedIsIn(p.ped, false) !== 0) return;
    const c = characterOf(p);
    if (c && (await packGun(c))) await refreshInventory(p);
  });

  onClient('inventory_removeGuns', [arg.int()] as const, async (p, accID) => {
    if (tooLaggy(p, 120)) return;
    const c = characterOf(p);
    const target = characters.get(accID);
    if (c && target) await removeGuns(c, target);
  });

  // Serverseitige Kontrolle: verbotene oder nicht besessene Waffen auch ohne Client-Meldung erkennen
  every('weaponCheck', WEAPON_CHECK_MS, checkWeapons);

  // SaveThreads.saveBullets: stündlich (Bestand 61 min) die Schusszahl loggen
  every('logBullets', 61 * 60 * 1000, () => {
    logBullets(new Date(), bulletCounter.value);
    bulletCounter.value = 0;
  });
  log.debug('Waffensystem registriert');
}
