import { LIMITS, makeOverlay, type HeadOverlay } from '../../shared/appearance';
import { arg } from '../../shared/validation';
import { businessBankTransaction } from '../business/bank';
import { characterOf, type Character } from '../character/character';
import { beginAppearanceEdit, endAppearanceEdit, setBarberEditSink } from '../character/creator';
import { addTattoo, applySkin, saveAppearance, setClothes } from '../character/skin';
import type { Queryable, Row } from '../core/db';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { players, type IvPlayer, type Vec3 } from '../core/player';
import { addBlip } from '../core/world-entities';
import { requestPayment } from '../economy/payment';
import { onPressE } from '../keypress/press-e';
import { dbNum as n } from '../core/db-values';
import { roundMoney } from '../../shared/math';

/**
 * WRL-05 Friseur und Tattoostudio (Handler/Barber, Handler/Tattoo, Load/LoadBarber.cs, LoadTattoo.cs,
 * Objects/Barber.requestData, RemoteEvent/Barber, RemoteEvent/Tattoo, PressE „Barber“ / „Tattoo“).
 *
 * Abweichungen mit Grund (KNOWN_ISSUES):
 * - SEC-54: `barber_complete` übernahm den Preis vom Client (Haarschnitt für 0 $), Frisur/Bart/Augenbrauen kamen
 *   über die Charakter-Erstellungs-Events und wurden ohne Prüfung gespeichert – auch Frisuren, die der Laden nicht
 *   anbietet. Jetzt merkt sich der Server die Auswahl, prüft sie gegen das Angebot des Friseurs, berechnet den Preis
 *   und übernimmt das Aussehen erst nach der Zahlung.
 * - `tattoo_show_other` änderte die Tattoo-Vorschau jedes beliebigen Spielers; jetzt nur für Spieler in der Nähe
 *   (5 m, gleiche Dimension). Vorschau nur für Tattoos, die ein Studio anbietet.
 */
const log = createLogger('studios');

const BARBER_RANGE = 5.5;
const BARBER_PAY_RANGE = 6.5;
const TATTOO_RANGE = 1.5;
const TATTOO_OTHER_RANGE = 5;
export const TATTOO_BUSINESS_SHARE = 0.65;
const BARBER_KEY = 'barberSelection';

export interface HairStyle {
  id: number;
  name: string;
  type: number;
  price: number;
  gender: number;
}
export interface Barber {
  id: number;
  x: number;
  y: number;
  z: number;
  name: string;
  price: number;
  ownerBusinessId: number;
  hairs: HairStyle[];
}
export interface Tattoo {
  tattooID: number;
  tattooCollection: number;
  tattooOverlay: number;
  tattooName: string;
  tattooType: number;
  tattooPrice: number;
}
export interface TattooShop {
  id: number;
  name: string;
  x: number;
  y: number;
  z: number;
  price: number;
  ownerBusinessId: number;
  male: Map<number, Tattoo>;
  female: Map<number, Tattoo>;
}
interface BarberSelection {
  barberId: number;
  hair: number | null;
  eyebrow: HeadOverlay | null;
  beard: HeadOverlay | null;
  color: [number, number] | null;
}

const barbers = new Map<number, Barber>();
const tattooShops = new Map<number, TattooShop>();
/** angebotene Tattoos (Sammlung:Overlay) für die Vorschau */
const knownTattoos = new Set<string>();
const pos = (s: { x: number; y: number; z: number }): Vec3 => ({ x: s.x, y: s.y, z: s.z });
const tattooKey = (collection: number, overlay: number) => `${collection >>> 0}:${overlay >>> 0}`;

export const barberById = (id: number) => barbers.get(id);
export const tattooShopById = (id: number) => tattooShops.get(id);
export const allBarbers = () => barbers.values();
export const allTattooShops = () => tattooShops.values();
export function setStudios(b: Barber[], t: TattooShop[] = []): void {
  barbers.clear();
  tattooShops.clear();
  knownTattoos.clear();
  for (const x of b) barbers.set(x.id, x);
  for (const x of t) {
    tattooShops.set(x.id, x);
    for (const tt of [...x.male.values(), ...x.female.values()]) knownTattoos.add(tattooKey(tt.tattooCollection, tt.tattooOverlay));
  }
}

