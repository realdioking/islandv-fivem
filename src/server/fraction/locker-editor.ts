import { actorLabel, asActor, canActor, logActor, type AdminActor } from '../admin/actor';
import { defineSettingToolProvider, type SettingTool, type ToolAction, type ToolResult } from '../admin/settings-tools';
import { command } from '../chat/registry';
import { db } from '../core/db';
import { notify } from '../core/notify';
import { defineRights } from '../core/rights';
import { allItems, itemDef } from '../inventory/catalog';
import { allFractions, fractionById, type Fraction, type FractionWeapon } from './core';
import { CATEGORY_LABELS, lockerCategory, lockerCheckLabel as baseCheckLabel } from './locker-rules';
import { unitOf } from './special-unit';

/**
 * Bezeichnung des Hakens im Editor: Staatsfraktion → Spezialdienst ihrer Sondereinheit (Betreiber 19.12.2026: „PD …
 * Carbine R0 mit Haken → im SWAT-Dienst ausrüsten, FIB … Specialcarbine → HRT im Dienst“), Bad-Fraktion →
 * Waffenfrak-Prüfung, sonst null (kein Haken).
 */
export function lockerCheckLabel(fractionId: number): string | null {
  const base = baseCheckLabel(fractionId);
  if (base !== 'Nur im Spezialdienst') return base;
  const unit = unitOf(fractionId)?.unit;
  return unit ? `Nur im ${unit}-Dienst` : base;
}
const isSpecialDutyCheck = (fractionId: number): boolean => baseCheckLabel(fractionId) === 'Nur im Spezialdienst';

/**
 * WAFFEN2 19.12.2026 (Betreiber: „über /settings die ausrüstungsschränke der fraktionen anpassen können so das es auch live
 * umgesetzt wird also items hinzufügen, entfernen, in welche kategorie es soll oder wenn wir ItemType haben soll es
 * automatisch anhanddessen passieren“ + Haken „ob diese waffe für diese prüfung gilt“).
 *
 * /settings → „Ausrüstungsschrank“: je Fraktion ein Werkzeug (Liste der Einträge + „Item hinzufügen“). Jede Aktion ist
 * eine Vorlage für /schrank (gleiche Prüfung ingame, im Chat und im Web-ACP). Änderungen gelten sofort (Speicher + DB).
 * Kategorie kommt aus dem ItemType (locker-rules.ts). Haken: bei Bad-Fraktionen (11–30) Waffenfraktions-Prüfung, bei
 * Staatsfraktionen (1–10) „nur im Spezialdienst“ (19.12.2026), Waffenfraktionen ohne Haken.
 *
 * /schrank add <Fraktion> <ItemID> <Rang> <Preis> <alle|gtf|medic> <ja|nein>
 * /schrank bearbeiten <EintragID> <Rang> <Preis>
 * /schrank haken <EintragID> <ja|nein>
 * /schrank remove <EintragID>
 */
export const LOCKER_RIGHTS = defineRights('Ausrüstungsschrank', {
  manage: { key: 'fraction.lockerManage', label: '/schrank – Ausrüstungsschränke der Fraktionen bearbeiten', minRank: 7 },
});
export const LOCKER_CATEGORY = 'Ausrüstungsschrank';
const MAX_RANK = 20;
const MAX_PRICE = 10_000_000;
const SPECIAL = ['alle', 'gtf', 'medic'] as const;

const ok = (text: string): ToolResult => ({ ok: true, text });
const fail = (text: string): ToolResult => ({ ok: false, text });
const int = (s: string | undefined, min: number, max: number): number | null => (s !== undefined && /^\d{1,9}$/.test(s) && Number(s) >= min && Number(s) <= max ? Number(s) : null);
const yesNo = (s: string | undefined): boolean | null => (s === 'ja' ? true : s === 'nein' ? false : null);

/** Eintrag samt Fraktion über die ID */
function findEntry(id: number): { f: Fraction; w: FractionWeapon } | null {
  for (const f of allFractions()) {
    const w = f.weapons.find((x) => x.id === id);
    if (w) return { f, w };
  }
  return null;
}

export function entryLabel(w: FractionWeapon, fractionId: number): string {
  const item = w.itemID >= 0 ? itemDef(w.itemID) : undefined;
  if (!item) return `#${w.id} alt, ohne Item: ${w.title || w.function} (wird nicht angezeigt)`;
  const cat = CATEGORY_LABELS[lockerCategory(w.itemID) ?? 0];
  const special = w.isgtf ? ' · GTF' : w.isfmedic ? ' · Feldmedic' : '';
  const price = w.price > 0 ? ` · ${w.price} $` : ' · kostenlos';
  return `#${w.id} [${cat}] R${w.rank} ${item.name}${price}${special}${w.wfCheck ? ` · ✓ ${lockerCheckLabel(fractionId) ?? 'Haken'}` : ''}`;
}

