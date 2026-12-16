/**
 * AUTH-03 – Aussehen eines Freemode-Charakters (Port von Handler/Characters/CharacterSkin.cs
 * und den characterCreator*Data-Klassen aus Objects/Character.cs).
 * Reine Datenlogik ohne FiveM-Natives: wird vom Server (Laden/Speichern/Prüfen) und vom Client (Anwenden) genutzt.
 */

export interface HeadOverlay {
  index: number;
  opacity: number;
  color: number;
  secondaryColor: number;
}
export interface Variation {
  drawable: number;
  texture: number;
}
export interface Decoration {
  collection: number;
  overlay: number;
}

export interface Appearance {
  /** true = männlich (wie characters.gender im Bestand: 1 = Male, 0 = Female). */
  gender: boolean;
  mother: number;
  father: number;
  shape: number;
  skin: number;
  hairPrimary: number;
  hairSecondary: number;
  eyeColor: number;
  faceFeature: number[];
  headOverlay: Record<number, HeadOverlay>;
  cloth: Record<number, Variation>;
  prop: Record<number, Variation>;
  deco: Decoration[];
}

export const FACE_FEATURE_COUNT = 20;
export const HEAD_OVERLAY_COUNT = 13;
/** Komponenten 1–11 (0 = Kopf wird über die Head-Blend gesteuert). */
export const CLOTH_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
export const PROP_SLOTS = [0, 1, 2, 6, 7] as const;

/** Grenzen für Clientwerte (GTA-Wertebereiche; großzügig gewählt, damit Mod-Kleidung möglich bleibt). */
export const LIMITS = {
  parent: 45,
  eyeColor: 31,
  hairColor: 63,
  overlayIndex: 254,
  overlayColor: 63,
  drawable: 1000,
  texture: 50,
} as const;

/** Konstruktor von CharacterSkin: Standardwerte vor dem Laden aus der DB. */
export function defaultAppearance(gender = true): Appearance {
  const headOverlay: Record<number, HeadOverlay> = {};
  for (let i = 0; i < HEAD_OVERLAY_COUNT; i++) headOverlay[i] = { index: 0, opacity: 0, color: 0, secondaryColor: 0 };
  const cloth: Record<number, Variation> = {};
  for (const s of CLOTH_SLOTS) cloth[s] = { drawable: 0, texture: 0 };
  const prop: Record<number, Variation> = {};
  for (const s of PROP_SLOTS) prop[s] = { drawable: -1, texture: -1 };
  return {
    gender,
    mother: 0,
    father: 0,
    shape: 0.5, // CREATORELTERN 16.12.2026: Ähnlichkeit/Hautton Standard 50/50 (Bestand 0)
    skin: 0.5,
    hairPrimary: 0,
    hairSecondary: 0,
    eyeColor: 0,
    faceFeature: new Array<number>(FACE_FEATURE_COUNT).fill(0),
    headOverlay,
    cloth,
    prop,
    deco: [],
  };
}

/** Tiefe Kopie (shared-Code läuft ohne DOM-/Node-Typen, daher kein structuredClone). */
export function cloneAppearance(a: Appearance): Appearance {
  return JSON.parse(JSON.stringify(a)) as Appearance;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Ganzzahl im Bereich oder null. */
function intIn(v: unknown, min: number, max: number): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return isNum(n) && Number.isInteger(n) && n >= min && n <= max ? n : null;
}
/** Prozentwert 0–100 aus dem Creator (Schieberegler) → 0..1; Gesichtszüge -100..100 → -1..1. */
function percent(v: unknown, min: number): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return isNum(n) ? clamp(n, min, 100) * 0.01 : 0;
}

/* ---------- Einzeländerungen (createChar_set*) ---------- */