export async function loadStudios(q: Queryable, spawn = true): Promise<void> {
  const hairs = await q.query('SELECT * FROM `hairstyles`');
  const list: Barber[] = [];
  for (const r of await q.query('SELECT * FROM `barbershop`')) {
    const id = n(r.id);
    list.push({
      id,
      x: n(r.x),
      y: n(r.y),
      z: n(r.z),
      name: String(r.name ?? ''),
      price: n(r.price),
      ownerBusinessId: n(r.ownerBusinessID),
      hairs: hairs.filter((h) => n(h.barbershopID) === id || n(h.barbershopID) === -1).map((h) => ({ id: n(h.id), name: String(h.name ?? ''), type: n(h.type), price: n(h.price), gender: n(h.gender) })),
    });
    if (spawn) addBlip(71, { x: n(r.x), y: n(r.y), z: n(r.z) }, 1.0, 40, 'Friseur', 255, true, 'style');
  }
  const items = await q.query(
    'SELECT s.`shopID`, l.`id`, l.`tattooCollection`, l.`tattooOverlay`, l.`tattooName`, l.`tattooType`, l.`tattooPrice`, l.`tattooGender` FROM `tattoo_shop_items` s INNER JOIN `tattoo_list` l ON s.`tattooID` = l.`id`',
  );
  const shops: TattooShop[] = [];
  for (const r of await q.query('SELECT * FROM `tattoo_shop`')) {
    const shop: TattooShop = { id: n(r.id), name: String(r.name ?? ''), x: n(r.x), y: n(r.y), z: n(r.z), price: n(r.price), ownerBusinessId: n(r.ownerBusinessID), male: new Map(), female: new Map() };
    for (const t of items.filter((i) => n(i.shopID) === shop.id)) {
      const tattoo: Tattoo = { tattooID: n(t.id), tattooCollection: n(t.tattooCollection), tattooOverlay: n(t.tattooOverlay), tattooName: String(t.tattooName ?? ''), tattooType: n(t.tattooType), tattooPrice: n(t.tattooPrice) };
      (n(t.tattooGender) ? shop.male : shop.female).set(tattoo.tattooID, tattoo);
    }
    shops.push(shop);
    if (spawn) addBlip(75, pos(shop), 1.0, 4, 'Tattoo', 255, true, 'style');
  }
  setStudios(list, shops);
  log.info(`Friseure (${barbers.size}), Frisuren (${hairs.length}), Tattoostudios (${tattooShops.size}), Tattoos im Angebot (${items.length}) geladen`);
}

/* ---------- Friseur ---------- */
const hairGender = (c: Character) => (c.gender ? 1 : 0);
const offered = (b: Barber, c: Character, type: number) => b.hairs.filter((h) => h.type === type && (h.gender === 2 || h.gender === hairGender(c)));

/** Objects/Barber.requestData */
export function barberWindowData(c: Character, b: Barber): Record<string, unknown> {
  const s = c.skin;
  const eyebrow = s.headOverlay[2] ?? makeOverlay(0, 0, 0, 0);
  const beard = s.headOverlay[1] ?? makeOverlay(0, 0, 0, 0);
  const entry = (h: HairStyle) => ({ id: h.id, name: h.name, price: h.price });
  return {
    hairList: [{ id: s.cloth[2]?.drawable ?? 0, name: 'Unverändert', price: 0 }, ...offered(b, c, 1).map(entry)],
    hairPrimary: s.hairPrimary,
    hairSecondary: s.hairSecondary,
    eyebrownsList: [{ id: eyebrow.index, name: 'Unverändert', price: 0 }, ...offered(b, c, 2).map(entry)],
    eyebrownPrimary: eyebrow.color,
    eyebrownSecondary: eyebrow.secondaryColor,
    eyebrownTransparency: eyebrow.opacity * 100,
    beardList: [{ id: beard.index, name: 'Unverändert', price: 0 }, ...offered(b, c, 3).map(entry)],
    beardPrimary: beard.color,
    beardSecondary: beard.secondaryColor,
    beardTransparency: beard.opacity * 100,
    gender: c.gender,
    moneyHand: c.moneyHand,
  };
}

function pressEBarber(p: IvPlayer, c: Character): boolean {
  for (const b of barbers.values()) {
    if (p.distanceTo(pos(b)) > BARBER_RANGE) continue;
    const sel: BarberSelection = { barberId: b.id, hair: null, eyebrow: null, beard: null, color: null };
    p.data.set(BARBER_KEY, sel);
    beginAppearanceEdit(p, 'barber');
    p.triggerEvent('window_show', 'Barber', JSON.stringify(barberWindowData(c, b)));
    p.triggerEvent('mouse_set', true);
    return true;
  }
  return false;
}

const selectionOf = (p: IvPlayer) => p.data.get(BARBER_KEY) as BarberSelection | undefined;
const intIn = (v: unknown, min: number, max: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : null);