export async function lockerCommand(a: AdminActor, words: readonly string[]): Promise<ToolResult> {
  if (!canActor(a, LOCKER_RIGHTS.manage)) return fail('Deine Rechte reichen hierfür nicht aus.');
  const [, action = '', ...rest] = words.map((w) => w.toLowerCase());
  if (action === 'add') {
    const fid = int(rest[0], 1, 999);
    const itemId = int(rest[1], 1, 999_999);
    const rank = int(rest[2], 0, MAX_RANK);
    const price = int(rest[3], 0, MAX_PRICE);
    const special = (SPECIAL as readonly string[]).includes(rest[4] ?? '') ? rest[4]! : null;
    const check = yesNo(rest[5] ?? 'nein');
    if (fid === null || itemId === null || rank === null || price === null || special === null || check === null) return fail('/schrank add <Fraktion> <ItemID> <Rang> <Preis> <alle|gtf|medic> <ja|nein>');
    const f = fractionById(fid);
    if (!f) return fail('Diese Fraktion gibt es nicht.');
    const item = itemDef(itemId);
    if (!item) return fail('Dieses Item gibt es nicht.');
    const wfCheck = check && lockerCheckLabel(fid) !== null;
    const isgtf = special === 'gtf';
    const isfmedic = special === 'medic';
    const cat = lockerCategory(itemId) ?? 0;
    // `type` bleibt nur zur Information gefüllt – maßgeblich ist der ItemType (locker-rules.ts)
    const r = await db().execute(
      'INSERT INTO `fraction_weapon` (`fractionID`, `title`, `description`, `function`, `fractionRank`, `isgtf`, `isfmedic`, `type`, `itemID`, `price`, `wf_check`) VALUES (?, ?, \'\', \'\', ?, ?, ?, ?, ?, ?, ?)',
      [fid, item.name.slice(0, 64), rank, isgtf ? 1 : 0, isfmedic ? 1 : 0, cat > 2 ? 0 : cat, itemId, price, wfCheck ? 1 : 0],
    );
    const w: FractionWeapon = { id: r.insertId, title: item.name, function: '', description: '', rank, isgtf, isfmedic, type: cat > 2 ? 0 : cat, itemID: itemId, price, wfCheck };
    f.weapons.push(w);
    logActor(a, 'Ausrüstungsschrank', `${actorLabel(a)} hat ${f.name} ${entryLabel(w, f.id)} hinzugefügt`, true);
    return ok(`${f.name}: ${item.name} hinzugefügt (${CATEGORY_LABELS[cat]}).`);
  }
  const id = int(rest[0], 1, 999_999_999);
  const found = id === null ? null : findEntry(id);
  if (!found) return fail(action === 'add' || ['bearbeiten', 'haken', 'remove'].includes(action) ? 'Diesen Eintrag gibt es nicht.' : '/schrank add | bearbeiten | haken | remove');
  const { f, w } = found;
  if (action === 'bearbeiten') {
    const rank = int(rest[1], 0, MAX_RANK);
    const price = int(rest[2], 0, MAX_PRICE);
    if (rank === null || price === null) return fail('/schrank bearbeiten <EintragID> <Rang> <Preis>');
    await db().execute('UPDATE `fraction_weapon` SET `fractionRank` = ?, `price` = ? WHERE `id` = ?', [rank, price, w.id]);
    w.rank = rank;
    w.price = price;
    logActor(a, 'Ausrüstungsschrank', `${actorLabel(a)} hat bei ${f.name} ${entryLabel(w, f.id)} geändert`, true);
    return ok(`${f.name}: Eintrag #${w.id} geändert.`);
  }
  if (action === 'haken') {
    const check = yesNo(rest[1]);
    if (check === null) return fail('/schrank haken <EintragID> <ja|nein>');
    const what = lockerCheckLabel(f.id);
    if (check && what === null) return fail('Den Haken gibt es nur bei Staatsfraktionen (1–10, nur im Spezialdienst) und Bad-Fraktionen (11–30, Waffenfrak-Prüfung).');
    await db().execute('UPDATE `fraction_weapon` SET `wf_check` = ? WHERE `id` = ?', [check ? 1 : 0, w.id]);
    w.wfCheck = check;
    logActor(a, 'Ausrüstungsschrank', `${actorLabel(a)} hat bei ${f.name} ${entryLabel(w, f.id)} den Haken „${what ?? 'Haken'}“ ${check ? 'gesetzt' : 'entfernt'}`, true);
    return ok(`${f.name}: „${what ?? 'Haken'}“ für #${w.id} ${check ? 'an' : 'aus'}.`);
  }
  if (action === 'remove') {
    await db().execute('DELETE FROM `fraction_weapon` WHERE `id` = ?', [w.id]);
    f.weapons.splice(f.weapons.indexOf(w), 1);
    logActor(a, 'Ausrüstungsschrank', `${actorLabel(a)} hat bei ${f.name} ${entryLabel(w, f.id)} entfernt`, true);
    return ok(`${f.name}: Eintrag #${w.id} entfernt.`);
  }
  return fail('/schrank add | bearbeiten | haken | remove');
}

