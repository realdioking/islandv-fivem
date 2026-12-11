import {
  applyCreatorPayload,
  bankIdFor,
  isValidClothSlot,
  isValidFaceFeature,
  isValidOverlayId,
  LIMITS,
  makeOverlay,
  phoneNumberFor,
  surgeryPrice,
  toCreatorData,
  type CreatorPayload,
} from '../../shared/appearance';
import { arg, type ArgSpec } from '../../shared/validation';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { players, type IvPlayer } from '../core/player';
import { fractionBankTransaction } from '../fraction/bank';
import { characterOf, type Character } from './character';
import { applySkin, MODEL_FEMALE, MODEL_MALE, saveAppearance, setPedModel } from './skin';

/**
 * AUTH-03 – Port von RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs, RemoteEvent/Character/CharacterEvent.cs,
 * Objects/NewPlayer.cs (Intro) sowie Character.saveSkin/createPhoneNumber.
 *
 * Absicherung gegenüber dem Bestand (dort waren alle Events jederzeit aufrufbar):
 * - Aussehen ändern nur in einer vom Server geöffneten Bearbeitung (Creator, Schönheitsklinik, Friseur).
 * - createChar_complete nur für noch nicht erstellte Charaktere, createChar_sendNewData/createChar_exit nur in der Klinik.
 * - complete_intro nur nach dem Intro (sonst Teleport an den Flughafen von überall).
 */
const log = createLogger('character:creator');

export type AppearanceEditMode = 'create' | 'surgery' | 'barber';
const EDIT_KEY = 'appearanceEdit';
const INTRO_KEY = 'introActive';

/** Beauty-Klinik/Creator-Raum und Ausgänge aus dem Bestand. */
export const CREATE_ROOM = { x: 402.8664, y: -996.4108, z: -99.00027, heading: 180.2 } as const;
export const CLINIC_EXIT = { x: -463.47964, y: -294.8194, z: 34.91078 } as const;
export const NEW_PLAYER_SPAWN = { x: -1083.931, y: -2720.181, z: 0.2918, heading: 220.0903 } as const;
/** FractionHandler-ID, die 10 % der Operationskosten erhält (Bestand: Var.fraction[1]). */
export const SURGERY_FRACTION_ID = 1;

export function beginAppearanceEdit(p: IvPlayer, mode: AppearanceEditMode): void {
  p.data.set(EDIT_KEY, mode);
}
export function endAppearanceEdit(p: IvPlayer): void {
  p.data.delete(EDIT_KEY);
}
function editMode(p: IvPlayer): AppearanceEditMode | undefined {
  return p.data.get(EDIT_KEY) as AppearanceEditMode | undefined;
}

/** Friseur (WRL-05): merkt sich die Auswahl, statt das Aussehen sofort zu ändern (Zahlung erst danach). */
export type BarberEditSink = (name: string, p: IvPlayer, c: Character, args: unknown[]) => void;
let barberSink: BarberEditSink | undefined;
export function setBarberEditSink(fn: BarberEditSink): void {
  barberSink = fn;
}

/** Handler, der nur während einer Aussehens-Bearbeitung läuft. */
function onEdit<S extends readonly ArgSpec<unknown>[]>(name: string, specs: S, fn: (p: IvPlayer, c: Character, ...a: any[]) => void): void {
  onClient(name, specs, (p, ...args) => {
    const c = characterOf(p);
    const mode = editMode(p);
    if (!c || !mode) return;
    if (mode === 'barber') return barberSink?.(name, p, c, args as unknown[]);
    fn(p, c, ...(args as unknown[]));
  });
}

/**
 * YesNoEvent.yesNo_enterClinical (angenommen) – Einstieg in die Schönheitsklinik.
 * Wird vom Krankenhaus-/YesNo-System aufgerufen (PLY-08/PLY-02); der Preis wird hier serverseitig berechnet,
 * im Bestand kam er als Argument vom Client zurück (SEC: manipulierbar).
 */
export function openSurgery(p: IvPlayer): boolean {
  const c = characterOf(p);
  if (!c || editMode(p)) return false;
  const price = surgeryPrice(c.level);
  if (c.moneyBank - price < 0) {
    notify(p, 'red', 'Schönheitsklinik', `Du hast nicht genug Geld auf deinem Konto! Kosten: $${price}`);
    return false;
  }
  p.dimension = 100 + c.accountId;
  setPedModel(p, c.gender ? MODEL_MALE : MODEL_FEMALE, { ...CREATE_ROOM, heading: CREATE_ROOM.heading });
  p.triggerEvent('iv:skin:component', 3, c.gender ? 0 : 15, 0);
  p.position = CREATE_ROOM;
  p.heading = CREATE_ROOM.heading;
  beginAppearanceEdit(p, 'surgery');
  p.triggerEvent('stats_setVisible', false);
  p.triggerEvent('window_show', 'CreateChar');
  p.triggerEvent('radar_disable');
  p.triggerEvent('createChar_setLoadedData', JSON.stringify(toCreatorData(c.skin)));
  return true;
}

