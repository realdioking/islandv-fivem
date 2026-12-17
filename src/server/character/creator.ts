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
import { arg, parseArgs, type ArgSpec } from '../../shared/validation';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { players, type IvPlayer } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { fractionBankTransaction } from '../fraction/bank';
import { hooks } from '../core/hooks';
import { characterOf, type Character } from './character';
import { applySkin, MODEL_FEMALE, MODEL_MALE, saveAppearance, setPedModel } from './skin';
import { beginTutorialForNewCharacter } from './tutorial';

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

export type AppearanceEditMode = 'create' | 'surgery' | 'barber' | 'recreate';
const EDIT_KEY = 'appearanceEdit';
const INTRO_KEY = 'introActive';

/** Beauty-Klinik/Creator-Raum und Ausgänge aus dem Bestand. */
export const CREATE_ROOM = { x: 402.8664, y: -996.4108, z: -99.00027, heading: 180.2 } as const;
/**
 * 15.12.2026 (Betreibermeldung: Kopf steckt in der Decke): CREATE_ROOM ist Körpermitte aus dem Bestand – der Client
 * stellt den Ped nach dem Modellwechsel auf den Boden; Suche knapp über z, damit sie nicht die Decke trifft.
 */
export const CREATE_ROOM_AT = { ...CREATE_ROOM, ground: true, probe: 0.5 } as const;
export const CLINIC_EXIT = { x: -463.47964, y: -294.8194, z: 34.91078 } as const;
export const NEW_PLAYER_SPAWN = { x: -1083.931, y: -2720.181, z: 0.2918, heading: 220.0903 } as const;
/** FractionHandler-ID, die 10 % der Operationskosten erhält (Bestand: Var.fraction[1]). */
export const SURGERY_FRACTION_ID = 1;
/** 13.12.2026: Anteil der Schönheitsoperation für die SAMD-Fraktionskasse live über /settings (Bestand 10 %) */
const S_SURGERY_SHARE = defineSetting({ key: 'surgery.fractionSharePercent', label: 'Schönheitsklinik: Anteil für die SAMD-Kasse (%)', category: 'Charakter', type: 'int', default: 10, min: 0, max: 100, hint: 'Preis selbst nach Visum (shared/appearance.ts surgeryPrice)' });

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

/** Geprüfte Änderungs-Handler je Event – auch für das Paket beim Abschluss (createChar_package) */
const editHandlers = new Map<string, { specs: readonly ArgSpec<unknown>[]; fn: (p: IvPlayer, c: Character, ...a: any[]) => void }>();
/** Phase 4: so viele Einträge kann ein vollständiges Aussehen höchstens haben (Eltern, Augen, 20 Gesicht, Haarfarbe, Overlays, Kleidung) */
export const PACKAGE_MAX_ENTRIES = 80;
const PACKAGE_EVENTS = new Set(['createChar_setParents', 'createChar_setEye', 'createChar_setFace', 'createChar_setHaircolor', 'createChar_setHeadOverlay', 'createChar_setCloth']);

