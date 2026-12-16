import { CLOTH_SHOP_CATEGORIES, clothShopById, isClothShopCategory, loadClothes, type ClothShopCategory } from '../../appearance/clothes';
import { command } from '../../chat/registry';
import { db, type Queryable } from '../../core/db';
import { emitTo, expectCallback, onClient } from '../../core/events';
import { createLogger } from '../../core/logger';
import { notify } from '../../core/notify';
import type { IvPlayer } from '../../core/player';
import { can, defineRights } from '../../core/rights';
import { defineSetting } from '../../core/server-settings';
import { fractionById } from '../../fraction/core';
import { clothingOrderProblem } from '../../assets/clothing-packs';
import { arg } from '../../../shared/validation';
import { logAdmin } from '../log';

/**
 * ADDCLOTH (Betreiber 16.12.2026: Befehl zum Eintragen neuer Kleidung, eigene Packs aus [assets], docs/ASSETS.md).
 * Ersetzt das Eintragen per SQL in `clothitem` und die Zuordnung zu Läden/Fraktionen.
 *
 *   /addcloth <m|w|b> <Slot> <Drawable> <Textur|von-bis|alle> <Preis> <Ziel> <Name …>
 *     Slot   0–11 Kleidungskomponente oder p0–p7 Accessoire (Prop)
 *     Ziel   Ladenkategorie (ponsonbys, binco, suburban, discount, mask, hat, jewelry), Laden-ID (eigene Ware,
 *            -1 = allgemeine Ware aller Läden ohne Kategorie), f<Fraktions-ID> (Fraktionskleidung) oder „-“ (nur anlegen)
 *   Der Client des Admins zählt für das gewählte Geschlecht Drawables und Texturen im Spiel (lokaler, unsichtbarer Ped)
 *   – ungültige Nummern werden abgelehnt, „alle“ nimmt jede vorhandene Textur. Je Textur eine `clothitem`-Zeile
 *   (Name + Nummer ab der zweiten); gibt es Komponente/Drawable/Textur/Geschlecht/Prop schon, wird die Zeile
 *   wiederverwendet statt doppelt angelegt. Alles in einer Transaktion; Läden werden danach ohne Neustart neu geladen.
 *   Fraktionskleidung sehen Mitglieder nach dem nächsten Einloggen (Bestand: geladen beim Login).
 */
const log = createLogger('addcloth');

const R = defineRights('Welt', {
  addcloth: { label: '/addcloth – Kleidung eintragen und Läden/Fraktionen zuordnen', minRank: 6 },
});
const S_MAX_PRICE = defineSetting({ key: 'clothes.addMaxPrice', label: '/addcloth: höchster erlaubter Preis je Teil ($)', category: 'Läden', type: 'int', default: 1_000_000, min: 0, max: 100_000_000, hint: 'Schutz vor Tippfehlern beim Eintragen' });

export const ADDCLOTH_EVENT = 'addcloth_result';
export const ADDCLOTH_NOTE = 'addcloth';
const MAX_TEXTURES = 30;
const COLOR = 'orange';
const RESULT_TTL_MS = 30_000;

export type Target = { kind: 'category'; category: ClothShopCategory } | { kind: 'shop'; shopId: number } | { kind: 'fraction'; fractionId: number } | { kind: 'none' };
export interface AddClothRequest {
  gender: 0 | 1 | 2;
  accessoire: boolean;
  component: number;
  drawable: number;
  /** null = alle vorhandenen */
  textures: { from: number; to: number } | null;
  price: number;
  target: Target;
  name: string;
}

