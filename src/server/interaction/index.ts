import { arg, tryParseAmount } from '../../shared/validation';
import { openOtherInventory } from '../inventory/other';
import { playAnimation, stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { applySkin, setClothes } from '../character/skin';
import { db } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { fractionBankTransaction } from '../fraction/bank';
import { openInventory } from '../inventory';
import { itemByName } from '../inventory/catalog';
import { onPressE } from '../keypress/press-e';
import { carriedBy, startCarry, stopCarryKey, stopCarryOnDeath, stopCarryOnLeave, stopCarryTarget } from './carry';
import { dutyIdJson, licensesJson, personalIdJson } from './documents';
import { pingTooHigh } from '../core/ping';
import { defineSetting } from '../core/server-settings';
import { Fraction, STATE_FRACTIONS } from '../../shared/fractions';
import { isAllowedSelf, selfBlocked } from '../core/self-target';
import { memberRight } from '../fraction/member-rights';
import { R_TATTOO_REMOVAL } from '../fraction/gameplay-rights';

/**
 * PLY-05 Teil 1 – Aktionen des X-Menüs an Personen (RemoteEvent/Menu/MenuPlayerEvent.cs, GiveMoneyEvent.cs,
 * YesNoEvent.yesNo_removeTattoo). Stabilisieren/Versorgen liegen im Todessystem (death/index.ts).
 * Später mit ihren Systemen: Schlüssel geben (VEH-05), Einladen/Ausladen RTW und Polizeiauto (VEH-01),
 * Fahrzeug-Menüs (VEH). Einsperren: fraction/prison.ts (FRA-04).
 */
const log = createLogger('interaction');
const ITEM_SACK = 203;
const TATTOO_CLINIC: Vec3 = { x: -450.6693, y: -322.2885, z: 34.910816 };
/** 13.12.2026: Preis und SAMD-Anteil der Tattooentfernung als Einstellungen (Standard wie bisher) */
const S_TATTOO_PRICE = defineSetting({ key: 'tattooRemoval.price', label: 'Tattooentfernung: Preis ($)', category: 'Aussehen', type: 'int', default: 25_000, min: 0, max: 10_000_000 });
const S_TATTOO_SHARE = defineSetting({ key: 'tattooRemoval.fractionShare', label: 'Tattooentfernung: Anteil an die SAMD-Fraktionskasse ($)', category: 'Aussehen', hint: 'fester Betrag je Behandlung; 0 = kein Anteil', type: 'int', default: 2500, min: 0, max: 10_000_000 });

/**
 * Gesamtprüfung 13.12.2026: zusätzlich dieselbe Dimension (Routing-Bucket) – Häuser/Lager nutzen dieselben Interior-
 * Koordinaten in eigenen Buckets; ohne die Prüfung ging Durchsuchen/Fesseln usw. über Dimensionsgrenzen hinweg.
 */
const near = (a: Character, b: Character, max: number) => a.player.dimension === b.player.dimension && b.player.distanceTo(a.player.position) <= max;

/* ---------- Festnehmen ---------- */
/**
 * Nur von hinten oder seitlich (Skalarprodukt ≤ 0). BUG-43: der Bestand rechnete die Blickrichtung als
 * (sin h, cos h); in GTA ist sie (−sin h, cos h) – bei Blick nach Osten oder Westen war „hinten“ vorne.
 */
export function isBehind(attacker: Vec3, target: Vec3, targetHeading: number): boolean | null {
  const dx = attacker.x - target.x;
  const dy = attacker.y - target.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.1) return null; // zu nah
  const h = (targetHeading * Math.PI) / 180;
  const dot = -Math.sin(h) * (dx / len) + Math.cos(h) * (dy / len);
  return dot <= 0;
}