/** Auswahl aus createChar_setCloth / createChar_setHeadOverlay während des Friseurbesuchs */
export function barberEdit(name: string, p: IvPlayer, _c: Character, args: unknown[]): void {
  if (name === 'cancel') {
    p.data.delete(BARBER_KEY);
    return;
  }
  const sel = selectionOf(p);
  if (!sel) return;
  if (name === 'createChar_setCloth' && args[0] === 2) {
    const d = intIn(args[1], 0, LIMITS.drawable);
    if (d !== null) sel.hair = d;
  } else if (name === 'createChar_setHeadOverlay' && (args[0] === 1 || args[0] === 2)) {
    const index = intIn(args[1], 0, LIMITS.overlayIndex);
    const opacity = Number(args[2]);
    const c1 = intIn(args[3], 0, LIMITS.overlayColor);
    const c2 = intIn(args[4], 0, LIMITS.overlayColor);
    if (index === null || !Number.isFinite(opacity) || c1 === null || c2 === null) return;
    const o = makeOverlay(index, opacity, c1, c2);
    if (args[0] === 1) sel.beard = o;
    else sel.eyebrow = o;
  }
}

export function setHairColor(p: IvPlayer, primary: number, secondary: number): void {
  const sel = selectionOf(p);
  if (sel) sel.color = [primary, secondary];
}

/** Preis aus dem Angebot; undefined = Auswahl nicht im Angebot */
export function barberPrice(c: Character, b: Barber, sel: BarberSelection): number | undefined {
  let price = 0;
  const pick = (type: number, chosen: number | null, current: number) => {
    if (chosen === null || chosen === current) return true;
    const h = offered(b, c, type).find((x) => x.id === chosen);
    if (!h) return false;
    price += h.price;
    return true;
  };
  const ok =
    pick(1, sel.hair, c.skin.cloth[2]?.drawable ?? 0) &&
    pick(2, sel.eyebrow?.index ?? null, c.skin.headOverlay[2]?.index ?? 0) &&
    pick(3, sel.beard?.index ?? null, c.skin.headOverlay[1]?.index ?? 0);
  return ok ? roundMoney(price) : undefined;
}

export function completeBarber(p: IvPlayer, c: Character): void {
  const sel = selectionOf(p);
  const b = sel && barbers.get(sel.barberId);
  if (!sel || !b || p.distanceTo(pos(b)) > BARBER_PAY_RANGE) return;
  const price = barberPrice(c, b, sel);
  if (price === undefined) {
    notify(p, 'red', 'Friseur', 'Diese Auswahl bietet der Friseur nicht an!');
    return;
  }
  p.data.delete(BARBER_KEY);
  requestPayment(
    c,
    'Friseur',
    'Haarschnitt',
    price,
    async (pc) => {
      const pp = pc.player;
      endAppearanceEdit(pp);
      if (sel.hair !== null) pc.skin.cloth[2] = { drawable: sel.hair, texture: 0 };
      if (sel.eyebrow) pc.skin.headOverlay[2] = sel.eyebrow;
      if (sel.beard) pc.skin.headOverlay[1] = sel.beard;
      if (sel.color) [pc.skin.hairPrimary, pc.skin.hairSecondary] = sel.color;
      if (b.ownerBusinessId > 0 && price > 0) {
        await businessBankTransaction(b.ownerBusinessId, 'Haarschnitt', price, pc.characterId).catch((e) => log.error('Friseur-Anteil nicht gebucht', e));
      }
      leaveBarber(pc);
      await saveAppearance(db(), pc.characterId, pc.skin).catch((e) => log.error(`Aussehen von Charakter ${pc.characterId} nicht gespeichert`, e));
    },
    // 13.12.2026: Abbruch/zu wenig Geld/Fehlschlag – sonst blieb der Bearbeitungsmodus „barber“ gesetzt und die
    // nicht bezahlte Vorschau sichtbar. Gespeichertes Aussehen (c.skin) ist unverändert → wird wieder angelegt.
    (pc) => {
      endAppearanceEdit(pc.player);
      leaveBarber(pc);
    },
  );
}

/** Friseur verlassen: Fenster/HUD wie nach dem Bezahlen zurücksetzen und das gespeicherte Aussehen anlegen */
function leaveBarber(c: Character): void {
  const p = c.player;
  p.triggerEvent('window_close');
  p.triggerEvent('chat_enable');
  p.triggerEvent('freeze_set', false);
  p.triggerEvent('mouse_disable');
  p.triggerEvent('radar_enable');
  applySkin(p, c);
}

/* ---------- Tattoostudio ---------- */
const tattoosFor = (s: TattooShop, c: Character) => (c.gender ? s.male : s.female);

function pressETattoo(p: IvPlayer, c: Character): boolean {
  for (const s of tattooShops.values()) {
    if (p.distanceTo(pos(s)) > TATTOO_RANGE) continue;
    const undress = c.gender
      ? [[1, 0], [3, 15], [4, 21], [6, 34], [8, 15], [9, 0], [11, 15]]
      : [[1, 0], [3, 15], [4, 15], [6, 35], [8, 14], [9, 0], [11, 15]];
    for (const [slot, d] of undress) setClothes(p, slot!, d!, 0);
    p.triggerEvent('window_show', 'Tattoostudio', JSON.stringify({ removeTattoo: false, tattoo: [...tattoosFor(s, c).values()], accID: -1 }));
    p.triggerEvent('mouse_set', true);
    return true;
  }
  return false;
}

