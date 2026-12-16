import { isSuspendRank } from '../fraction/suspension';
import { MAX_RIGHT_RANK, memberRight } from '../fraction/member-rights';
import { specialUnitAccess } from '../fraction/special-unit';
import { playAnimation, stopAnimation } from '../character/animation';
import { hideHandProp, showHandProp } from '../character/hand-props';
import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { logKeypress } from '../core/gamelog';
import { adminLevel } from '../core/permissions';
import type { IvPlayer } from '../core/player';
import { db } from '../core/db';
import { fractionById } from '../fraction/core';
import { can, defineRights, rankAllowed } from '../core/rights';
import { GIFTS_RIGHTS } from './gifts';
import { SUPPORT_RIGHTS } from './support';
import { STATE_OVERVIEW_RIGHT, stateCrossView } from './state-cross';
import { APP_RIGHTS } from './app-rights';
import { registerLaptopMarket } from './market';
import { registerSupportTickets } from './tickets';
import { contractsAppVisible } from '../crime/contracts';
import { registerLaptopSocial } from './social';
import { registerServiceApps, serviceAppEntries } from './service-apps';

const R = defineRights('Laptop', {
  openWithoutItem: { label: 'Laptop (F3) ohne Laptop-Item öffnen', minRank: 3 },
  supportAppWithoutItem: { label: 'Laptop ohne Laptop-Item: Support-App anzeigen', minRank: 4 },
});

/**
 * PLY-11 Laptop – Öffnen (PressF3Event), App-Liste (Objects/Laptop.getData), laptop_getUserFractionID.
 * Die Apps liegen in eigenen Modulen unter src/server/laptop/; jede App prüft ihre Rechte selbst (Bestand: die
 * Tab-Rechte im Client waren nur Anzeige).
 *
 * Abweichung mit Grund (KNOWN_ISSUES BUG-75): Die SAMD-Bedingung `(fractionID >= 2 || fractionID <= 10) && fmedic`
 * war immer wahr für fmedic (auch Gangs). Der Bestand meinte erkennbar „Fraktion 2–10 mit fmedic“ – so umgesetzt.
 */
export const LAPTOP_ITEM = 3;
const ANIM = ['amb@code_human_in_bus_passenger_idles@female@tablet@idle_a', 'idle_a'] as const;
const inVehicle = (p: IvPlayer) => GetVehiclePedIsIn(p.ped, false) !== 0;

export interface LaptopApp {
  id: number;
  appName: string;
  page: string;
  icon: string;
}

/**
 * Fraktions-App je Staatsfraktion (für die gegenseitige Einsicht, state-cross.ts).
 * ICONS-v2 15.12.2026: Symbolnamen = Dateien unter ui/public/icons/v2/laptop (*.svg, docs/specs/ICONS-v2.md);
 * GOV und U.S.ARMY teilten sich bisher usms.png, GIFTS nutzte support.png – jetzt eigene Symbole.
 */
const STATE_APPS: [number, [string, string, string]][] = [
  [1, ['SAMD', 'LSMC', 'lsmc.svg']],
  [2, ['SAPD', 'LSPD', 'lspd.svg']],
  [3, ['FIB', 'FIB', 'fib.svg']],
  [4, ['DMV', 'DRIVING', 'dmv.svg']],
  [6, ['GOV', 'GOVERMENT', 'goverment.svg']],
  [7, ['U.S.ARMY', 'ARMY', 'army.svg']],
];
// 12.12.2026: Abzeichen als SVG (im Original fehlten die PNGs); seit ICONS-v2 (15.12.2026) unter ui/public/icons/v2/laptop
const DARKNET_ICON: Record<number, string> = { 12: 'LCN.svg', 13: 'LSV.svg', 14: 'FYB.svg', 31: 'highroll.svg' };

/**
 * FRAKRECHTE 16.12.2026: Wert für laptop-permissions.js („Rang >= Wert“): mit Recht der eigene Rang (mind. 1, die UI
 * macht aus 0 eine 10), ohne Recht MAX_RIGHT_RANK + 1. Nur Anzeige – der Server prüft jede Aktion selbst.
 */
export const uiRankGate = (c: Pick<Character, 'fracRank'>, allowed: boolean): number => (allowed ? Math.max(1, c.fracRank) : MAX_RIGHT_RANK + 1);