export function cuff(c: Character, t: Character): void {
  const p = c.player;
  if (isAllowedSelf(c, t)) return cuffSelf(c);
  if (!near(c, t, 1.5) || t.dead) return;
  const behind = isBehind(p.position, t.player.position, t.player.heading);
  if (behind === null) return;
  if (!behind) {
    notify(p, 'red', 'Festnehmen', 'Du kannst die Person nur von hinten festnehmen oder entfesseln!');
    return;
  }
  if (t.policeCuffed || t.cuffed) {
    t.policeCuffed = false;
    t.cuffed = false;
    playAnimation(c, 'mp_arresting', 'a_uncuff', { flag: 1, duration: -1, freeze: true });
    playAnimation(t, 'mp_arresting', 'b_uncuff', { flag: 1, duration: -1, freeze: true });
    setTimeout(() => {
      stopAnimation(c);
      stopAnimation(t);
    }, 5000);
    t.player.triggerEvent('player_setCuffed', false);
    t.player.triggerEvent('player_freeze', false);
    notify(p, 'yellow', 'Festnehmen', 'Du hast die Person freigelassen!');
    notify(t.player, 'green', 'Festnehmen', 'Du wurdest freigelassen!');
    return;
  }
  const onGround = t.isRagdolled || t.smgKnockdown;
  const state = STATE_FRACTIONS.includes(c.fractionId);
  if (!state) {
    const tie = itemByName('Kabelbinder');
    if (!tie || c.inv.getItemAmount(tie.itemID) < 1) {
      notify(p, 'red', 'Festnehmen', 'Du benötigst Kabelbinder!');
      return;
    }
    c.inv.takeItem(tie.itemID, 1);
  }
  // 15.12.2026 (Betreibermeldung: Festgenommener ohne Animation): Bestand schickte Festnahme- und Gefesselt-Animation
  // im selben Moment – im FiveM-Client laden beide Dictionaries parallel, die zuletzt geladene gewinnt (oft keine
  // sichtbare Festnahme, teils gar keine Haltung). Jetzt: erst die Festnahme, nach ihrem Ende die Gefesselt-Haltung.
  const arrestMs = onGround ? 5000 : 4000;
  if (onGround) {
    // Bestand: Staat mit Flag 1 und Einfrieren, Zivil mit Flag 49 ohne
    const o = state ? { flag: 1, duration: -1, freeze: true } : { flag: 49, duration: -1, freeze: false };
    playAnimation(c, 'mp_arresting', 'arrest_on_floor_front_left_a', o);
    playAnimation(t, 'mp_arresting', 'arrest_on_floor_front_left_b', o);
  } else {
    playAnimation(c, 'mp_arrest_paired', 'cop_p2_back_right', { flag: 1, duration: -1, freeze: true });
    playAnimation(t, 'mp_arrest_paired', 'crook_p2_back_right', { flag: 1, duration: -1, freeze: true });
  }
  setTimeout(() => stopAnimation(c), arrestMs);
  setTimeout(() => {
    // Inzwischen gelöst, getrennt oder tot: keine Haltung mehr setzen
    if (!t.online || t.dead || !(t.cuffed || t.policeCuffed)) return;
    playAnimation(t, 'mp_arresting', 'idle', { flag: 1, duration: -1, freeze: true });
  }, arrestMs);
  if (state) t.policeCuffed = true;
  else t.cuffed = true;
  // SMG-Knockdown endet beim Fesseln
  if (t.smgKnockdown) {
    t.smgKnockdown = false;
    t.player.triggerEvent('player_setSmgKnockdown', false, 0);
  }
  t.player.triggerEvent('player_setCuffed', true);
  t.player.triggerEvent('player_freeze', true);
  notify(p, 'green', 'Festnehmen', 'Du hast die Person festgenommen!');
  notify(t.player, 'red', 'Festnehmen', 'Du wurdest festgenommen!');
}

/**
 * 13.12.2026 – nur Testserver (core/self-target.ts): sich selbst fesseln/entfesseln. Ohne „von hinten“ (gleiche
 * Position) und ohne Paar-Animation (beide Rollen am selben Ped). Sonst gleiche Regeln: Zivil braucht und verbraucht
 * Kabelbinder, Staat legt Handschellen an. Lösen über dasselbe X-Menü (auch gefesselt, Testserver) oder /uncuff.
 */
