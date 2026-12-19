import { addHeatFor, HEAT } from './heat';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import { characterOf, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { onPressE } from '../keypress/press-e';
import { defineSetting } from '../core/server-settings';
import { quickOverride } from '../core/tuning';
import { defineFractionRight, memberRight, type MemberRight } from './member-rights';
import { R_WEAPON_CRAFT } from './gameplay-rights';
import { isWeaponFraction, isWeaponGang } from '../../shared/fractions';
import { ATTACHMENTS, attachmentItemId } from '../../shared/weapon-attachments';

/**
 * Waffen- und Munitionsherstellung der Waffenfraktionen (31–50; bis 19.12.2026 31–40) an der Werkbank – Original:
 * RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs, NativeUICreateGunEvent.cs, Objects/NativeUI.cs ("W"),
 * PressEEvent.cs:1290, Fraction.createGun/createAmmunation, CharacterHandler (isWeaponBuildAllowed,
 * isWeaponAmmunationBuildAllowed, addWeapon/addAmmo, loadActivity, loadCreated*).
 *
 * Preise, Ränge, Dauer, Materialien, Grenzen und Meldungstexte 1:1. Abweichungen (SEC-91, BUG-133):
 * - Die Herstellungs-Events prüften im Bestand weder Fraktion, Rang, Tageslimit, volle Maschine noch den Ort –
 *   nur das Menü blendete sie aus. Jetzt prüft jeder Auftrag serverseitig alles, was das Menü prüft, plus Nähe.
 * - Abholung war vor Fertigstellung möglich (nur das Menü zeigte „in der Fabrikation“) – jetzt Zeitprüfung.
 * - Waffen-Abholung legte die Waffe doppelt ab, wenn Taschen und Rucksack Platz hatten (Duplikat); Munition
 *   prüfte den Rucksack, legte aber in die Taschen. Jetzt genau einmal: Taschen, sonst Rucksack.
 * - Abholung löscht den Auftrag zuerst atomar (DELETE … AND charID), erst danach gibt es das Item (kein
 *   doppeltes Abholen bei schnellen Klicks).
 * - log_weaponcreated/log_weaponammunationcreated haben keinen eindeutigen Schlüssel: ON DUPLICATE KEY griff nie,
 *   jede Herstellung legte eine Zeile mit amount=1 an und das Laden las nur eine davon (Tageszähler nach
 *   Neuverbindung = 1). Das Laden summiert jetzt alle Zeilen des Tages; Schreiben unverändert.
 * - log_activity wurde im Port beim Login nicht geladen (Tagesaktivität begann nach jedem Login bei 0).
 */
const log = createLogger('weapon-crafting');

export const BENCH: Vec3 = { x: -2337.4968, y: 1336.4644, z: 201.99991 };
const OPEN_RANGE = 1.5;
/** Spielraum für Menü-Aktionen nach dem Öffnen */
const ACTION_RANGE = 4;

interface Order {
  id: number;
  gunname: string;
  date: Date;
}
interface CraftState {
  guns: Order[];
  mags: Order[];
  activity: number;
  createdWeapon: number;
  createdAmmo: number;
}
const state = new Map<number, CraftState>();
const stateOf = (c: Character): CraftState => {
  let s = state.get(c.characterId);
  if (!s) {
    s = { guns: [], mags: [], activity: 0, createdWeapon: 0, createdAmmo: 0 };
    state.set(c.characterId, s);
  }
  s.activity = c.activity;
  return s;
};

interface GunRecipe {
  event: string;
  title: string;
  description: string;
  gunname: string;
  rank: number;
  price: number;
  hours: number;
  /** Transaktionstitel wörtlich aus dem Bestand */
  txTitle: string;
  needs: [number, number][];
  missing: string;
}
const parts = (n: string) => ({ needs: [[192, 1]] as [number, number][], missing: 'Benötigt: 1x Waffenteile!', txTitle: `Waffenherstellung ${n}` });
export const GUNS: GunRecipe[] = [
  { event: 'nativeUI_creategun_minismg', title: 'Mini SMG', description: 'Minismg herstellen', gunname: 'Minismg', rank: 2, price: 46000, hours: 3, ...parts('Minismg: 46000$') },
  { event: 'nativeUI_creategun_microsmg', title: 'Micro SMG', description: 'Maschienenpistole herstellen', gunname: 'Microsmg', rank: 2, price: 46000, hours: 3, ...parts('Micro SMG: 46000$') },
  { event: 'nativeUI_creategun_pdw', title: 'PDW', description: 'PDW herstellen', gunname: 'Combatpdw', rank: 3, price: 59150, hours: 4, ...parts('Combatpdw: 59150$') },
  { event: 'nativeUI_creategun_assaultrifle', title: 'Assault Rifle', description: 'Assault Rifle herstellen', gunname: 'Assaultrifle', rank: 3, price: 68500, hours: 5, ...parts('Assaultrifle: 68500$') },
  { event: 'nativeUI_creategun_pumpshotgun', title: 'Pump Shotgun', description: 'Pump Shotgun herstellen', gunname: 'Pumpshotgun', rank: 4, price: 62000, hours: 4, ...parts('Pumpshotgun: 62000$') },
  { event: 'nativeUI_creategun_gusenberg', title: 'Gusenberg', description: 'Gusenberg herstellen', gunname: 'Gusenberg', rank: 4, price: 70000, hours: 5, ...parts('Gusenberg: 70000$') },
  { event: 'nativeUI_creategun_advancedrifle', title: 'Advanced Rifle', description: 'Advanced Rifle herstellen', gunname: 'Advancedrifle', rank: 5, price: 73500, hours: 6, ...parts('Advancedrifle: 73500$') },
  { event: 'nativeUI_creategun_compactrifle', title: 'Compact Rifle', description: 'Compact Rifle herstellen', gunname: 'Compactrifle', rank: 7, price: 67000, hours: 5, ...parts('Compact Rifle : 67000$') },
  {
    event: 'nativeUI_creategun_assaultrifle_mk2',
    title: 'Assault Rifle MK2',
    description: 'Assault Rifle MK2 herstellen',
    gunname: 'Assaultrifle_mk2',
    rank: 11,
    price: 100500,
    hours: 9,
    needs: [
      [192, 1],
      [28, 3],
    ],
    missing: 'Benötigt: 1x Waffenteile und 3x Stahl!',
    txTitle: 'Waffenherstellung Assault Rifle MK2: 100500$',
  },
  { event: 'nativeUI_creategun_revolver', title: 'Revolver', description: 'Revolver herstellen', gunname: 'Revolver', rank: 11, price: 82500, hours: 20, ...parts('Revolver: 82500$') },
];
const powder = (iron: number) => ({
  needs: [
    [29, iron],
    [40, 3],
  ] as [number, number][],
  missing: `Benötigt: ${iron}x Eisen 3x Schwarzpulver!`,
});
export const MAGS: GunRecipe[] = [
  { event: 'nativeUI_creategun_minismg_mag', title: 'Mini SMG Magazin', description: 'Minismg Magazin herstellen', gunname: 'Minismg', rank: 2, price: 3500, hours: 4, txTitle: 'Herstellung Minismg Magazin: ', ...powder(1) },
  { event: 'nativeUI_creategun_microsmg_mag', title: 'Micro SMG Magazin', description: 'Maschienenpistolen Magazin herstellen', gunname: 'Microsmg', rank: 2, price: 3500, hours: 4, txTitle: 'Herstellung Micro SMG Magazin: ', ...powder(1) },
  { event: 'nativeUI_creategun_pdw_mag', title: 'PDW Magazin', description: 'PDW Magazin herstellen', gunname: 'Combatpdw', rank: 3, price: 4500, hours: 4, txTitle: 'Herstellung Combatpdw Magazin: ', ...powder(1) },
  { event: 'nativeUI_creategun_assaultrifle_mag', title: 'Assault Rifle Magazin', description: 'Assault Rifle Magazin herstellen', gunname: 'Assaultrifle', rank: 3, price: 4700, hours: 4, txTitle: 'Herstellung Assaultrifle Magazin: ', ...powder(1) },
  { event: 'nativeUI_creategun_pumpshotgun_mag', title: 'Pump Shotgun Magazin', description: 'Pump Shotgun Magazin herstellen', gunname: 'Pumpshotgun', rank: 4, price: 3950, hours: 4, txTitle: 'Herstellung Pumpshotgun Magazin: ', ...powder(1) },
  { event: 'nativeUI_creategun_gusenberg_mag', title: 'Gusenberg Magazin', description: 'Gusenberg Magazin herstellen', gunname: 'Gusenberg', rank: 4, price: 5000, hours: 4, txTitle: 'Herstellung Gusenberg Magazin: ', ...powder(1) },
  { event: 'nativeUI_creategun_advancedrifle_mag', title: 'Advanced Rifle Magazin', description: 'Advanced Rifle Magazin herstellen', gunname: 'Advancedrifle', rank: 5, price: 5000, hours: 4, txTitle: 'Herstellung Advancedrifle Magazin: ', ...powder(1) },
  // Titel „Compact Rifle“ ohne „Magazin“ wie im Bestand
  { event: 'nativeUI_creategun_compactrifle_mag', title: 'Compact Rifle', description: 'Compact Rifle Magazin herstellen', gunname: 'Compactrifle', rank: 7, price: 4500, hours: 4, txTitle: 'Herstellung Compact Rifle Magazin: ', ...powder(3) },
  { event: 'nativeUI_creategun_assaultrifle_mk2_mag', title: 'Assault Rifle MK2 Magazin', description: 'Assault Rifle MK2 Magazin herstellen', gunname: 'Assaultrifle_mk2', rank: 11, price: 8000, hours: 4, txTitle: 'Herstellung Assault Rifle MK2 Magazin: ', ...powder(3) },
  { event: 'nativeUI_creategun_revolver_mag', title: 'Revolver Magazin', description: 'Revolver Magazin herstellen', gunname: 'Revolver', rank: 11, price: 12000, hours: 6, txTitle: 'Herstellung Revolver Magazin: ', ...powder(1) },
];

/**
 * WAFFEN2 19.12.2026 (Betreiber: „das die waffenfraktionen auch aufsätze herstellen können“): Aufsätze (shared/
 * weapon-attachments.ts) laufen über die Munitionsmaschine – gleiche Auftragsliste (createammu, Kennung „Aufsatz_<Art>“),
 * gleiche Maschinengrenze und Tageszählung wie Magazine. Material: 2x Eisen + 1x Stahl. Ein Recht für alle Aufsätze.
 */
export const ATT_PREFIX = 'Aufsatz_';
const ATT_DEFAULTS: Readonly<Record<string, [price: number, hours: number]>> = { supp: [18000, 4], flsh: [5000, 2], scope: [14000, 3], grip: [7000, 2], clip: [11000, 3] };
export const ATTACHMENT_RECIPES: GunRecipe[] = ATTACHMENTS.map((d) => ({
  event: `nativeUI_creategun_att_${d.kind}`,
  title: d.label,
  description: `${d.label} herstellen`,
  gunname: `${ATT_PREFIX}${d.kind}`,
  rank: 3,
  price: ATT_DEFAULTS[d.kind]![0],
  hours: ATT_DEFAULTS[d.kind]![1],
  txTitle: `Herstellung ${d.label}: `,
  needs: [
    [29, 2],
    [28, 1],
  ],
  missing: 'Benötigt: 2x Eisen und 1x Stahl!',
}));
/** Anzeigename eines Auftrags der Munitionsmaschine (Magazin oder Aufsatz) */
const magLabel = (gunname: string): string => ATTACHMENT_RECIPES.find((r) => r.gunname === gunname)?.title ?? `${gunname} Magazin`;
const isAttachmentOrder = (gunname: string): boolean => gunname.startsWith(ATT_PREFIX);

/**
 * FRAKRECHTE 16.12.2026 (Betreiber: „Ja, je Waffe“): ein Recht je Waffe (gilt für Waffe und zugehöriges Magazin, die im
 * Bestand denselben Mindestrang haben). Vorgabe = bisheriger Rang des Rezepts; zusätzlich braucht es weiterhin das
 * Grundrecht „Werkbank“ (R_WEAPON_CRAFT). Schlüssel craft<Waffenname> (≤ 32 Zeichen).
 */
const R_CRAFT_ATTACHMENTS = defineFractionRight({ key: 'craftAttachments', label: 'Werkbank: Waffenaufsätze', group: 'Kriminalität', fractions: isWeaponGang, minRank: 3 });
export const RECIPE_RIGHTS: ReadonlyMap<string, MemberRight> = new Map([
  ...GUNS.map((g): [string, MemberRight] => [
    g.gunname,
    defineFractionRight({ key: `craft${g.gunname}`, label: `Werkbank: ${g.title} (Waffe + Magazin)`, group: 'Kriminalität', fractions: isWeaponGang, minRank: g.rank }),
  ]),
  ...ATTACHMENT_RECIPES.map((r): [string, MemberRight] => [r.gunname, R_CRAFT_ATTACHMENTS]),
]);
/** Darf der Charakter dieses Rezept herstellen? (Recht der Waffe; ohne Eintrag wie bisher der Rang des Rezepts) */
export const mayCraftRecipe = (c: Character, recipe: GunRecipe): boolean => {
  const right = RECIPE_RIGHTS.get(recipe.gunname);
  return right ? memberRight(c, right) : c.fracRank >= recipe.rank;
};

/** Abholung: Item je Waffe bzw. Magazin (Menge 3) – NativeUIGunsEvent.cs */
export const GUN_PICKUP: Record<string, { item: number; text: string }> = {
  Advancedrifle: { item: 33, text: 'Du hast eine Advanced Rifle verkauft!' },
  Pumpshotgun: { item: 32, text: 'Du hast eine Pumpshotgun verkauft!' },
  Assaultrifle: { item: 11, text: 'Du hast eine Assault Rifle verkauft!' },
  Combatpdw: { item: 34, text: 'Du hast eine Combat PDW verkauft!' },
  Gusenberg: { item: 35, text: 'Du hast eine Gusenberg verkauft!' },
  Revolver: { item: 193, text: 'Du hast einen Revolver abgeholt!' },
  Minismg: { item: 194, text: 'Du hast eine Mini SMG verkauft!' },
  Microsmg: { item: 196, text: 'Du hast eine Micro SMG verkauft!' },
  Assaultrifle_mk2: { item: 255, text: 'Du hast eine Assault Rifle MK2 abgeholt!' },
  Compactrifle: { item: 258, text: 'Du hast eine Compact Rifle abgeholt!' },
};
export const MAG_PICKUP: Record<string, { item: number; text: string }> = {
  Advancedrifle: { item: 37, text: 'Du hast ein Advanced Rifle Magazin abgeholt!' },
  Assaultrifle: { item: 17, text: 'Du hast ein Assault Rifle Magazin abgeholt!' },
  Gusenberg: { item: 39, text: 'Du hast ein Gusenberg Magazin abgeholt!' },
  Combatpdw: { item: 38, text: 'Du hast ein Combat PDW Magazin abgeholt!' },
  Pumpshotgun: { item: 36, text: 'Du hast ein Pumpshotgun Magazin abgeholt!' },
  Revolver: { item: 197, text: 'Du hast ein Revolver Magazin abgeholt!' },
  Minismg: { item: 198, text: 'Du hast ein Mini SMG Magazin abgeholt!' },
  Sniperrifle: { item: 199, text: 'Du hast ein Sniper Rifle Magazin abgeholt!' },
  Microsmg: { item: 200, text: 'Du hast ein Micro SMG Magazin abgeholt!' },
  Compactrifle: { item: 266, text: 'Du hast ein Compact Rifle Magazin abgeholt!' },
  Assaultrifle_mk2: { item: 263, text: 'Du hast ein Assault Rifle MK2 Magazin abgeholt!' },
  // WAFFEN2: Aufsätze (zivile Version) aus der Munitionsmaschine
  ...Object.fromEntries(ATTACHMENTS.map((d) => [`${ATT_PREFIX}${d.kind}`, { item: attachmentItemId(d, false), text: `Du hast einen Aufsatz „${d.label}“ abgeholt!` }])),
};

/* ---------- Einstellungen (/settings, Kategorie „Waffenherstellung“; 13.12.2026 live änderbar, Standard = bisher) ---------- */
const CATEGORY = 'Waffenherstellung';
const S = {
  magAmount: defineSetting({ key: 'weaponCrafting.magAmount', label: 'Magazine je abgeholtem Auftrag', category: CATEGORY, type: 'int', default: 3, min: 1, max: 50 }),
  maxGunOrders: defineSetting({ key: 'weaponCrafting.maxGunOrders', label: 'Offene Waffenaufträge je Charakter (max.)', category: CATEGORY, type: 'int', default: 5, min: 1, max: 50 }),
  attAmount: defineSetting({ key: 'weaponCrafting.attAmount', label: 'Aufsätze je abgeholtem Auftrag', category: CATEGORY, type: 'int', default: 1, min: 1, max: 20 }),
  maxMagOrders: defineSetting({ key: 'weaponCrafting.maxMagOrders', label: 'Offene Magazinaufträge je Charakter (max.)', category: CATEGORY, hint: 'Bestand: Maschine erst ab 6 Aufträgen voll', type: 'int', default: 6, min: 1, max: 50 }),
};
/** Preis ($) und Dauer (Stunden) je Rezept als Einstellung; Schlüssel z. B. weaponCrafting.gun.assaultriflemk2.price */
const recipeSettings = new Map<GunRecipe, { price: { get(): number }; hours: { get(): number } }>();
for (const [kind, list] of [['gun', GUNS], ['mag', MAGS], ['att', ATTACHMENT_RECIPES]] as const) {
  for (const rec of list) {
    const id = (kind === 'att' ? rec.gunname.slice(ATT_PREFIX.length) : rec.gunname).toLowerCase().replace(/[^a-z0-9]/g, '');
    const title = kind === 'att' ? `Aufsatz ${rec.title}` : `${rec.title}${kind === 'mag' && !rec.title.includes('Magazin') ? ' Magazin' : ''}`;
    recipeSettings.set(rec, {
      price: defineSetting({ key: `weaponCrafting.${kind}.${id}.price`, label: `${title}: Preis ($)`, category: CATEGORY, type: 'int', default: rec.price, min: 0, max: 10_000_000 }),
      hours: defineSetting({ key: `weaponCrafting.${kind}.${id}.hours`, label: `${title}: Herstellungsdauer (Stunden)`, category: CATEGORY, type: 'int', default: rec.hours, min: 1, max: 168 }),
    });
  }
}
/** aktueller Preis eines Rezepts (Einstellung, Standard = Rezept) */
export const recipePrice = (rec: GunRecipe): number => recipeSettings.get(rec)?.price.get() ?? rec.price;
const recipeHours = (rec: GunRecipe): number => recipeSettings.get(rec)?.hours.get() ?? rec.hours;
/** Transaktionstitel: der Bestandstitel nennt bei Waffen den Preis – bei geändertem Preis den aktuellen einsetzen */
const txTitleOf = (rec: GunRecipe, price: number): string => (price === rec.price ? rec.txTitle : rec.txTitle.replace(`${rec.price}$`, `${price}$`));

/** CharacterHandler.isWeaponBuildAllowed (Schwellen 1:1, die Lücke „>= 4“ ist wirkungslos) */
export function weaponBuildAllowed(activity: number, created: number): boolean {
  if (activity < 3600) return false;
  if (created < 5) return activity >= 3600;
  if (created < 10) return activity >= 14400;
  if (created < 15) return activity >= 25200;
  return false;
}
/** CharacterHandler.isWeaponAmmunationBuildAllowed */
export function ammoBuildAllowed(activity: number, created: number): boolean {
  if (activity < 3600) return false;
  if (created < 5) return activity >= 3600;
  if (created < 10) return activity >= 10800;
  if (created < 15) return activity >= 18000;
  return false;
}

const CRAFT_MS = quickOverride('Waffenherstellung: Dauer (ms)', '3–20 h je Rezept', 60_000);
const isGang = (c: Character) => isWeaponFraction(c.fractionId); // WAFFEN2 19.12.2026: Waffenfraktionen 31–50 (vorher 31–40)
/** FRAKRECHTE 16.12.2026: Werkbank ab Rang 2 → Recht „Werkbank: Waffen und Munition herstellen“ (Vorgabe Rang 2) */
const mayUseBench = (c: Character) => isGang(c) && memberRight(c, R_WEAPON_CRAFT);
const nearBench = (p: IvPlayer, range: number) => p.distanceTo(BENCH) <= range;
const close = (p: IvPlayer) => p.triggerEvent('window_close', 'NativeUI');
const menu = (windowTitle: string, options: { title: string; description: string; function: string }[]) =>
  JSON.stringify({
    windowTitle,
    options: [{ id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' }, ...options.map((o, i) => ({ id: i + 1, ...o }))],
  });

const dateParts = (now: Date) => [now.getDate(), now.getMonth() + 1, now.getFullYear()];

/** Aufträge, Tagesaktivität und Tageszähler laden (CharacterHandler: loadCreatedGuns/-Mags, loadActivity, loadCreated*Amount) */
export async function loadCrafting(c: Character, now: Date = new Date()): Promise<void> {
  const q = db();
  const orders = async (table: 'creategun' | 'createammu') =>
    (await q.query(`SELECT \`id\`, \`gunname\`, \`dateTime\` FROM \`${table}\` WHERE \`charID\` = ? ORDER BY \`id\``, [c.characterId])).map((r) => ({
      id: Number(r.id),
      gunname: String(r.gunname),
      date: parseDbDate(r.dateTime) ?? new Date(0),
    }));
  const sumOf = async (sql: string) => Number((await q.query(sql, [c.characterId, ...dateParts(now)]))[0]?.v ?? 0) || 0;
  const s = stateOf(c);
  s.guns = await orders('creategun');
  s.mags = await orders('createammu');
  c.activity = await sumOf('SELECT `time` AS v FROM `log_activity` WHERE `characterID` = ? AND `day` = ? AND `month` = ? AND `year` = ?');
  s.activity = c.activity;
  s.createdWeapon = await sumOf('SELECT SUM(`amount`) AS v FROM `log_weaponcreated` WHERE `characterID` = ? AND `day` = ? AND `month` = ? AND `year` = ?');
  s.createdAmmo = await sumOf('SELECT SUM(`amount`) AS v FROM `log_weaponammunationcreated` WHERE `characterID` = ? AND `day` = ? AND `month` = ? AND `year` = ?');
}

function weaponMenu(c: Character): string {
  return menu(
    'Waffenherstellung',
    GUNS.filter((g) => mayCraftRecipe(c, g)).map((g) => ({ title: g.title, description: g.description, function: g.event })),
  );
}
function attachmentMenu(c: Character): string {
  return menu(
    'Aufsatzherstellung',
    ATTACHMENT_RECIPES.filter((g) => mayCraftRecipe(c, g)).map((g) => ({ title: `${g.title} (${recipePrice(g)} $)`, description: `${g.description} – ${g.missing.replace('Benötigt: ', '')}`, function: g.event })),
  );
}
function ammoMenu(c: Character): string {
  return menu(
    'Munitionsherstellung',
    MAGS.filter((g) => mayCraftRecipe(c, g)).map((g) => ({ title: g.title, description: g.description, function: g.event })),
  );
}
/** Abholmenü (nativeUI_get) */
export function pickupMenu(c: Character, now: Date = new Date()): string {
  const s = stateOf(c);
  const opts = [
    ...s.guns.map((w) =>
      w.date <= now
        ? { title: w.gunname, description: `${w.gunname} abholbereit!`, function: `nativeUI_getGun_${w.gunname}` }
        : { title: w.gunname, description: `${w.gunname} in der Fabrikation!`, function: 'nativeUI_close' },
    ),
    ...s.mags.map((m) =>
      m.date <= now
        ? { title: magLabel(m.gunname), description: `${magLabel(m.gunname)} abholbereit!`, function: `nativeUI_getAmmo_${m.gunname}` }
        : { title: magLabel(m.gunname), description: `${magLabel(m.gunname)} in der Fabrikation!`, function: 'nativeUI_close' },
    ),
  ];
  return menu('Waffenabholung', opts);
}

/** Gemeinsame Prüfung für das Untermenü und jeden Auftrag. Liefert false (mit Meldung), wenn gesperrt. */
function mayBuild(p: IvPlayer, c: Character, kind: 'gun' | 'mag'): boolean {
  const s = stateOf(c);
  const allowed = kind === 'gun' ? weaponBuildAllowed(s.activity, s.createdWeapon) : ammoBuildAllowed(s.activity, s.createdAmmo);
  if (!allowed) {
    notify(p, 'red', 'Herstellung', 'Du kannst derzeit nichts herstellen!');
    close(p);
    return false;
  }
  // Bestand: Waffen voll ab 5, Magazine erst ab 6 (Count > 5) – unverändert übernommen
  const full = kind === 'gun' ? s.guns.length >= S.maxGunOrders.get() : s.mags.length >= S.maxMagOrders.get();
  if (full) {
    notify(p, 'red', 'Herstellung', 'Die Maschine ist voll!');
    close(p);
    return false;
  }
  return true;
}

export async function startOrder(p: IvPlayer, c: Character, recipe: GunRecipe, kind: 'gun' | 'mag', now: Date = new Date()): Promise<boolean> {
  // FRAKRECHTE 16.12.2026: Grundrecht wie im Menü und Recht der Waffe (Vorgabe = Rang des Rezepts)
  if (!mayUseBench(c) || !mayCraftRecipe(c, recipe) || !nearBench(p, ACTION_RANGE)) return false;
  if (!mayBuild(p, c, kind)) return false;
  const price = recipePrice(recipe);
  const txTitle = txTitleOf(recipe, price);
  if (c.moneyHand - price < 0) {
    notify(p, 'red', 'Waffenherstellung', 'Du hast nicht genug Geld dabei!');
    return false;
  }
  if (!recipe.needs.every(([item, amount]) => c.inv.getItemAmount(item) >= amount)) {
    notify(p, 'red', 'Waffenherstellung', recipe.missing);
    return false;
  }
  for (const [item, amount] of recipe.needs) c.inv.takeItem(item, amount);
  c.handTransaction(txTitle, -price);
  const ready = new Date(now.getTime() + (CRAFT_MS ?? recipeHours(recipe) * 3_600_000));
  const table = kind === 'gun' ? 'creategun' : 'createammu';
  const s = stateOf(c);
  // Audit 12.12.2026: Platz und Tageszähler vor dem ersten await belegen – parallele Aufträge bestanden sonst alle mayBuild
  const entry = { id: 0, gunname: recipe.gunname, date: ready };
  (kind === 'gun' ? s.guns : s.mags).push(entry);
  if (kind === 'gun') s.createdWeapon += 1;
  else s.createdAmmo += 1;
  try {
    const res = await db().execute(`INSERT INTO \`${table}\` (\`gunname\`, \`charID\`, \`dateTime\`) VALUES (?, ?, ?)`, [recipe.gunname, c.characterId, toDbDateTime(ready)]);
    entry.id = Number(res.insertId);
  } catch (e) {
    // Audit 12.12.2026: Auftrag nicht gespeichert → Material, Geld, Platz und Tageszähler zurück (vorher war alles verloren)
    log.error(`Herstellungsauftrag ${recipe.gunname} für Charakter ${c.characterId} konnte nicht gespeichert werden – erstattet`, e);
    const list = kind === 'gun' ? s.guns : s.mags;
    const i = list.indexOf(entry);
    if (i >= 0) list.splice(i, 1);
    if (kind === 'gun') s.createdWeapon -= 1;
    else s.createdAmmo -= 1;
    for (const [item, amount] of recipe.needs) c.inv.addItem(item, amount);
    c.handTransaction(`${txTitle} (Erstattung)`, price);
    close(p);
    notify(p, 'red', 'Waffenherstellung', 'Der Auftrag konnte nicht gestartet werden, alles wurde erstattet.');
    return false;
  }
  try {
    await db().execute('INSERT INTO `log_guncreate` (`gunname`, `charID`) VALUES (?, ?)', [kind === 'gun' ? recipe.gunname : magLabel(recipe.gunname), c.characterId]);
    await db().execute(
      `INSERT INTO \`${kind === 'gun' ? 'log_weaponcreated' : 'log_weaponammunationcreated'}\` (\`characterID\`, \`day\`, \`month\`, \`year\`, \`amount\`) VALUES (?, ?, ?, ?, 1) ON DUPLICATE KEY UPDATE \`amount\` = \`amount\` + 1`,
      [c.characterId, ...dateParts(now)],
    );
  } catch (e) {
    log.error(`Herstellungs-Log ${recipe.gunname} für Charakter ${c.characterId} nicht geschrieben`, e);
  }
  addHeatFor(c, kind === 'gun' ? HEAT.weaponOrder : HEAT.ammoOrder, p.position, 'weapons'); // Phase 3 Heat; HEAT2: Aktivitätsart
  close(p);
  notify(p, 'green', 'Waffenherstellung', kind === 'gun' ? 'Du hast die Waffenherstellung gestartet!' : isAttachmentOrder(recipe.gunname) ? 'Du hast die Aufsatzherstellung gestartet!' : 'Du hast die Muntionsherstellung gestartet!');
  return true;
}

export async function pickup(p: IvPlayer, c: Character, gunname: string, kind: 'gun' | 'mag', now: Date = new Date()): Promise<boolean> {
  if (!isGang(c) || !nearBench(p, ACTION_RANGE)) return false;
  const s = stateOf(c);
  const list = kind === 'gun' ? s.guns : s.mags;
  const def = (kind === 'gun' ? GUN_PICKUP : MAG_PICKUP)[gunname];
  const order = list.find((o) => o.gunname === gunname);
  if (!def || !order) return false;
  const header = kind === 'gun' ? 'Waffenabholung' : isAttachmentOrder(gunname) ? 'Aufsatzabholung' : 'Magazinabholung';
  if (order.date > now) {
    notify(p, 'red', header, `${kind === 'mag' ? magLabel(gunname) : gunname} in der Fabrikation!`);
    return false;
  }
  const amount = kind === 'gun' ? 1 : isAttachmentOrder(gunname) ? S.attAmount.get() : S.magAmount.get();
  if (!c.inv.canAddItem(def.item, amount)) {
    notify(p, 'red', header, 'Du hast nicht genug Platz!');
    return false;
  }
  const table = kind === 'gun' ? 'creategun' : 'createammu';
  const res = await db().execute(`DELETE FROM \`${table}\` WHERE \`id\` = ? AND \`charID\` = ?`, [order.id, c.characterId]);
  const idx = list.indexOf(order);
  if (idx >= 0) list.splice(idx, 1);
  if (res.affectedRows !== 1) return false;
  if (!c.inv.addItemSelfSelect(def.item, amount)) {
    log.error(`Abholung ${gunname} (${kind}) für Charakter ${c.characterId}: Item ${def.item} x${amount} passte nach der Prüfung nicht mehr`);
    return false;
  }
  close(p);
  notify(p, 'green', header, def.text);
  return true;
}

export function registerWeaponCrafting(): void {
  hooks.characterLoaded.add('weapon-crafting', async (p) => {
    const c = characterOf(p);
    if (c) await loadCrafting(c);
  });
  hooks.playerLeaving.add('weapon-crafting', (p) => {
    const c = characterOf(p);
    if (c) state.delete(c.characterId);
  });

  onPressE('weapon-crafting', (p, c) => {
    if (!isGang(c) || !nearBench(p, OPEN_RANGE)) return false;
    p.triggerEvent(
      'window_show',
      'NativeUI',
      menu('Waffenherstellung', [
        { title: 'Herstellung', description: 'Die Ware herstellen!', function: 'nativeUI_create' },
        { title: 'Abholung', description: 'Die fertige Ware abholen!', function: 'nativeUI_get' },
      ]),
    );
    return true;
  });

  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };

  onClient(
    'nativeUI_create',
    [],
    withChar((p, c) => {
      if (!mayUseBench(c) || !nearBench(p, ACTION_RANGE)) return;
      p.triggerEvent(
        'nativeUI_sendData',
        menu('Herstellung', [
          { title: 'Waffen herstellen', description: 'Stelle Waffen her', function: 'nativeUI_createWeapon' },
          { title: 'Munition herstellen', description: 'Stelle Munition her', function: 'nativeUI_createAmmo' },
          { title: 'Aufsätze herstellen', description: 'Stelle Waffenaufsätze her', function: 'nativeUI_createAttachment' },
        ]),
      );
    }),
  );
  onClient(
    'nativeUI_createWeapon',
    [],
    withChar((p, c) => {
      if (!nearBench(p, ACTION_RANGE) || !mayBuild(p, c, 'gun')) return;
      if (mayUseBench(c)) p.triggerEvent('nativeUI_sendData', weaponMenu(c));
    }),
  );
  onClient(
    'nativeUI_createAmmo',
    [],
    withChar((p, c) => {
      if (!nearBench(p, ACTION_RANGE) || !mayBuild(p, c, 'mag')) return;
      if (mayUseBench(c)) p.triggerEvent('nativeUI_sendData', ammoMenu(c));
    }),
  );
  onClient(
    'nativeUI_createAttachment',
    [],
    withChar((p, c) => {
      if (!nearBench(p, ACTION_RANGE) || !mayBuild(p, c, 'mag')) return;
      if (mayUseBench(c)) p.triggerEvent('nativeUI_sendData', attachmentMenu(c));
    }),
  );
  onClient(
    'nativeUI_get',
    [],
    withChar((p, c) => {
      if (isGang(c) && nearBench(p, ACTION_RANGE)) p.triggerEvent('nativeUI_sendData', pickupMenu(c));
    }),
  );
  for (const g of GUNS) onClient(g.event, [], withChar((p, c) => startOrder(p, c, g, 'gun')));
  for (const g of MAGS) onClient(g.event, [], withChar((p, c) => startOrder(p, c, g, 'mag')));
  for (const g of ATTACHMENT_RECIPES) onClient(g.event, [], withChar((p, c) => startOrder(p, c, g, 'mag')));
  for (const name of Object.keys(GUN_PICKUP)) onClient(`nativeUI_getGun_${name}`, [], withChar((p, c) => pickup(p, c, name, 'gun')));
  for (const name of Object.keys(MAG_PICKUP)) onClient(`nativeUI_getAmmo_${name}`, [], withChar((p, c) => pickup(p, c, name, 'mag')));
}

/** Für Tests */
export function craftStateForTests(c: Character): CraftState {
  return stateOf(c);
}