export const USAGE =
  'Benutzung: /addcloth <m|w|b> <Slot> <Drawable> <Textur|von-bis|alle> <Preis> <Ziel> <Name> – Slot: 1 Maske, 3 Körper, 4 Hose, 6 Schuhe, 7 Accessoire, ' +
  '8 Unterteil, 9 Weste, 11 Oberteil, p0 Hut, p1 Brille, p2 Ohrring, p6 Uhr, p7 Armband. Ziel: Ladenkategorie (' +
  Object.keys(CLOTH_SHOP_CATEGORIES).join(', ') +
  '), Laden-ID, -1 alle Läden ohne Kategorie, f<Fraktions-ID>, - nur anlegen.';

/** Eingabe prüfen (ohne Spielwerte); liefert Anfrage oder Fehlertext */
export function parseAddCloth(words: readonly string[], maxPrice: number): AddClothRequest | string {
  const [, g, slot, dr, tex, pr, tgt, ...rest] = words;
  if (rest.length === 0) return USAGE;
  const gender = ({ m: 0, w: 1, f: 1, b: 2 } as const)[String(g).toLowerCase() as 'm' | 'w' | 'f' | 'b'];
  if (gender === undefined) return 'Geschlecht: m (Mann), w (Frau) oder b (beide).';
  const sm = /^(p?)(\d{1,2})$/i.exec(String(slot));
  const accessoire = !!sm?.[1];
  const component = sm ? Number(sm[2]) : NaN;
  if (!sm || component > (accessoire ? 7 : 11)) return 'Slot: 0–11 (Kleidung) oder p0–p7 (Accessoire).';
  const drawable = Number(dr);
  if (!/^\d{1,5}$/.test(String(dr))) return 'Drawable: ganze Zahl ab 0.';
  let textures: AddClothRequest['textures'];
  const t = String(tex).toLowerCase();
  if (t === 'alle') textures = null;
  else {
    const tm = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(t);
    if (!tm) return 'Textur: Zahl, Bereich wie 0-5 oder „alle“.';
    const from = Number(tm[1]);
    const to = tm[2] === undefined ? from : Number(tm[2]);
    if (to < from || to - from + 1 > MAX_TEXTURES) return `Texturbereich: von ≤ bis, höchstens ${MAX_TEXTURES} auf einmal.`;
    textures = { from, to };
  }
  const price = /^\d{1,12}$/.test(String(pr)) ? Number(pr) : NaN;
  if (!Number.isFinite(price) || price > maxPrice) return `Preis: ganze Zahl von 0 bis ${maxPrice.toLocaleString('de-DE')} $ (Einstellung clothes.addMaxPrice).`;
  let target: Target;
  const tg = String(tgt).toLowerCase();
  if (tg === '-') target = { kind: 'none' };
  else if (isClothShopCategory(tg)) target = { kind: 'category', category: tg };
  else if (/^f\d{1,3}$/.test(tg)) target = { kind: 'fraction', fractionId: Number(tg.slice(1)) };
  else if (/^-?\d{1,6}$/.test(tg)) target = { kind: 'shop', shopId: Number(tg) };
  else return `Ziel unbekannt: ${tgt}. ${USAGE}`;
  const name = rest.join(' ').replace(/[^\p{L}\p{N} .,\-'&()/+#]/gu, '').trim().slice(0, 56);
  if (!name) return 'Name fehlt.';
  return { gender, accessoire, component, drawable, textures, price, target, name };
}

/** Spielwerte je Geschlecht: Anzahl Drawables im Slot und Texturen des gewählten Drawables */
export interface SlotCounts {
  drawables: number;
  textures: number;
}
const slotCounts = (v: unknown): SlotCounts | null => {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const d = Number(r.drawables);
  const t = Number(r.textures);
  return Number.isInteger(d) && Number.isInteger(t) && d >= 0 && t >= 0 && d < 100_000 && t < 1000 ? { drawables: d, textures: t } : null;
};
export function sanitizeClothProbe(raw: unknown): { male: SlotCounts | null; female: SlotCounts | null } | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return { male: slotCounts(r.male), female: slotCounts(r.female) };
}

/** Texturnummern, die eingetragen werden – oder Fehlertext */
export function resolveTextures(req: AddClothRequest, male: SlotCounts | null, female: SlotCounts | null): number[] | string {
  const slot = `${req.accessoire ? 'Prop p' : 'Komponente '}${req.component}`;
  const checks: [string, SlotCounts | null][] = [];
  if (req.gender !== 1) checks.push(['Männer', male]);
  if (req.gender !== 0) checks.push(['Frauen', female]);
  let maxTex = Infinity;
  for (const [who, c] of checks) {
    if (!c) return `Kleidung für ${who} konnte nicht gemessen werden (Ped-Modell nicht geladen).`;
    if (req.drawable >= c.drawables) return `${slot} hat für ${who} nur die Drawables 0–${c.drawables - 1} (Pack geladen? Neustart?).`;
    if (c.textures < 1) return `${slot} Drawable ${req.drawable} hat für ${who} keine Texturen.`;
    maxTex = Math.min(maxTex, c.textures);
  }
  if (req.textures === null) return Array.from({ length: Math.min(maxTex, MAX_TEXTURES) }, (_, i) => i);
  if (req.textures.to >= maxTex) return `Drawable ${req.drawable} hat nur die Texturen 0–${maxTex - 1}.`;
  return Array.from({ length: req.textures.to - req.textures.from + 1 }, (_, i) => req.textures!.from + i);
}

/** Anlegen (oder vorhandene Zeile wiederverwenden) und zuordnen – in einer Transaktion */
export async function storeCloth(tx: Queryable, req: AddClothRequest, textures: readonly number[]): Promise<{ ids: number[]; created: number; linked: number }> {
  const ids: number[] = [];
  let created = 0;
  let linked = 0;
  for (const [i, texture] of textures.entries()) {
    const name = textures.length > 1 ? `${req.name} ${i + 1}` : req.name;
    const [have] = await tx.query(
      'SELECT `id` FROM `clothitem` WHERE `component` = ? AND `drawable` = ? AND `texture` = ? AND `gender` = ? AND `accessoire` = ? LIMIT 1',
      [req.component, req.drawable, texture, req.gender, req.accessoire ? 1 : 0],
    );
    let id: number;
    if (have) id = Number(have.id);
    else {
      const res = await tx.execute(
        'INSERT INTO `clothitem` (`clothName`, `component`, `drawable`, `texture`, `price`, `gender`, `accessoire`, `notiz`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [name, req.component, req.drawable, texture, req.price, req.gender, req.accessoire ? 1 : 0, ADDCLOTH_NOTE],
      );
      id = Number(res.insertId);
      created++;
    }
    ids.push(id);
    const t = req.target;
    if (t.kind === 'category') {
      const r = await tx.execute('INSERT IGNORE INTO `clothshop_category_goods` (`category`, `clothItemID`, `price`) VALUES (?, ?, ?)', [t.category, id, req.price]);
      linked += r.affectedRows;
    } else if (t.kind === 'shop') {
      const [dup] = await tx.query('SELECT 1 AS x FROM `clothgoods` WHERE `clothShopID` = ? AND `clothItemID` = ? LIMIT 1', [t.shopId, id]);
      if (!dup) linked += (await tx.execute('INSERT INTO `clothgoods` (`clothShopID`, `clothItemID`) VALUES (?, ?)', [t.shopId, id])).affectedRows;
    } else if (t.kind === 'fraction') {
      const [dup] = await tx.query('SELECT 1 AS x FROM `fraction_clothgoods` WHERE `fractionID` = ? AND `clothID` = ? LIMIT 1', [t.fractionId, id]);
      if (!dup) linked += (await tx.execute('INSERT INTO `fraction_clothgoods` (`fractionID`, `clothID`, `isgtf`, `isfmedic`) VALUES (?, ?, 0, 0)', [t.fractionId, id])).affectedRows;
    }
  }
  return { ids, created, linked };
}

const targetLabel = (t: Target): string =>
  t.kind === 'category'
    ? `Ladenkategorie ${CLOTH_SHOP_CATEGORIES[t.category]}`
    : t.kind === 'shop'
      ? t.shopId === -1
        ? 'allgemeine Ware (alle Läden ohne Kategorie)'
        : `Laden ${t.shopId}`
      : t.kind === 'fraction'
        ? `Fraktion ${fractionById(t.fractionId)?.name ?? t.fractionId}`
        : 'keinem Laden';

export function registerAddClothCommands(): void {
  const pending = new Map<number, AddClothRequest>();
  const say = (p: IvPlayer, text: string, s = 20) => notify(p, COLOR, 'Kleidung eintragen', text, s);

  command('/addcloth', ({ p, words }) => {
    if (!can(p, R.addcloth)) return;
    // CLOTHORDER 16.12.2026: bei unsicherer Pack-Reihenfolge keine Nummern speichern, die später falsch wären
    const orderProblem = clothingOrderProblem();
    if (orderProblem) {
      say(p, orderProblem, 40);
      return;
    }
    const req = parseAddCloth(words, S_MAX_PRICE.get());
    if (typeof req === 'string') {
      say(p, req, 40);
      return;
    }
    const t = req.target;
    if (t.kind === 'shop' && t.shopId !== -1 && !clothShopById(t.shopId)) {
      say(p, `Kleidungsladen ${t.shopId} gibt es nicht (oder er ist deaktiviert).`);
      return;
    }
    if (t.kind === 'fraction' && !fractionById(t.fractionId)) {
      say(p, `Fraktion ${t.fractionId} gibt es nicht.`);
      return;
    }
    pending.set(p.id, req);
    expectCallback(p, ADDCLOTH_EVENT, RESULT_TTL_MS);
    emitTo([p], 'iv:addcloth_probe', JSON.stringify({ accessoire: req.accessoire, component: req.component, drawable: req.drawable, male: req.gender !== 1, female: req.gender !== 0 }));
    say(p, 'Prüfe die Kleidung im Spiel …', 5);
  });

  onClient(
    ADDCLOTH_EVENT,
    [arg.str(1000, 2)] as const,
    async (p, json) => {
      const req = pending.get(p.id);
      pending.delete(p.id);
      if (!req || !can(p, R.addcloth)) return;
      let probe: ReturnType<typeof sanitizeClothProbe> = null;
      try {
        probe = sanitizeClothProbe(JSON.parse(json));
      } catch {
        probe = null;
      }
      if (!probe) return;
      const textures = resolveTextures(req, probe.male, probe.female);
      if (typeof textures === 'string') {
        say(p, textures, 30);
        return;
      }
      const res = await db().transaction((tx) => storeCloth(tx, req, textures));
      if (req.target.kind === 'category' || req.target.kind === 'shop') await loadClothes(db(), false);
      const slot = `${req.accessoire ? 'p' : ''}${req.component}`;
      const summary =
        `„${req.name}“ (${['Mann', 'Frau', 'beide'][req.gender]}, Slot ${slot}, Drawable ${req.drawable}, Textur ${textures[0]}${textures.length > 1 ? `–${textures.at(-1)}` : ''}, ${req.price.toLocaleString('de-DE')} $): ` +
        `${res.created} neu, ${textures.length - res.created} schon vorhanden, ${res.linked} Zuordnung(en) zu ${targetLabel(req.target)}. IDs ${res.ids[0]}${res.ids.length > 1 ? `–${res.ids.at(-1)}` : ''}.`;
      say(p, summary, 40);
      if (req.target.kind === 'fraction') say(p, 'Fraktionsmitglieder sehen die Kleidung nach dem nächsten Einloggen.', 20);
      log.info(summary);
      logAdmin(p, 'Kleidung eintragen', summary, false, { after: { ...req, textures, ids: res.ids } });
    },
    { requireExpectation: true, cost: 5 },
  );
}