function cuffSelf(c: Character): void {
  const p = c.player;
  if (c.dead) return;
  if (c.policeCuffed || c.cuffed) {
    c.policeCuffed = false;
    c.cuffed = false;
    stopAnimation(c);
    p.triggerEvent('player_setCuffed', false);
    p.triggerEvent('player_freeze', false);
    notify(p, 'green', 'Festnehmen', 'Testserver: Du hast dich selbst freigelassen!');
    return;
  }
  const state = STATE_FRACTIONS.includes(c.fractionId);
  if (!state) {
    const tie = itemByName('Kabelbinder');
    if (!tie || c.inv.getItemAmount(tie.itemID) < 1) {
      notify(p, 'red', 'Festnehmen', 'Du benötigst Kabelbinder!');
      return;
    }
    c.inv.takeItem(tie.itemID, 1);
  }
  playAnimation(c, 'mp_arresting', 'idle', { flag: 1, duration: -1, freeze: true });
  if (state) c.policeCuffed = true;
  else c.cuffed = true;
  if (c.smgKnockdown) {
    c.smgKnockdown = false;
    p.triggerEvent('player_setSmgKnockdown', false, 0);
  }
  p.triggerEvent('player_setCuffed', true);
  p.triggerEvent('player_freeze', true);
  notify(p, 'yellow', 'Festnehmen', 'Testserver: Du hast dich selbst gefesselt (lösen: X-Menü → Festnehmen oder /uncuff).');
}

/* ---------- Ausweise ---------- */
export function showPersonalId(c: Character, t: Character): void {
  if (!near(c, t, 2)) return;
  if (STATE_FRACTIONS.includes(c.fractionId) && c.duty) t.player.triggerEvent('hud_show', 'DutyID', dutyIdJson(c));
  else t.player.triggerEvent('hud_show', 'PersonalID', personalIdJson(c, t !== c));
}
export function showLicense(c: Character, t: Character): void {
  if (near(c, t, 2)) t.player.triggerEvent('hud_show', 'Licenses', licensesJson(c));
}

/* ---------- Geld geben ---------- */
export function openGiveMoney(c: Character, t: Character): void {
  if (!near(c, t, 2)) return;
  expectCallback(c.player, 'giveMoney_sendMoney', 5 * 60_000);
  c.player.triggerEvent('hud_show', 'GiveMoney', t.accountId);
  c.player.triggerEvent('mouse_set', true);
}

/** GiveMoneyEvent.giveMoney_sendMoney – SEC-36: nur positive Beträge (Bestand nahm negative an = Geld vom anderen nehmen) */
export function giveMoney(c: Character, t: Character | undefined, money: number): void {
  const p = c.player;
  if (!t || !near(c, t, 3)) {
    notify(p, 'red', 'Geld', 'Es ist niemand in deiner Nähe!');
    return;
  }
  const amount = tryParseAmount(money);
  if (amount === null) return;
  if (c.moneyHand - amount < 0) {
    notify(p, 'red', 'Geld', 'Du hast nicht genug Geld mit!');
    return;
  }
  c.handTransaction(`Geld an ${t.firstname} ${t.lastname}(${t.player.accountName ?? ''}) gegeben!`, -amount);
  t.handTransaction(`Geld von ${c.firstname} ${c.lastname}(${p.accountName ?? ''}) bekommen!`, amount);
  notify(p, 'green', 'Geld', `Du hast ${amount}$ weggegeben!`);
  notify(t.player, 'green', 'Geld', `Du hast ${amount}$ erhalten!`);
}

/* ---------- Durchsuchen / Gegenstand geben ---------- */
/**
 * SEARCH10 15.12.2026 (Betreiber: „über X-Menü durchsuchen soll eine Progressbar 10 s auslösen und dabei eine Animation
 * spielen“): Durchsuchen dauert SEARCH_MS mit Abtast-Animation und Fortschrittsbalken; danach wird erneut geprüft
 * (Person noch gefesselt/tot und in Reichweite, Durchsuchender nicht tot/gefesselt, kein anderer Vorgang dazwischen) –
 * erst dann öffnet sich das Inventar.
 */