/** NewPlayer.showIntro – Kamerafahrt mit Texten über das InformationText-Fenster. */
const INTRO = [
  { texts: ['Herzlich Willkommen auf IslandV. Um dir den Einstieg zu erleichtern, zeigen wir dir einige unserer wichtigsten Locations auf der Insel.'], x: -156.4248, xx: -165.20326, y: -517.5125, yy: 215.60286, z: 307.9313, zz: 123.45159 },
  { texts: ['Hier siehst du unsere Stadthalle. Dort kannst du einen Job annehmen oder dein eigenes Unternehmen gründen und somit dein eigener Chef sein.'], x: -507.48843, xx: -552.3508, y: -270.68155, yy: -191.11392, z: 67.98819, zz: 42.822834 },
  {
    texts: [
      'Du stehst auf schnelle Autos? Dann bist du hier beim Luxus Autohändler genau richtig. Schau einfach vorbei und lass dir vom Verkäufer sein aktuelles Angebot zeigen.',
      'Das Angebot der Händler ändert sich am 01. und 15. eines Monats.',
      'Schaut auch bei den anderen Fahrzeughändlern auf der Insel vorbei und macht euch einen Überblick über die vielfältigen Angebote. Kleiner Tipp: Schaut euch die Apps auf eurem Handy genau an.',
    ],
    x: -113.24975, xx: -36.710125, y: -1132.8319, yy: -1101.9885, z: 49.54638, zz: 26.422352,
  },
  {
    texts: [
      'Folgst du dem Trend oder kreierst du deinen eigenen? Im Kleidungsladen kannst du dir dein Outfit ganz nach deinen Wünschen zusammenstellen.',
      'Wenn du etwas passendes gefunden hast, pack es in den Einkaufwagen und bezahle es am Ende.',
      'Zieh deine gekaufte Kleidung direkt in der Umkleide an oder warte bis du zu Hause bist.',
    ],
    x: 397.691, xx: 421.98062, y: -811.0335, yy: -807.3447, z: 40.661545, zz: 29.491127,
  },
  {
    texts: [
      'Du wirst bedroht oder siehst das jemand Hilfe benötigt, dann solltest du nicht zögern und mithilfe deines Handys einen Dispatch an das Police Department senden.',
      'Wenn du für Recht und Ordnung auf den Straßen sorgen möchtest, dann schau direkt beim PD vorbei und bewirb dich vor Ort. Ein super Gehalt und schnelle Aufstiegschancen sind hier garantiert.',
    ],
    x: 390.78748, xx: 445.6662, y: -944.7147, yy: -986.08466, z: 60.783054, zz: 35.931095,
  },
  {
    texts: [
      'Du bist krank, hattest einen Unfall oder hast dich verletzt? Ruf einen Sanitäter über dein Handy oder fahre direkt zum Medical Department. Die ausgebildeten Fachkräfte werden sich deiner annehmen und haben bislang jeden wieder zusammengeflickt.',
      'Du hast bereits Erfahrung mit Dr. Bibber gesammelt und Menschen zu helfen steht für dich an erster Stelle? Das MD freut sich auf deine Bewerbung.',
    ],
    x: 234.23058, xx: 308.1649, y: -561.9165, yy: -586.68066, z: 74.13401, zz: 43.288544,
  },
  {
    texts: [
      'Was du hier erblickst ist das DMV. Hier kannst du deine Führerscheine machen und deine Fahrzeuge anmelden.',
      'Du siehst ein Fahrzeug im Parkverbot oder ohne Kennzeichen auf der Straße, dann sende dem DMV einen Dispatch und es wird sich darum gekümmert. Du möchtest beim DMV arbeiten, dann mach dich auf ein super familiäres Team und ein abwechslungsreiches Aufgabenfeld gefasst.',
    ],
    x: -834.3017, xx: -805.756, y: -1312.344, yy: -1350.0511, z: 19.089356, zz: 5.219668,
  },
  {
    texts: ['Solltest du mal zu viel Geld haben, dir dein Geld nicht mehr reichen oder du Lust am Glücksspiel hast, dann bist du hier richtig. Fordere das Glück heraus und geh als Sieger vom Tisch.'],
    x: 829.2533, xx: 899.56244, y: 126.05179, yy: 60.730953, z: 102.27079, zz: 90.00275,
  },
  {
    texts: [
      'Du hast dich entschieden dir ein Tattoo stechen zu lassen, dann schau bei einem der unzähligen Tattoo Läden vorbei und lass dir ein Tattoo stechen.',
      'Solltest du irgendwann nicht mehr zufrieden sein mit deinem Tattoo, lass es dir im Krankenhaus entfernen! Mach dafür am besten einen Termin.',
    ],
    x: 1836.5897, xx: 1863.8333, y: 3736.772, yy: 3750.1614, z: 38.810665, zz: 33.031887,
  },
  {
    texts: [
      'Nun sind wir am 24/7 angekommen. Hier kannst du dir Kleinigkeiten wie z. B. ein Handy, Funkgerät und eine Tüte Chips kaufen.',
      'Eine Tüte Chips reicht dir nicht, dann besuche auch die Restaurants und gönne dir etwas für den gehobenen Gaumen',
    ],
    x: 1723.3016, xx: 1732.8357, y: 6393.1533, yy: 6414.9375, z: 45.11211, zz: 35.03722,
  },
];