/** Handler, der nur während einer Aussehens-Bearbeitung läuft. */
function onEdit<S extends readonly ArgSpec<unknown>[]>(name: string, specs: S, fn: (p: IvPlayer, c: Character, ...a: any[]) => void): void {
  editHandlers.set(name, { specs, fn });
  onClient(name, specs, (p, ...args) => {
    const c = characterOf(p);
    const mode = editMode(p);
    if (!c || !mode) return;
    if (mode === 'barber') return barberSink?.(name, p, c, args as unknown[]);
    // Audit 12.12.2026: in der Klinik sendet der Client keine Einzelwerte (nur createChar_sendNewData) – sonst gratis Aussehen/Kleidung
    if (mode === 'surgery') return;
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
  c.editReturn = { ...CLINIC_EXIT }; // Disconnect in der Klinik: Spawn am Ausgang statt im Creator-Raum
  p.dimension = 100 + c.accountId;
  setPedModel(p, c.gender ? MODEL_MALE : MODEL_FEMALE, CREATE_ROOM_AT);
  p.triggerEvent('iv:skin:component', 3, c.gender ? 0 : 15, 0);
  p.position = CREATE_ROOM;
  p.heading = CREATE_ROOM.heading;
  beginAppearanceEdit(p, 'surgery');
  p.triggerEvent('stats_setVisible', false);
  p.triggerEvent('window_show', 'CreateChar');
  p.triggerEvent('mouse_set', true);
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

/** 12.12.2026: Charaktere, deren Abschluss gerade gespeichert wird (gegen doppeltes „Fertig“) */
const completing = new Set<number>();

/**
 * 12.12.2026: Creator nach fehlgeschlagenem Speichern wieder öffnen. Das Vue-Fenster schließt sich bei „Fertig“
 * selbst; der Server kennt die ganze Auswahl und gibt sie als Startwert zurück (wie bei der Neuerstellung).
 */
function reopenCreator(p: IvPlayer, c: Character): void {
  if (!c.online) return;
  p.triggerEvent('window_show', 'CreateChar');
  p.triggerEvent('mouse_set', true);
  p.triggerEvent('createChar_setRecreateData', JSON.stringify({ ...toCreatorData(c.skin), gender: c.gender ? 1 : 0 }));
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

/** Paket prüfen und anwenden; liefert den Grund bei Ablehnung (dann wird nichts übernommen) */
export function applyPackage(p: IvPlayer, c: Character, raw: string): string | null {
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    return 'kein JSON';
  }
  if (!Array.isArray(list) || list.length > PACKAGE_MAX_ENTRIES) return 'keine Liste oder zu lang';
  const checked: { fn: (p: IvPlayer, c: Character, ...a: any[]) => void; args: unknown[] }[] = [];
  for (const entry of list) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !Array.isArray(entry[1])) return 'ungültiger Eintrag';
    const h = PACKAGE_EVENTS.has(entry[0]) ? editHandlers.get(entry[0]) : undefined;
    if (!h) return `unbekanntes Event ${String(entry[0]).slice(0, 40)}`;
    try {
      checked.push({ fn: h.fn, args: parseArgs(h.specs, entry[1]) as unknown[] });
    } catch (e) {
      return `${entry[0]}: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  for (const e of checked) e.fn(p, c, ...e.args);
  return null;
}

export function registerCharacterCreator(): void {
  // Offener Neuerstellungs-Auftrag (z. B. nach Disconnect) nach dem Spawn fortsetzen
  hooks.characterSpawned.add('appearance-reset', (p) => {
    const c = characterOf(p);
    if (!c || !c.appearanceReset) return;
    setTimeout(() => {
      if (characterOf(p) === c && c.online && !editMode(p) && !c.dead && !c.adminJail && !c.cpjail && !c.inPrison) startRecreate(c);
    }, 2000);
  });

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

  /*
   * Phase 4 (ROADMAP Creator „ein geprüftes Paket statt Event je Regler“): Der Client zeigt Änderungen nur lokal und
   * schickt beim Abschluss ein Paket aus denselben Events. Jeder Eintrag läuft durch dieselbe Argumentprüfung und
   * denselben Handler wie das Einzel-Event; ist ein Eintrag ungültig, wird das ganze Paket verworfen.
   * Nur Ersterstellung und Neuerstellung (Klinik und Friseur haben eigene Abläufe).
   */
  onClient(
    'createChar_package',
    [arg.str(20_000)] as const,
    (p, raw) => {
      const c = characterOf(p);
      const mode = editMode(p);
      if (!c || (mode !== 'create' && mode !== 'recreate')) return;
      const result = applyPackage(p, c, raw);
      if (result) log.warn(`Creator-Paket von ${p.accountName ?? p.id} verworfen: ${result}`);
    },
    { cost: 5 },
  );

  // Charakter fertig erstellt → speichern, Telefonnummer/Bank-ID vergeben, Intro zeigen
  onClient('createChar_complete', [], async (p) => {
    const c = characterOf(p);
    if (c && editMode(p) === 'recreate') return finishRecreate(p, c);
    if (!c || editMode(p) !== 'create' || c.created) return;
    // 12.12.2026: erst speichern, dann Creator beenden/teleportieren. Scheitert das Speichern, bleibt der Spieler im
    // Creator-Raum, das Fenster öffnet sich mit seiner Auswahl erneut und „Fertig“ kann wiederholt werden
    // (finishCreation: eine Transaktion, nur Upserts, Bank-ID/Nummer fest je Charakter-ID → idempotent).
    if (completing.has(c.characterId)) return; // Doppelklick während des Speicherns
    completing.add(c.characterId);
    try {
      await finishCreation(c);
    } catch (e) {
      log.error(`Charakter ${c.characterId} konnte nicht abgeschlossen werden`, e);
      reopenCreator(p, c);
      notify(p, 'red', 'Charakter', 'Speichern fehlgeschlagen, bitte erneut auf Fertig klicken. Bleibt der Fehler, melde dich beim Support.', 15);
      return;
    } finally {
      completing.delete(c.characterId);
    }
    beginTutorialForNewCharacter(c); // 12.12.2026: Einsteiger-Tutorial nach dem Intro (character/tutorial.ts)
    if (!c.online) return; // während des Speicherns getrennt: der nächste Login spawnt normal
    endAppearanceEdit(p);
    p.triggerEvent('window_close');
    p.triggerEvent('chat_enable');
    p.triggerEvent('freeze_set', false);
    p.triggerEvent('mouse_disable');
    p.triggerEvent('radar_enable');
    p.position = NEW_PLAYER_SPAWN;
    p.heading = NEW_PLAYER_SPAWN.heading;
    p.dimension = 1;
    // 13.12.2026: lifecycle setzt spawned=false bis setStats – das läuft nur für bestehende Charaktere. Ohne dieses
    // Flag lieferte positionToSave die ganze erste Sitzung null (Position/Leben/Weste wurden nie gespeichert).
    c.spawned = true;
    applySkin(p, c);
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
    // STARTER 17.12.2026: Startpaket nach dem Intro (Meldung sonst hinter der Intro-Kamera); bricht das Intro ab,
    // holt der nächste Spawn es nach (economy/starter.ts, einmal je Account)
    void hooks.characterCreated.run(p);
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
      await fractionBankTransaction(SURGERY_FRACTION_ID, (price * S_SURGERY_SHARE.get()) / 100).catch((e) => log.error('Fraktionsanteil der Operation nicht gebucht', e));
      c.skin = applyCreatorPayload(c.skin, { appearance, face, parents, marks, makeup, age } as CreatorPayload);
      await saveAppearance(db(), c.characterId, c.skin).catch((e) => log.error(`Aussehen von Charakter ${c.characterId} nicht gespeichert`, e));
      c.editReturn = null; // Audit 12.12.2026: sonst speicherte jede Sicherung den Klinikausgang ohne Leben/Weste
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
    // Audit 12.12.2026: Zombie, Häftling und Admin-/Spy-Kleidung nicht per Client-Event zurücksetzen
    if (c.isZombie || c.inPrison || c.aduty || c.invisible) return;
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
    if (c.isZombie || c.inPrison || c.aduty || c.invisible) return; // Audit 12.12.2026
    applySkin(target, c);
  });
}

/* ---------- Charakter neu erstellen (Team, Betreiberwunsch 12.12.2026) ---------- */

const RETURN_DIMENSION_KEY = 'recreateReturnDimension';
const CLOTH_BACKUP_KEY = 'recreateCloth';
/** Haare (Komponente 2) werden im Creator neu gewählt; Kleidung bleibt wie gekauft */
const RECREATE_KEEPS_NEW_SLOT = 2;

/**
 * Ordnet die Neuerstellung an: bisheriges Aussehen als JSON sichern (characters.appearance_backup), Auftrag merken
 * (übersteht Disconnect) und den Creator mit dem aktuellen Aussehen als Startwert öffnen. Kostenlos, kein Intro,
 * Telefonnummer/Bankkonto bleiben. Liefert eine Fehlermeldung oder null.
 */
export async function orderRecreate(c: Character): Promise<string | null> {
  const p = c.player;
  if (!c.online || !c.loaded || !c.created) return 'Der Spieler ist nicht vollständig eingeloggt!';
  if (editMode(p)) return 'Der Spieler bearbeitet gerade sein Aussehen!';
  if (c.dead || c.adminJail || c.cpjail || c.inPrison) return 'Der Spieler ist bewusstlos oder im Gefängnis!';
  if (!c.appearanceReset) {
    await db().execute('UPDATE `characters` SET `appearance_reset` = 1, `appearance_backup` = ? WHERE `id` = ?', [JSON.stringify(c.skin), c.characterId]);
    c.appearanceReset = true;
  }
  startRecreate(c);
  return null;
}

function startRecreate(c: Character): void {
  const p = c.player;
  const pos = p.position;
  c.editReturn = { x: pos.x, y: pos.y, z: pos.z };
  p.data.set(RETURN_DIMENSION_KEY, p.dimension);
  p.data.set(CLOTH_BACKUP_KEY, JSON.stringify(c.skin.cloth));
  p.dimension = 100 + c.accountId;
  setPedModel(p, c.gender ? MODEL_MALE : MODEL_FEMALE, CREATE_ROOM_AT);
  p.position = CREATE_ROOM;
  p.heading = CREATE_ROOM.heading;
  beginAppearanceEdit(p, 'recreate');
  p.triggerEvent('stats_setVisible', false);
  p.triggerEvent('window_show', 'CreateChar');
  // Ohne vorheriges Fenster (Befehl vom Team, Fortsetzen nach dem Spawn) gab es sonst keinen Mauszeiger
  p.triggerEvent('mouse_set', true);
  p.triggerEvent('radar_disable');
  p.triggerEvent('createChar_setRecreateData', JSON.stringify({ ...toCreatorData(c.skin), gender: c.gender ? 1 : 0 }));
  notify(p, 'yellow', 'Charakter', 'Das Team hat angeordnet, dass du das Aussehen deines Charakters neu erstellst. Deine Kleidung, Nummer und dein Konto bleiben erhalten.', 20);
}

async function finishRecreate(p: IvPlayer, c: Character): Promise<void> {
  // Kleidung bleibt wie vorher – nur die Frisur kommt aus dem Creator
  const raw = p.data.get(CLOTH_BACKUP_KEY);
  if (typeof raw === 'string') {
    const before = JSON.parse(raw) as Character['skin']['cloth'];
    const hair = c.skin.cloth[RECREATE_KEEPS_NEW_SLOT];
    c.skin.cloth = { ...before };
    if (hair) c.skin.cloth[RECREATE_KEEPS_NEW_SLOT] = hair;
  }
  try {
    await db().transaction(async (tx) => {
      await saveAppearance(tx, c.characterId, c.skin);
      await tx.execute('UPDATE `characters` SET `appearance_reset` = 0 WHERE `id` = ?', [c.characterId]);
    });
  } catch (e) {
    log.error(`Neuerstellung von Charakter ${c.characterId} konnte nicht gespeichert werden`, e);
    notify(p, 'red', 'Charakter', 'Dein Aussehen konnte nicht gespeichert werden. Bitte versuche es erneut oder melde dich beim Support.');
    p.triggerEvent('window_show', 'CreateChar');
    p.triggerEvent('createChar_setRecreateData', JSON.stringify({ ...toCreatorData(c.skin), gender: c.gender ? 1 : 0 }));
    return;
  }
  c.appearanceReset = false;
  endAppearanceEdit(p);
  const back = c.editReturn ?? CLINIC_EXIT;
  const dimension = Number(p.data.get(RETURN_DIMENSION_KEY) ?? 0);
  c.editReturn = null;
  p.data.delete(RETURN_DIMENSION_KEY);
  p.data.delete(CLOTH_BACKUP_KEY);
  p.triggerEvent('window_close');
  p.triggerEvent('chat_enable');
  p.triggerEvent('freeze_set', false);
  p.triggerEvent('mouse_disable');
  p.triggerEvent('radar_enable');
  p.dimension = dimension;
  p.position = back;
  applySkin(p, c);
  restoreHud(p);
  notify(p, 'green', 'Charakter', 'Dein neues Aussehen wurde gespeichert!');
}

/** Team: Aussehen aus der Sicherung vor der letzten Neuerstellung wiederherstellen (online oder offline) */
export async function restoreAppearanceBackup(characterId: number, online?: Character): Promise<boolean> {
  const [row] = await db().query<{ appearance_backup: string | null }>('SELECT `appearance_backup` FROM `characters` WHERE `id` = ? LIMIT 1', [characterId]);
  if (!row?.appearance_backup) return false;
  const skin = JSON.parse(row.appearance_backup) as Character['skin'];
  await db().transaction(async (tx) => {
    await saveAppearance(tx, characterId, skin);
    await tx.execute('UPDATE `characters` SET `appearance_reset` = 0 WHERE `id` = ?', [characterId]);
  });
  if (online) {
    online.skin = skin;
    online.appearanceReset = false;
    if (!editMode(online.player)) applySkin(online.player, online);
  }
  return true;
}

function leaveClinic(p: IvPlayer, c: Character): void {
  endAppearanceEdit(p);
  c.editReturn = null;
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