export function laptopApps(c: Character, admin: number, businessName?: string): LaptopApp[] {
  const apps: [string, string, string][] = [];
  const f = c.fractionId;
  if (c.inv.getItemAmount(LAPTOP_ITEM) > 0) {
    if (c.duty) {
      if (f === 1 || f === 3 || (f >= 2 && f <= 10 && c.fmedic)) apps.push(['SAMD', 'LSMC', 'lsmc.svg']);
      if (f === 2 || f === 3 || f === 6 || f === 7) apps.push(['SAPD', 'LSPD', 'lspd.svg']);
      // FRAKRECHTE 16.12.2026: Rang 12 der Staatsleitung als Recht stateAppsChief (Vorgabe Rang 12)
      const chief = memberRight(c, APP_RIGHTS.stateAppsChief);
      if (((f === 2 || f === 6 || f === 7) && chief) || f === 3) apps.push(['FIB', 'FIB', 'fib.svg']);
      if (f === 4 || f === 3) apps.push(['DMV', 'DRIVING', 'dmv.svg']);
      // BUG-79: Im Bestand waren die Bezeichnungen vertauscht und ARMY.vue nie eingebunden – GOV (6) verwaltete sich über
      // „U.S.ARMY“, die Army (7) landete auf der GOV-Seite ohne eigene Verwaltung. Jetzt: „GOV“ = GOV-Seite (eigene Leitung
      // + Übersicht für 2/3/7), „U.S.ARMY“ = ARMY-Seite (eigene Leitung + Übersicht für 2/3/6). Rangschwellen unverändert.
      // 13.12.2026 (Betreiberwunsch): GOV sieht die GOV-App und die Army die ARMY-App in jedem Rang (wie SAPD die LSPD-App);
      // Leitungsaktionen prüfen den Rang weiterhin serverseitig (state-app.ts). Fremdeinsicht unverändert ab Rang 12.
      if (f === 6 || f === 3 || ((f === 2 || f === 7) && chief)) apps.push(['GOV', 'GOVERMENT', 'goverment.svg']);
      if (f === 7 || f === 3 || ((f === 2 || f === 6) && chief)) apps.push(['U.S.ARMY', 'ARMY', 'army.svg']);
      // FRAKRECHTE 16.12.2026: dieselbe Regel wie die App selbst (special-unit.ts specialUnitAccess, Rang 10 als Recht suAccess)
      if (specialUnitAccess(c)) {
        // 13.12.2026: auch Commander der Unit (fraction/special-unit.ts, wie laptop/special.ts specialAccess)
        apps.push(['Special Units', 'SPECIAL', 'hacker.svg']);
      }
      // Leitung ab Rang 10 einer Staatsfraktion: Apps der anderen Staatsfraktionen (nur Übersicht + Streifen)
      for (const [fid, entry] of STATE_APPS) {
        if (stateCrossView(c, fid) && !apps.some((a) => a[1] === entry[1])) apps.push(entry);
      }
      // TABLETAPPS 15.12.2026 (Betreiberwunsch): Streifen, Einsatz und Akten als eigene Apps statt Reiter der Fraktions-Apps –
      // sichtbar genau für die, die den Reiter bisher sahen (laptop/service-apps.ts)
      apps.push(...serviceAppEntries(c));
    }
    if (f >= 11) {
      const fr = fractionById(f);
      if (fr) apps.push([fr.name, 'DARKNET', DARKNET_ICON[f] ?? 'darknet.svg']);
    }
    if (c.inBusiness) {
      if (businessName !== undefined) apps.push([businessName, 'COMPANY', 'company.svg']);
    }
    if (rankAllowed(SUPPORT_RIGHTS.use, admin) && c.toggleChat) apps.push(['Support Computer', 'SUPPORT', 'support.svg']);
    apps.push(['E-Mail', 'EMAIL', 'email.svg'], ['Fahrzeuge', 'VEHICLES', 'vehicles.svg']);
    // 12.12.2026: Marktplatz/Kleinanzeigen für alle mit Tablet (laptop/market.ts)
    apps.push(['Marktplatz', 'MARKET', 'vbay.svg']);
    // 13.12.2026: Justiz (Anwälte, Kautionen, Durchsuchungsbeschlüsse) für alle mit Tablet (justice/app.ts)
    apps.push(['Justiz', 'JUSTICE', 'justice.svg']);
    // 13.12.2026 CRIME1: anonymes Auftragsbrett für Gangs/Mafia und (Einstellung) Zivilisten (crime/contracts.ts)
    if (contractsAppVisible(c)) apps.push(['Auftragsbrett', 'CONTRACTS', 'contracts.svg']);
    // 13.12.2026: IslaPic – Foto-/Social-App für alle mit Tablet (laptop/social.ts)
    apps.push(['IslaPic', 'SOCIAL', 'islapic.svg']);
    if (rankAllowed(GIFTS_RIGHTS.gifts, admin)) apps.push(['GIFTS', 'GIFTS', 'gifts.svg']);
  } else if (rankAllowed(R.supportAppWithoutItem, admin)) {
    apps.push(['Support Computer', 'SUPPORT', 'support.svg']);
  }
  return apps.map(([appName, page, icon], id) => ({ id, appName, page, icon }));
}