export function isValidFaceFeature(id: number, value: number): boolean {
  return Number.isInteger(id) && id >= 0 && id < FACE_FEATURE_COUNT && Number.isFinite(value) && value >= -1 && value <= 1;
}
export function isValidOverlayId(id: number): boolean {
  return Number.isInteger(id) && id >= 0 && id < HEAD_OVERLAY_COUNT;
}
export function isValidClothSlot(id: number): boolean {
  return Number.isInteger(id) && id >= 0 && id <= 11;
}

/** createChar_setHeadOverlay: Bestand setzt die Deckkraft auf 0, wenn Index 0 („None“) gewählt ist. */
export function makeOverlay(index: number, transparency: number, primary: number, secondary: number): HeadOverlay {
  return { index, opacity: index === 0 ? 0 : clamp(transparency, 0, 1), color: primary, secondaryColor: secondary };
}

/* ---------- Gesamtdaten aus dem Creator (createChar_sendNewData) ---------- */

/** Reihenfolge der Gesichtszüge (CharacterCreatorEvent.createChar_sendNewData: Index 0–19). */
export const FACE_FEATURE_KEYS = [
  'noseWidth',
  'noseBottomHeight',
  'noseTipLength',
  'noseBridgeDepth',
  'noseTipHeight',
  'noseBroken',
  'browHeight',
  'browDepth',
  'cheekboneHeight',
  'cheekboneWidth',
  'cheekboneDepth',
  'eyeSize',
  'lipThickness',
  'jawWidth',
  'jawShape',
  'chinHeight',
  'chinDepth',
  'chinWidth',
  'chinIndent',
  'neckWidth',
] as const;

export interface CreatorPayload {
  appearance: { eyeColorSelected?: unknown; hairListSelected?: unknown; primaryColor?: unknown; secondaryColor?: unknown };
  face: Partial<Record<(typeof FACE_FEATURE_KEYS)[number], unknown>>;
  parents: { selectedMother?: unknown; selectedFather?: unknown; resemblace?: unknown; skinTone?: unknown };
  marks: Record<string, unknown>;
  makeup: Record<string, unknown>;
  age: Record<string, unknown>;
}

/**
 * Überträgt die sechs Creator-Objekte auf ein Aussehen (Port von createChar_sendNewData).
 * Ungültige Einzelwerte behalten den bisherigen Wert (Bestand: Absturz der Deserialisierung bzw. Übernahme ungeprüfter Werte).
 */
export function applyCreatorPayload(base: Appearance, p: CreatorPayload): Appearance {
  const a = cloneAppearance(base);
  FACE_FEATURE_KEYS.forEach((k, i) => {
    a.faceFeature[i] = percent(p.face?.[k], -100);
  });

  const overlay = (id: number, sel: unknown, transp: unknown, prim: unknown, sec: unknown) => {
    const index = intIn(sel, 0, LIMITS.overlayIndex);
    if (index === null) return;
    a.headOverlay[id] = {
      index,
      opacity: percent(transp, 0),
      color: intIn(prim, 0, LIMITS.overlayColor) ?? 0,
      secondaryColor: intIn(sec, 0, LIMITS.overlayColor) ?? 0,
    };
  };
  const m = p.marks ?? {};
  const mk = p.makeup ?? {};
  const ag = p.age ?? {};
  overlay(0, m.blemishesSelected, m.blemishesTransparency, 0, 0);
  overlay(3, ag.wrinkleSelected, ag.transparency, ag.primaryColor, ag.secondaryColor);
  overlay(4, mk.makeupSelected, mk.makeupTransparency, mk.makeupPrimary, mk.makeupSecondary);
  overlay(7, m.sunDamageSelected, m.sunDamageTransparency, 0, 0);
  overlay(8, mk.lipstickSelected, mk.lipstickTransparency, mk.lipstickPrimary, mk.lipstickSecondary);
  overlay(9, m.frecklesSelected, m.frecklesTransparency, 0, 0);

  const ap = p.appearance ?? {};
  a.eyeColor = intIn(ap.eyeColorSelected, 0, LIMITS.eyeColor) ?? a.eyeColor;
  const hair = intIn(ap.hairListSelected, 0, LIMITS.drawable);
  if (hair !== null) a.cloth[2] = { drawable: hair, texture: 0 };
  a.hairPrimary = intIn(ap.primaryColor, 0, LIMITS.hairColor) ?? a.hairPrimary;
  a.hairSecondary = intIn(ap.secondaryColor, 0, LIMITS.hairColor) ?? a.hairSecondary;

  const pa = p.parents ?? {};
  a.father = intIn(pa.selectedFather, 0, LIMITS.parent) ?? a.father;
  a.mother = intIn(pa.selectedMother, 0, LIMITS.parent) ?? a.mother;
  a.shape = percent(pa.resemblace, 0);
  a.skin = percent(pa.skinTone, 0);
  return a;
}