export function showIntro(p: IvPlayer): void {
  p.data.set(INTRO_KEY, true);
  p.triggerEvent('minimap_set', false);
  const first = INTRO[0]!;
  p.triggerEvent('cam_setpos', first.x, first.y, first.z, first.xx, first.yy, first.zz);
  p.triggerEvent('window_show', 'InformationText', JSON.stringify(INTRO));
}

/** Character.saveSkin + Character.createPhoneNumber in einer Transaktion. */
async function finishCreation(c: Character): Promise<void> {
  const bankId = bankIdFor(c.characterId);
  const phone = phoneNumberFor(c.characterId);
  await db().transaction(async (tx) => {
    await saveAppearance(tx, c.characterId, c.skin);
    await tx.execute('UPDATE `characters` SET `created` = 1, `bankID` = ?, `phoneNumber` = ? WHERE `id` = ?', [bankId, phone, c.characterId]);
  });
  c.created = true;
  c.bankId = bankId;
  c.phoneNumber = phone;
}

const json = <T>() => arg.json<T>(8192);

export function registerCharacterCreator(): void {
  // Kamera drehen = Spieler drehen (Bestand: Rotation.Z ± 15)
  onEdit('createChar_rightCam', [], (p) => {
    p.heading = (p.heading + 15) % 360;
  });
  onEdit('createChar_leftCam', [], (p) => {
    p.heading = (p.heading - 15 + 360) % 360;
  });

  onClient('createChar_requestGender', [], (p) => {
    const c = characterOf(p);
    if (c) p.triggerEvent('createChar_setGender', c.gender ? 1 : 0);
  });

  onEdit('createChar_setParents', [arg.int(0, LIMITS.parent), arg.int(0, LIMITS.parent), arg.num(0, 1), arg.num(0, 1)] as const, (_p, c, m: number, f: number, r: number, s: number) => {
    c.skin.mother = m;
    c.skin.father = f;
    c.skin.shape = r;
    c.skin.skin = s;
  });

  onEdit('createChar_setEye', [arg.int(0, LIMITS.eyeColor)] as const, (_p, c, eye: number) => {
    c.skin.eyeColor = eye;
  });

  onEdit('createChar_setFace', [arg.int(0, 19), arg.num(-1, 1)] as const, (_p, c, id: number, value: number) => {
    if (isValidFaceFeature(id, value)) c.skin.faceFeature[id] = value;
  });

  onEdit('createChar_setHaircolor', [arg.int(0, LIMITS.hairColor), arg.int(0, LIMITS.hairColor)] as const, (_p, c, primary: number, secondary: number) => {
    c.skin.hairPrimary = primary;
    c.skin.hairSecondary = secondary;
  });

  onEdit(
    'createChar_setHeadOverlay',
    [arg.int(0, 12), arg.int(0, LIMITS.overlayIndex), arg.num(0, 1), arg.int(0, LIMITS.overlayColor), arg.int(0, LIMITS.overlayColor)] as const,
    (_p, c, id: number, index: number, transparency: number, primary: number, secondary: number) => {
      if (isValidOverlayId(id)) c.skin.headOverlay[id] = makeOverlay(index, transparency, primary, secondary);
    },
  );

  onEdit('createChar_setCloth', [arg.int(0, 11), arg.int(0, LIMITS.drawable), arg.optional(arg.int(0, LIMITS.texture), 0)] as const, (_p, c, id: number, drawable: number, texture: number) => {
    if (isValidClothSlot(id)) c.skin.cloth[id] = { drawable, texture };
  });

  // Charakter fertig erstellt → speichern, Telefonnummer/Bank-ID vergeben, Intro zeigen
  onClient('createChar_complete', [], async (p) => {
    const c = characterOf(p);
    if (!c || editMode(p) !== 'create' || c.created) return;
    endAppearanceEdit(p);
    p.triggerEvent('window_close');
    p.triggerEvent('chat_enable');
    p.triggerEvent('freeze_set', false);
    p.triggerEvent('mouse_disable');
    p.triggerEvent('radar_enable');
    p.position = NEW_PLAYER_SPAWN;
    p.heading = NEW_PLAYER_SPAWN.heading;
    p.dimension = 1;
    applySkin(p, c);
    try {
      await finishCreation(c);
    } catch (e) {
      log.error(`Charakter ${c.characterId} konnte nicht abgeschlossen werden`, e);
      notify(p, 'red', 'Charakter', 'Dein Charakter konnte nicht gespeichert werden. Bitte melde dich beim Support.');
      return;
    }
    setTimeout(() => showIntro(p), 500);
  });

  onClient('complete_intro', [], (p) => {
    if (!p.data.get(INTRO_KEY)) return;
    p.data.delete(INTRO_KEY);
    p.triggerEvent('stats_setVisible', true);
    p.triggerEvent('minimap_set', true);
    p.triggerEvent('cam_stop');
    p.triggerEvent('moveSkyCamera', null, 'up', 1);
    p.position = NEW_PLAYER_SPAWN;
    p.heading = NEW_PLAYER_SPAWN.heading;
    p.dimension = 0;
    setTimeout(() => p.triggerEvent('moveSkyCamera', null, 'down', 1), 1500);
  });

  // Schönheitsklinik: neue Daten übernehmen und bezahlen
  onClient(
    'createChar_sendNewData',
    [json<CreatorPayload['appearance']>(), json<CreatorPayload['face']>(), json<CreatorPayload['parents']>(), json<Record<string, unknown>>(), json<Record<string, unknown>>(), json<Record<string, unknown>>()] as const,
    async (p, appearance, face, parents, marks, makeup, age) => {
      const c = characterOf(p);
      if (!c || editMode(p) !== 'surgery') return;
      const price = surgeryPrice(c.level);
      if (c.moneyBank - price < 0) {
        // Bestand prüfte nur beim Betreten; zwischenzeitlich ausgegebenes Geld führte zu negativem Konto.
        notify(p, 'red', 'Schönheitsklinik', `Du hast nicht genug Geld auf deinem Konto! Kosten: $${price}`);
        return leaveClinic(p, c);
      }
      endAppearanceEdit(p);
      c.bankTransaction('Schönheitsoperation', -price);
      await fractionBankTransaction(SURGERY_FRACTION_ID, price * 0.1).catch((e) => log.error('Fraktionsanteil der Operation nicht gebucht', e));
      c.skin = applyCreatorPayload(c.skin, { appearance, face, parents, marks, makeup, age } as CreatorPayload);
      await saveAppearance(db(), c.characterId, c.skin).catch((e) => log.error(`Aussehen von Charakter ${c.characterId} nicht gespeichert`, e));
      p.dimension = 0;
      p.position = CLINIC_EXIT;
      applySkin(p, c);
      restoreHud(p);
    },
    { cost: 5 },
  );

  onClient('createChar_exit', [], (p) => {
    const c = characterOf(p);
    if (!c || editMode(p) !== 'surgery') return;
    leaveClinic(p, c);
  });

  // CharacterEvent.cs
  onClient('character_setskin', [], (p) => {
    const c = characterOf(p);
    if (!c) return;
    // Friseur abgebrochen (Barber.vue schließt mit character_setskin): Auswahl verwerfen
    if (editMode(p) === 'barber') {
      barberSink?.('cancel', p, c, []);
      endAppearanceEdit(p);
    }
    applySkin(p, c);
  });

  onClient('character_setskin_other', [arg.int(1)] as const, (p, accId) => {
    const target = players.byAccount(accId);
    const c = target && characterOf(target);
    if (!target || !c) return;
    // Bestand: ohne Prüfung. Genutzt vom Tattoostudio für den Kunden in der Nähe.
    if (target.dimension !== p.dimension || target.distanceTo(p.position) > 15) return;
    applySkin(target, c);
  });
}

function leaveClinic(p: IvPlayer, c: Character): void {
  endAppearanceEdit(p);
  applySkin(p, c);
  p.dimension = 0;
  p.position = CLINIC_EXIT;
  restoreHud(p);
}

/** Bestand blendete Stats und Minimap beim Betreten aus und nie wieder ein (KNOWN_ISSUES AUTH-03-B3). */
function restoreHud(p: IvPlayer): void {
  p.triggerEvent('stats_setVisible', true);
  p.triggerEvent('minimap_set', true);
}