export async function openLaptop(p: IvPlayer, c: Character): Promise<void> {
  logKeypress(c.characterId, 'F3');
  if (c.isFishing) return;
  const admin = adminLevel(p);
  if (c.inv.getItemAmount(LAPTOP_ITEM) < 1 && !can(p, R.openWithoutItem)) return;
  // Betreiberwunsch 12.12.2026: ohne Tablet-Item (Admin) keine Tablet-Animation
  if (!inVehicle(p) && c.inv.getItemAmount(LAPTOP_ITEM) > 0) {
    playAnimation(c, ANIM[0], ANIM[1], { flag: 49, duration: -1 });
    p.data.set('tabletAnim', true);
    // 13.12.2026: Tablet passend zur Animation in der Hand (character/hand-props.ts)
    showHandProp(p, 'tablet');
  }
  let business: string | undefined;
  if (c.inBusiness && c.businessId > 0) {
    const [r] = await db().query('SELECT `name` FROM `business` WHERE `id` = ? LIMIT 1', [c.businessId]);
    if (r) business = String(r.name ?? '');
  }
  p.triggerEvent('window_show', 'Laptop', JSON.stringify(laptopApps(c, admin, business)));
  p.triggerEvent('mouse_set', true);
}

export function registerLaptopCore(): void {
  onClient('press_f3', [], async (p) => {
    const c = characterOf(p);
    if (c) await openLaptop(p, c);
  });
  onClient('press_f3_stop', [], (p) => {
    hideHandProp(p); // 13.12.2026: Tablet aus der Hand – auch ohne Animationsstopp (Tod/Fesseln/Fahrzeug)
    const c = characterOf(p);
    if (c && p.data.get('tabletAnim') && !inVehicle(p) && !c.dead && !c.cuffed && !c.policeCuffed) stopAnimation(c); // Audit 12.12.2026
    p.data.delete('tabletAnim');
  });
  onClient('laptop_getUserFractionID', [], (p) => {
    const c = characterOf(p);
    // 4. Wert (13.12.2026): FIB-Mindestrang zum Suspendieren (fib.suspendMinRank) für laptop-permissions.js – nur Anzeige, der Server prüft selbst
    // FRAKRECHTE 16.12.2026: statt der globalen Schwellen ein Wert je Betrachter (Einzelrecht/Rangrechte der Fraktion):
    // mit Recht der eigene Rang (≥ 1, die UI ersetzt 0 durch 10), ohne Recht unerreichbar – laptop-permissions.js prüft weiter "Rang >= Wert"
    if (c) p.triggerEvent('laptop_setUserFractionID', c.fractionId > 0 ? c.fractionId : -1, c.fracRank, c.fmedic, uiRankGate(c, isSuspendRank(c)), uiRankGate(c, memberRight(c, STATE_OVERVIEW_RIGHT)));
  });
  // 12.12.2026: neue App-Module hängen am Laptop-Kern (main.ts ruft registerLaptopCore auf; main.ts bleibt unverändert)
  registerLaptopMarket();
  registerSupportTickets();
  registerLaptopSocial(); // 13.12.2026: IslaPic (Tablet-App)
  registerServiceApps(); // TABLETAPPS 15.12.2026: Tablet-Apps Streifen, Einsatz, Akten (laptop/service-apps.ts)
}
