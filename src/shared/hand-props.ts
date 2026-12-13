/**
 * Gegenstände in der Hand passend zur Öffnungsanimation (Betreiberwunsch 13.12.2026: „Beim rausholen des handys oder
 * des tablets soll es passend zu der animation in der handy sichtbar sein.“).
 *
 * Der Bestand (RageMP) spielte beim Öffnen von Handy (F2) und Tablet/Laptop (F3) nur die Animation – ohne Objekt in der
 * Hand. Server und Client teilen sich diese Tabelle: der Server prüft beim Anmelden des vernetzten Objekts das Modell,
 * der Client hängt es an den Knochen und überwacht die Animation.
 *
 * Knochen: PH_R_Hand (28422) bzw. PH_L_Hand (60309) sind die „Prop-Handle“-Knochen, auf die GTA-Szenario-Animationen
 * ihre Gegenstände ausrichten. Beim Handy (Szenario WORLD_HUMAN_STAND_MOBILE) sitzt das Modell darum ohne Versatz
 * richtig; das Tablet hält die Bus-Fahrgast-Animation in der linken Hand – Versatz/Drehung wie in verbreiteten
 * FiveM-Tablet-Skripten für diese Animationsfamilie. Feinjustierung nur ingame möglich (Werte hier zentral).
 */
export type HandPropKind = 'phone' | 'tablet';

export interface HandPropDef {
  /** Modellname (Client: GetHashKey; Server prüft das angemeldete Objekt gegen denselben Hash) */
  model: string;
  /** Ped-Knochen-ID (GetPedBoneIndex) */
  bone: number;
  offset: readonly [number, number, number];
  rotation: readonly [number, number, number];
  /** Animation, zu der das Objekt gehört – endet sie, wird das Objekt entfernt */
  animDict: string;
  animName: string;
}

export const HAND_PROPS: Readonly<Record<HandPropKind, HandPropDef>> = {
  // server/phone/apps.ts PHONE_ANIM
  phone: {
    model: 'prop_npc_phone_02',
    bone: 28422,
    offset: [0, 0, 0],
    rotation: [0, 0, 0],
    animDict: 'amb@world_human_stand_mobile@male@text@idle_a',
    animName: 'idle_a',
  },
  // server/laptop/core.ts ANIM
  tablet: {
    model: 'prop_cs_tablet',
    bone: 60309,
    offset: [0.03, 0.002, 0],
    rotation: [10, 160, 0],
    animDict: 'amb@code_human_in_bus_passenger_idles@female@tablet@idle_a',
    animName: 'idle_a',
  },
};

export function isHandPropKind(v: unknown): v is HandPropKind {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(HAND_PROPS, v);
}

/** Abstand der Überwachung, solange ein Objekt in der Hand ist (kein Dauer-Tick: läuft nur in dieser Zeit) */
export const HAND_PROP_CHECK_MS = 250;
/** So lange darf die Animation nach dem Anhängen noch fehlen (Animations-Dictionary lädt asynchron) */
export const HAND_PROP_ANIM_GRACE_MS = 1500;

/** Zustand des eigenen Peds, den die Überwachung pro Prüfung erhebt */
export interface HandPropPedState {
  /** aktueller PlayerPedId() ist noch der Ped, an dem das Objekt hängt */
  samePed: boolean;
  objectExists: boolean;
  dead: boolean;
  cuffed: boolean;
  ragdoll: boolean;
  /** sitzt in einem Fahrzeug oder steigt gerade ein */
  inVehicle: boolean;
  playingAnim: boolean;
  /** ms seit dem Anhängen */
  sinceAttach: number;
}

/**
 * Muss das Objekt weg? Grund als Text (Protokoll/Tests) oder null, wenn es bleiben darf.
 * Tod, Fesseln, Ragdoll, Einsteigen und Abbruch der Animation entfernen es; die fehlende Animation erst nach der
 * Ladezeit-Toleranz.
 */
export function handPropRemoveReason(s: HandPropPedState): string | null {
  if (!s.samePed) return 'Ped gewechselt';
  if (!s.objectExists) return 'Objekt fehlt';
  if (s.dead) return 'tot';
  if (s.cuffed) return 'gefesselt';
  if (s.ragdoll) return 'Ragdoll';
  if (s.inVehicle) return 'Fahrzeug';
  if (!s.playingAnim && s.sinceAttach >= HAND_PROP_ANIM_GRACE_MS) return 'Animation beendet';
  return null;
}