/**
 * Daten für createChar_setLoadedData (Schönheitsklinik, YesNoEvent.yesNo_enterClinical).
 * Korrigiert gegenüber dem Bestand: dort wurde `(int)wert * 100` gerechnet (Nachkommastellen gingen verloren,
 * fast alle Werte wurden 0) und browHeight/browDepth waren vertauscht. Siehe KNOWN_ISSUES AUTH-03-B1/B2.
 */
export function toCreatorData(a: Appearance) {
  const pct = (v: number) => Math.round(v * 100);
  const facefeatures = Object.fromEntries(FACE_FEATURE_KEYS.map((k, i) => [k, pct(a.faceFeature[i] ?? 0)]));
  const o = (id: number) => a.headOverlay[id] ?? { index: 0, opacity: 0, color: 0, secondaryColor: 0 };
  return {
    facefeatures,
    parents: { selectedFather: a.father, selectedMother: a.mother, resemblace: pct(a.shape), skinTone: pct(a.skin) },
    appearance: { eyeColorSelected: a.eyeColor, hairListSelected: a.cloth[2]?.drawable ?? 0, primaryColor: a.hairPrimary, secondaryColor: a.hairSecondary },
    age: { wrinkleSelected: o(3).index, primaryColor: o(3).color, secondaryColor: o(3).secondaryColor, transparency: pct(o(3).opacity) },
    makeup: {
      lipstickPrimary: o(8).color,
      lipstickSecondary: o(8).secondaryColor,
      lipstickSelected: o(8).index,
      lipstickTransparency: pct(o(8).opacity),
      makeupPrimary: o(4).color,
      makeupSecondary: o(4).secondaryColor,
      makeupSelected: o(4).index,
      makeupTransparency: pct(o(4).opacity),
    },
    marks: {
      frecklesSelected: o(9).index,
      frecklesTransparency: pct(o(9).opacity),
      blemishesSelected: o(0).index,
      blemishesTransparency: pct(o(0).opacity),
      sunDamageSelected: o(7).index,
      sunDamageTransparency: pct(o(7).opacity),
    },
  };
}

/** Preis der Schönheitsoperation (createChar_sendNewData): Stufen nach Level, max. 400.000, am 7. März 1 $. */
export function surgeryPrice(level: number, now: Date = new Date()): number {
  if (now.getDate() === 7 && now.getMonth() === 2) return 1;
  let price = 0;
  if (level <= 5) price = level * 2500;
  else if (level <= 10) price = level * 5000;
  else price = level * 8000;
  return Math.min(price, 400_000);
}

/** Nummern-/ID-Vergabe aus Character.saveSkin und Character.createPhoneNumber. */
export function bankIdFor(characterId: number): string {
  return `LS-${100000 + characterId}`;
}
export function phoneNumberFor(characterId: number): number {
  return 557699 + characterId;
}

/** Farbtyp für SetPedHeadOverlayColor: 1 = Haarfarben (Bart, Augenbrauen, Brusthaar), 2 = Make-up-Farben. */
export function overlayColorType(id: number): 0 | 1 | 2 {
  if (id === 1 || id === 2 || id === 10) return 1;
  if (id === 4 || id === 5 || id === 8) return 2;
  return 0;
}