/** Auswahlliste aller Items, nach Kategorie und Name (Kategorie folgt dem ItemType) */
function itemChoices(): [string, string][] {
  return [...allItems()]
    .map((i) => ({ i, cat: lockerCategory(i.itemID) ?? 0 }))
    .sort((x, y) => x.cat - y.cat || x.i.name.localeCompare(y.i.name, 'de'))
    .map(({ i, cat }) => [String(i.itemID), `${CATEGORY_LABELS[cat]}: ${i.name} (#${i.itemID})`]);
}

function lockerTool(f: Fraction): SettingTool {
  const what = lockerCheckLabel(f.id);
  const bad = what !== null; // Haken möglich (Staat: Spezialdienst, Bad-Fraktion: Waffenfrak-Prüfung)
  const state = isSpecialDutyCheck(f.id);
  const addFields: ToolAction['fields'] = [
    { name: 'item', label: 'Item', type: 'choice', choices: itemChoices() },
    { name: 'rang', label: 'Ab Rang', type: 'int', min: 0, max: MAX_RANK },
    { name: 'preis', label: 'Preis ($, 0 = kostenlos)', type: 'int', min: 0, max: MAX_PRICE },
    { name: 'spezial', label: 'Nur für', type: 'choice', choices: [['alle', 'alle Mitglieder'], ['gtf', 'GTF im Spezialdienst'], ['medic', 'Feldmedics']] },
    ...(bad
      ? [
          state
            ? { name: 'haken', label: what!, type: 'choice' as const, choices: [['nein', 'Nein – im normalen Dienst'], ['ja', `Ja – ${what!.replace('Nur im ', 'nur im ')}`]] as [string, string][] }
            : { name: 'haken', label: 'Gilt für die Waffenfraktions-Prüfung', type: 'choice' as const, choices: [['nein', 'Nein – immer kaufbar'], ['ja', 'Ja – nur ohne Waffenfraktion']] as [string, string][] },
        ]
      : []),
  ];
  return {
    key: `locker.${f.id}`,
    category: LOCKER_CATEGORY,
    label: `${f.name} (ID ${f.id})`,
    hint:
      'Kategorie (Items, Waffen, Munition, Aufsätze) ergibt sich aus dem Item-Typ. Änderungen gelten sofort.' +
      (state
        ? ` Haken „${what}“: Eintrag nur im Spezialdienst sichtbar und ausrüstbar (z. B. Carbine ab Rang 0 nur für den Spezialdienst).`
        : bad
          ? ' Haken „Waffenfrak-Prüfung“: Eintrag nur sichtbar, solange niemand Mitglied einer Waffenfraktion (31–50) ist.'
          : ''),
    actions: () => [{ id: 'add', label: 'Item hinzufügen', command: `/schrank add ${f.id} {item} {rang} {preis} {spezial} ${bad ? '{haken}' : 'nein'}`, fields: addFields }],
    rows: () =>
      [...f.weapons]
        .sort((x, y) => (lockerCategory(x.itemID) ?? 9) - (lockerCategory(y.itemID) ?? 9) || x.rank - y.rank || x.id - y.id)
        .map((w) => ({
          label: entryLabel(w, f.id),
          actions: [
            ...(itemDef(w.itemID)
              ? [
                  {
                    id: `edit-${w.id}`,
                    label: 'Rang/Preis',
                    command: `/schrank bearbeiten ${w.id} {rang} {preis}`,
                    fields: [
                      { name: 'rang', label: 'Ab Rang', type: 'int' as const, min: 0, max: MAX_RANK },
                      { name: 'preis', label: 'Preis ($)', type: 'int' as const, min: 0, max: MAX_PRICE },
                    ],
                  },
                ]
              : []),
            ...(bad && itemDef(w.itemID) ? [{ id: `check-${w.id}`, label: state ? (w.wfCheck ? 'Spezialdienst aus' : 'Spezialdienst an') : w.wfCheck ? 'Prüfung aus' : 'Prüfung an', command: `/schrank haken ${w.id} ${w.wfCheck ? 'nein' : 'ja'}` }] : []),
            { id: `del-${w.id}`, label: 'Entfernen', command: `/schrank remove ${w.id}`, confirm: `Eintrag #${w.id} wirklich entfernen?`, danger: true },
          ],
        })),
    run: (a, words) => lockerCommand(a, words),
  };
}

export function registerLockerEditor(): void {
  defineSettingToolProvider(() => [...allFractions()].sort((x, y) => x.id - y.id).map(lockerTool));
  command('/schrank', async ({ p, words }) => {
    const r = await lockerCommand(asActor(p), words);
    notify(p, r.ok ? 'green' : 'red', 'Ausrüstungsschrank', r.text);
  });
}