export const SEARCH_MS = 10_000;
export const SEARCH_ANIM = { dict: 'anim@gangops@facility@servers@bodysearch@', name: 'player_search' } as const;
const searchAllowed = (c: Character, t: Character) => (t.cuffed || t.policeCuffed || t.dead || isAllowedSelf(c, t)) && near(c, t, 2);

export async function searchPerson(c: Character, t: Character): Promise<void> {
  // Testserver: sich selbst durchsuchen ohne Fesseln (gefesselt kann man niemanden durchsuchen)
  if (!searchAllowed(c, t)) return;
  if (c.itemUse || c.animation) {
    notify(c.player, 'red', 'Durchsuchen', 'Du bist gerade beschäftigt.');
    return;
  }
  c.task += 1;
  const task = c.task;
  playAnimation(c, SEARCH_ANIM.dict, SEARCH_ANIM.name, { flag: 1, duration: SEARCH_MS, freeze: true, progressbar: true });
  c.itemUse = true;
  setTimeout(() => {
    void finishSearch(c, t, task);
  }, SEARCH_MS);
}

async function finishSearch(c: Character, t: Character, task: number): Promise<void> {
  if (c.task !== task || !c.online || !c.loaded) return;
  c.itemUse = false;
  if (c.dead || c.cuffed || c.policeCuffed || !t.online || !t.loaded || !searchAllowed(c, t)) {
    stopAnimation(c);
    notify(c.player, 'red', 'Durchsuchen', 'Das Durchsuchen wurde abgebrochen.');
    return;
  }
  for (const name of t.weapons.active.keys()) notify(c.player, 'brown', 'Waffe', `${name} gefunden!`, 15);
  await openOtherInventory(c, t);
}
export async function openGiveItem(c: Character, t: Character): Promise<void> {
  if (near(c, t, 2)) await openInventory(c.player, c, true, t.accountId, true);
}

/* ---------- Sack über den Kopf (Item 203) ---------- */
export function bagOnHead(c: Character, t: Character): void {
  if (!near(c, t, 2)) return;
  // Menüpunkt gibt es im Bestand nur für Zivilisten und Gruppierungen (Fraktion 0 oder ab 11) – jetzt auch serverseitig
  if (c.fractionId !== 0 && c.fractionId < 11) return;
  if (t.sack) {
    t.sack = false;
    setClothes(t.player, 1, 0, 0);
    t.player.triggerEvent('hud_close', 'Blackout');
  } else if (c.inv.getItemAmount(ITEM_SACK) > 0) {
    t.sack = true;
    setClothes(t.player, 1, 69, 0);
    c.inv.takeItem(ITEM_SACK, 1);
    t.player.triggerEvent('hud_show', 'Blackout');
  }
}

/* ---------- Tattooentfernung (SAMD ab Rang 3, an der Klinik) ---------- */
export function offerTattooRemoval(c: Character, t: Character): void {
  // FRAKRECHTE 16.12.2026: Rang 3 → Recht „Tattooentfernung anbieten“ (Vorgabe Rang 3)
  if (c.fractionId !== Fraction.SAMD || !memberRight(c, R_TATTOO_REMOVAL) || !near(c, t, 2)) return;
  if (c.player.distanceTo(TATTOO_CLINIC) > 3.5) return; // Bestand prüfte die Klinik nur im Client-Menü
  expectCallback(t.player, 'yesNo_removeTattoo', 5 * 60_000);
  t.player.triggerEvent('hud_show', 'YesNo', JSON.stringify({ title: 'Tattooentfernung', text: `Sollen alle Tattoos entfernt werden? Kosten: ${S_TATTOO_PRICE.get().toLocaleString('de-DE')}$`, function: 'yesNo_removeTattoo', id: -1 }));
}

export async function removeTattoos(c: Character): Promise<void> {
  const p = c.player;
  const price = S_TATTOO_PRICE.get();
  const share = S_TATTOO_SHARE.get();
  if (c.moneyHand - price < 0) {
    notify(p, 'red', 'Tattooentfernung', 'Du hast nicht genug Geld für die Behandlung!');
    return;
  }
  c.handTransaction('Tattooentfernung', -price);
  notify(p, 'green', 'Tattooentfernung', 'Deine Tattoos wurden entfernt!');
  if (share > 0) await fractionBankTransaction(1, share).catch((e) => log.error('Anteil Tattooentfernung nicht gebucht', e));
  await db().execute('DELETE FROM `character_decorations` WHERE `character_id` = ?', [c.characterId]);
  c.skin.deco.length = 0;
  applySkin(p, c);
}