/** Vorschau: nur dieses eine Tattoo (Bestand: ClearDecorations + SetCustomization mit einer Dekoration) */
export function previewTattoo(target: IvPlayer, collection: number, overlay: number): boolean {
  if (!knownTattoos.has(tattooKey(collection, overlay))) return false;
  target.setShared('decorations', [{ collection: collection | 0, overlay: overlay | 0 }]);
  return true;
}

/**
 * 13.12.2026: Kaufsperre je Charakter. Die Prüfung auf ein vorhandenes Tattoo liest c.skin.deco, addTattoo ergänzt es
 * aber erst nach dem awaiteten INSERT – zwei schnelle tattoo_buy hätten sonst beide bezahlt.
 */
const buyingTattoo = new Set<number>();

export async function buyTattoo(p: IvPlayer, c: Character, tattooId: number): Promise<void> {
  if (buyingTattoo.has(c.characterId)) return;
  buyingTattoo.add(c.characterId);
  try {
    await buyTattooLocked(p, c, tattooId);
  } finally {
    buyingTattoo.delete(c.characterId);
  }
}

async function buyTattooLocked(p: IvPlayer, c: Character, tattooId: number): Promise<void> {
  for (const s of tattooShops.values()) {
    if (p.distanceTo(pos(s)) > TATTOO_RANGE) continue;
    const t = tattoosFor(s, c).get(tattooId);
    if (t) {
      if (c.moneyHand - t.tattooPrice < 0) {
        notify(p, 'red', 'Tattostudio', 'Du hast nicht genug Geld dabei!');
      } else {
        // Audit 12.12.2026: vorhandenes Tattoo nicht erneut berechnen; Geld nur bei erfolgreichem Speichern
        if (c.skin.deco.some((d) => (d.collection >>> 0) === (t.tattooCollection >>> 0) && (d.overlay >>> 0) === (t.tattooOverlay >>> 0))) {
          notify(p, 'red', 'Tattostudio', 'Dieses Tattoo hast du bereits!');
          break;
        }
        c.handTransaction('Tattoo gekauft!', -t.tattooPrice);
        try {
          await addTattoo(db(), c, t.tattooCollection, t.tattooOverlay);
        } catch (e) {
          c.handTransaction('Tattoo erstattet', t.tattooPrice);
          log.error('Tattoo nicht gespeichert – erstattet', e);
          notify(p, 'red', 'Tattostudio', 'Das Tattoo konnte nicht gestochen werden, Geld erstattet.');
          break;
        }
        notify(p, 'green', 'Tattostudio', 'Du hast das Tattoo gekauft!');
        if (s.ownerBusinessId > 0) {
          await businessBankTransaction(s.ownerBusinessId, 'Tattoo stechen', t.tattooPrice * TATTOO_BUSINESS_SHARE, c.characterId).catch((e) => log.error('Tattoo-Anteil nicht gebucht', e));
        }
      }
    }
    break;
  }
  applySkin(p, c);
}

/* ---------- Registrierung ---------- */
export function registerStudios(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  setBarberEditSink(barberEdit);
  onPressE('tattoo', pressETattoo);
  onPressE('barber', pressEBarber);

  const color = arg.int(0, LIMITS.hairColor);
  onClient('barber_setHairColor', [color, color] as const, (p, a, b) => setHairColor(p, a, b));
  // Bestand: (price) – der Preis wird hier berechnet
  onClient('barber_complete', [arg.optional(arg.num(), 0)] as const, withChar((p, c) => completeBarber(p, c)));

  const hash = arg.num(0, 4_294_967_295);
  onClient('tattoo_show', [hash, hash] as const, (p, collection, overlay) => {
    previewTattoo(p, collection, overlay);
  });
  onClient('tattoo_show_other', [hash, hash, arg.int(1)] as const, (p, collection, overlay, accId) => {
    const target = players.byAccount(accId);
    if (!target || target.dimension !== p.dimension || target.distanceTo(p.position) > TATTOO_OTHER_RANGE) return;
    previewTattoo(target, collection, overlay);
  });
  onClient('tattoo_buy', [arg.int(0)] as const, withChar(buyTattoo));
}

/** Für Tests */
export function barberRow(r: Row): Barber {
  return { id: n(r.id), x: n(r.x), y: n(r.y), z: n(r.z), name: String(r.name ?? ''), price: n(r.price), ownerBusinessId: n(r.ownerBusinessID), hairs: [] };
}
