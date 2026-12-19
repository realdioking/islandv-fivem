import { characters, type Character } from '../character/character';
import { rpLabel, takeOnlineTarget } from '../character/lookup';
import { command, tryInt } from '../chat/registry';
import { announceAll, notify } from '../core/notify';
import { can, defineRights } from '../core/rights';
import { logAdmin } from '../admin/log';
import { WEAPON_NAMES, weaponHash } from './hashes';

/**
 * WAFFEN2 19.12.2026 (Betreiber: „admin command womit man sich oder spieler waffen setzen kann sowohl an alle und das soll
 * anti cheat natürlich ignorieren es soll auch ein command geben genau diese waffe abzunehmen, wenn sie vorher bereits
 * existierte soll der spieler das wieder kriegen was er davor hatte … die waffen sollen beim verlassen des servers
 * verloren gehen, diese waffen sollen auch nicht zerlegt werden können“).
 *
 * - /adminwaffe <Waffe> <Munition> [Vorname Nachname | Accountname | alle] – ohne Ziel an sich selbst.
 * - /adminwaffeweg <Waffe | alle> [Vorname Nachname | Accountname | alle] – nimmt nur Admin-Waffen ab, alter Stand zurück.
 * - Stand vor der Ausgabe hält CharacterWeapons.admin; gespeichert wird nur der alte Stand (nie in der DB, weg beim Verlassen).
 * - Anti-Cheat: Server (allowTemporaryWeapon, auch verbotene Waffen) und Client (State Bag adminWeapons → kein Entzug
 *   beim Schuss). Zerlegen, Munition laden und Beschlagnahme-Items sind für Admin-Waffen gesperrt (index.ts, items.ts).
 */
export const ADMIN_WEAPON_RIGHTS = defineRights('Admin-Waffen', {
  give: { key: 'adminweapon.give', label: '/adminwaffe – sich oder einem Spieler eine Admin-Waffe geben', minRank: 5 },
  giveAll: { key: 'adminweapon.giveAll', label: '/adminwaffe … alle – allen Spielern eine Admin-Waffe geben', minRank: 6 },
  take: { key: 'adminweapon.take', label: '/adminwaffeweg – Admin-Waffen wieder abnehmen', minRank: 5 },
});
const R = ADMIN_WEAPON_RIGHTS;
const HEADER = 'Admin-Waffe';
export const MAX_ADMIN_AMMO = 9999;
/** State Bag für den Client-Anti-Cheat (client/modules/anticheat.ts): Hashes der Admin-Waffen */
export const ADMIN_WEAPONS_KEY = 'adminWeapons';

const BY_LOWER = new Map(WEAPON_NAMES.filter((n) => n !== 'Unarmed').map((n) => [n.toLowerCase(), n]));
/** Waffenname aus der Eingabe (Groß-/Kleinschreibung egal, „weapon_“ davor erlaubt) */
export function parseWeapon(input: string | undefined): string | null {
  const s = (input ?? '').trim().toLowerCase().replace(/^weapon_/, '');
  return BY_LOWER.get(s) ?? null;
}

export function syncAdminWeapons(c: Character): void {
  c.player.setShared(ADMIN_WEAPONS_KEY, [...c.weapons.admin.keys()].map(weaponHash));
}

export function giveAdminWeapon(t: Character, weapon: string, ammo: number): void {
  t.weapons.giveAdmin(weapon, ammo);
  syncAdminWeapons(t);
}

/** Admin-Waffe(n) abnehmen; weapon null = alle. Rückgabe: Anzahl abgenommener Waffen */
export function takeAdminWeapons(t: Character, weapon: string | null): number {
  const names = weapon ? [weapon] : [...t.weapons.admin.keys()];
  let n = 0;
  for (const w of names) if (t.weapons.takeAdmin(w)) n++;
  if (n > 0) syncAdminWeapons(t);
  return n;
}

type Targets = { list: Character[]; all: boolean; label: string } | { error: string };
function targets(self: Character, args: readonly string[], start: number): Targets {
  if (args.length <= start) return { list: [self], all: false, label: 'dich' };
  if (args[start].toLowerCase() === 'alle' && args.length === start + 1) return { list: [...characters.values()].filter((c) => c.loaded), all: true, label: 'alle' };
  const t = takeOnlineTarget(args, start);
  if (!t.target) return { error: 'Der angegebene Spieler wurde nicht gefunden oder ist offline.' };
  return { list: [t.target], all: false, label: `${t.target.firstname} ${t.target.lastname}` };
}

export function registerAdminWeapons(): void {
  command('/adminwaffe', ({ p, c, check }) => {
    if (!can(p, R.give)) return;
    const say = (ok: boolean, t: string) => notify(p, ok ? 'green' : 'red', HEADER, t);
    const weapon = parseWeapon(check[1]);
    const ammo = tryInt(check[2]);
    if (!weapon || ammo === null) return say(false, 'Benutzung: /adminwaffe <Waffe> <Munition> [Vorname Nachname | Accountname | alle]');
    if (ammo < 0 || ammo > MAX_ADMIN_AMMO) return say(false, `Munition 0 bis ${MAX_ADMIN_AMMO}.`);
    const t = targets(c, check, 3);
    if ('error' in t) return say(false, t.error);
    if (t.all && !can(p, R.giveAll)) return say(false, 'Deine Rechte reichen für „alle“ nicht aus.');
    for (const x of t.list) {
      giveAdminWeapon(x, weapon, ammo);
      if (x !== c) notify(x.player, 'green', HEADER, `Ein Admin hat dir eine ${weapon} mit ${ammo} Schuss gegeben (nur bis zum Verlassen des Servers).`);
    }
    if (t.all) announceAll('Information', `${p.accountName ?? ''} gibt jedem: ${weapon} mit ${ammo} Schuss`, '773f3f', 15);
    say(true, `${weapon} mit ${ammo} Schuss an ${t.label} gegeben.`);
    logAdmin(p, 'Admin-Waffe', `${rpLabel(c)} hat ${t.all ? 'allen' : t.label} ${weapon} mit ${ammo} Schuss gegeben`, true);
  });

  command('/adminwaffeweg', ({ p, c, check }) => {
    if (!can(p, R.take)) return;
    const say = (ok: boolean, t: string) => notify(p, ok ? 'green' : 'red', HEADER, t);
    const all = (check[1] ?? '').toLowerCase() === 'alle';
    const weapon = all ? null : parseWeapon(check[1]);
    if (!all && !weapon) return say(false, 'Benutzung: /adminwaffeweg <Waffe | alle> [Vorname Nachname | Accountname | alle]');
    const t = targets(c, check, 2);
    if ('error' in t) return say(false, t.error);
    if (t.all && !can(p, R.giveAll)) return say(false, 'Deine Rechte reichen für „alle“ nicht aus.');
    let n = 0;
    for (const x of t.list) {
      const k = takeAdminWeapons(x, weapon);
      n += k;
      if (k > 0 && x !== c) notify(x.player, 'yellow', HEADER, 'Ein Admin hat dir die Admin-Waffe wieder abgenommen.');
    }
    if (n === 0) return say(false, `${t.label === 'dich' ? 'Du hast' : `${t.label} hat`} keine passende Admin-Waffe.`);
    say(true, `${n} Admin-Waffe(n) abgenommen – der vorherige Stand ist wiederhergestellt.`);
    logAdmin(p, 'Admin-Waffe', `${rpLabel(c)} hat ${t.all ? 'allen' : t.label} ${weapon ?? 'alle'} Admin-Waffe(n) abgenommen (${n})`, true);
  });
}