/* ---------- Registrierung ---------- */
/** Audit 12.12.2026: Tote, Verletzte und Gefesselte können niemanden fesseln, durchsuchen oder tragen */
const actorBlocked = (c: Character) => c.dead || c.cuffed || c.policeCuffed;

function onTarget(name: string, fn: (c: Character, t: Character) => void | Promise<void>): void {
  onClient(name, [arg.int()] as const, (p: IvPlayer, accId) => {
    const c = characterOf(p);
    const t = characters.get(accId);
    if (!c || !t || selfBlocked(c, t)) return;
    // Testserver: wer sich selbst gefesselt hat, darf sich über „Festnehmen“ wieder lösen
    const selfRelease = name === 'menu_ped_cuff' && isAllowedSelf(c, t) && !c.dead;
    if (actorBlocked(c) && name !== 'menu_ped_stop_carry' && !selfRelease) return;
    return fn(c, t);
  });
}

export function registerInteraction(): void {
  onTarget('menu_ped_cuff', cuff);
  onTarget('menu_ped_showPersonalID', showPersonalId);
  onTarget('menu_ped_showLicense', showLicense);
  onTarget('menu_ped_giveMoney', openGiveMoney);
  onTarget('menu_ped_searchPerson', searchPerson);
  onTarget('menu_ped_giveItem', openGiveItem);
  onTarget('menu_ped_put_bag_on_head', bagOnHead);
  onTarget('menu_ped_tattoo', offerTattooRemoval);
  onTarget('menu_ped_stop_carry', stopCarryTarget);
  onClient('menu_ped_carry', [arg.int()] as const, (p, accId) => {
    const c = characterOf(p);
    if (!c) return;
    if (accId <= 0) {
      notify(p, 'red', 'Tragen', 'Ungültiger Spieler!');
      return;
    }
    const t = characters.get(accId);
    // Tragen bleibt auch auf dem Testserver nur an anderen (ein Ped kann nicht an sich selbst hängen)
    if (t === c || actorBlocked(c)) return;
    startCarry(c, t);
  });
  onClient('menu_ped_stop_carry_key', [], (p) => {
    const c = characterOf(p);
    if (c) stopCarryKey(c);
  });
  onClient('carry_forceStop', [], (p) => {
    const c = characterOf(p);
    if (c) stopCarryKey(c);
  });

  onClient(
    'giveMoney_sendMoney',
    [arg.num(), arg.int()] as const,
    (p, money, accId) => {
      if (pingTooHigh(p)) return;
      const c = characterOf(p);
      if (c) giveMoney(c, characters.get(accId), money);
    },
    { requireExpectation: true },
  );
  onClient(
    'yesNo_removeTattoo',
    [arg.int(), arg.int()] as const,
    async (p, _id, state) => {
      const c = characterOf(p);
      if (c && state === 1) await removeTattoos(c);
    },
    { requireExpectation: true },
  );

  // Bestand: der Client meldet, ob er gerade am Boden liegt (Animation beim Festnehmen)
  onClient('player_updateRagdollStatus', [arg.bool()] as const, (p, ragdoll) => {
    const c = characterOf(p);
    if (c) c.isRagdolled = ragdoll;
  });

  // E: wer jemanden trägt, setzt ihn zuerst ab (PressEEvent, vor allen anderen E-Aktionen)
  onPressE('carry', (_p, c) => carriedBy(c.accountId) !== undefined && stopCarryKey(c), true);
  hooks.characterDied.add('carry', (p) => {
    const c = characterOf(p);
    if (c) stopCarryOnDeath(c);
  });
  hooks.playerLeaving.add('carry', (p) => {
    const c = characterOf(p);
    if (c) stopCarryOnLeave(c);
  });
}
