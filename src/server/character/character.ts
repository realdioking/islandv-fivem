import { defaultAppearance, type Appearance } from '../../shared/appearance';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import type { Queryable, Row } from '../core/db';
import { logMoney } from '../core/gamelog';
import { CharacterInventory } from '../inventory/character-inventory';
import { CharacterWeapons } from '../weapons/character-weapons';
import { PoliceInformation } from '../police/information';
import type { IvPlayer, Vec3 } from '../core/player';
import { dbBool as bool } from '../core/db-values';
import { roundMoney } from '../../shared/math';
import { setCharacterIdResolver } from '../core/logger';

/**
 * Port des Kerns von Handler/Characters/CharacterHandler.cs (Felder, Laden, Speichern, Geld).
 * Inventar, Waffen, Kontakte, Chats, Kleidung, Crimes usw. werden mit ihren Systemen portiert
 * (siehe docs/STATUS.md) und hängen sich über hooks.characterLoaded ein.
 */

const num = (v: unknown, fallback: number): number => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? fallback : Number(v));
const str = (v: unknown, fallback: string): string => (v === null || v === undefined ? fallback : String(v));
const date = (v: unknown): Date | null => parseDbDate(v);

/** DateTime.Now im JSON des Bestands: lokale Zeit ohne Zeitzone (der Kontoauszug zerlegt "YYYY-MM-DDTHH:mm:ss") */
export function localIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Phase 1b Teil 2: jede Geldbuchung (Anti-Cheat Wirtschaft meldet sich hier an, ohne Import-Zyklus) */
export const moneyListeners = new Set<(c: Character, amount: number, title: string) => void>();

export class Character {
  // --- Identität ---
  accountId: number;
  characterId: number;
  player: IvPlayer;
  birthDate = '12.12.2000';
  firstname = 'Unbekannt';
  lastname = 'Unbekannt';
  createdDate = '';
  pedId = 0;
  /** true = männlich, false = weiblich (Bestand: Character.getGender „1 = Male || 0 = Female“). */
  gender = false;
  created = false;
  /** CharacterSkin – wird in lifecycle.loadCharacter aus der DB geladen (character/skin.ts). */
  skin: Appearance = defaultAppearance();
  flightMode = false;
  wallpaperId = 0;

  // --- Werte ---
  health = 100;
  armor = 0;
  level = 1;
  exp = 0;
  thirstLevel = 100;
  foodLevel = 100;
  trainingLevel = 100;
  /** TRAIN2 19.12.2026: erfolgreiche Übungen seit der letzten Erhöhung (je 3 → +5) */
  trainingProgress = 0;
  /** TRAIN2: Erhöhungen am Tag `trainingDay` (höchstens 3 je Tag) */
  trainingGains = 0;
  /** TRAIN2: Tag (JJJJ-MM-TT) des Zählers `trainingGains`, '' = nie */
  trainingDay = '';
  /** TRAIN2: Tag des letzten Tagesabbaus (JJJJ-MM-TT), '' = noch nie gerechnet */
  trainingDecayDay = '';
  /**
   * Gesamtprüfung 13.12.2026: Abklingzeit Essen/Trinken als Zeitstempel (ms) statt Bool + setTimeout. Vorher hob der
   * Timer einer früheren, kürzeren Pause eine spätere, längere auf (z. B. Zigarette 5 min nach Essen 15 min → Hunger
   * sank wieder nach 5 min). Infinity = gesperrt, bis der Charakter geladen ist (wie das bisherige `true`).
   */
  cooldownDrinkUntil = Infinity;
  cooldownEatUntil = Infinity;
  /** Kompatibel zum bisherigen Bool-Feld: lesen = Pause läuft; setzen true = unbefristet, false = aufheben */
  get cooldownDrink(): boolean {
    return Date.now() < this.cooldownDrinkUntil;
  }
  set cooldownDrink(on: boolean) {
    this.cooldownDrinkUntil = on ? Infinity : 0;
  }
  get cooldownEat(): boolean {
    return Date.now() < this.cooldownEatUntil;
  }
  set cooldownEat(on: boolean) {
    this.cooldownEatUntil = on ? Infinity : 0;
  }
  /** Gesamtprüfung 13.12.2026: Pause verlängern, nie verkürzen (max aus alter und neuer Endzeit) */
  startEatCooldown(ms: number, now = Date.now()): void {
    this.cooldownEatUntil = Math.max(this.cooldownEatUntil, now + ms);
  }
  startDrinkCooldown(ms: number, now = Date.now()): void {
    this.cooldownDrinkUntil = Math.max(this.cooldownDrinkUntil, now + ms);
  }
  partnerPayday = 0;
  /** characters.dailyBonus – Restsekunden bis zum Tagesbonus (SaveThreads.checkDailyBonus) */
  dailyBonusTime = 0;
  usedDailyBonus = false;
  paydayTime = 3600;
  doubleXpUntil: Date | null = null;
  doubleFarmingUntil: Date | null = null;
  doublePaydayUntil: Date | null = null;
  moneyHand = 0;
  moneyBank = 0;
  workedMoney = 0;
  bankId = '';
  x = 0;
  y = 0;
  z = 0;
  drunkLevel = 0;
  teamspeakId = '';

  // --- Sperren / Lizenzen ---
  frakInvite: Date | null = null;
  frakSperre: Date | null = null;
  suspend: Date | null = null;
  licenseSperreCar: Date | null = null;
  licenseSperreTruck: Date | null = null;
  licenseSperreBike: Date | null = null;
  licenseSperreBoat: Date | null = null;
  licenseSperrePlaneA: Date | null = null;
  licenseSperrePlaneB: Date | null = null;
  licenseSperreWeapon: Date | null = null;
  licenseSperreTransport: Date | null = null;
  /** Jagdschein-Sperre (V052, 13.12.2026) */
  licenseSperreHunting: Date | null = null;
  car = false;
  truck = false;
  bike = false;
  boat = false;
  planeA = false;
  planeB = false;
  weapon = false;
  firstAid = false;
  transport = false;
  /** Jagdschein (V052, 13.12.2026) */
  hunting = false;

  // --- Fraktion / Job ---
  fractionId = 0;
  fracRank = 0;
  duty = false;
  specialduty = false;
  fracFight = false;
  /** inventory_dropgun-Sperre (2 s) */
  dropGun = false;
  jobId = 0;
  inJob = false;
  dienstnummer = '';
  gtf = false;
  fmedic = false;
  swatchief = false;
  hrtchief = false;
  sfchief = false;
  secrservchief = false;
  /** Commander der Sondereinheit der eigenen Fraktion (V062, fraction/special-unit.ts) */
  unitCommander = false;
  swatcn = '';
  hrtcn = '';
  sfcn = '';
  secrservcn = '';
  isLeitstelle = false;
  civilduty = false;
  civildutyActive = false;
  civildutyFirstName: string | null = null;
  civildutyLastName: string | null = null;

  // --- Gefängnis / Tod ---
  cuffed = false;
  policeCuffed = false;
  prisonTime = 0;
  inPrison = false;
  inPrisonX = 0;
  inPrisonY = 0;
  inPrisonZ = 0;
  inPrisonCell = 0;
  dead = false;
  deathTime = 0;
  respawnTime = 0;
  respawn = false;
  revived = false;
  deathLocation: Vec3 | null = null;
  /** SMG-Gummigeschoss: 30 s Liegen statt Tod */
  smgKnockdown = false;
  /** player_updateRagdollStatus */
  isRagdolled = false;
  /** im RTW/Krankenhaus in Behandlung (menu_ped_putInRTW) */
  lsmdTreatment = false;
  /** Halloween-Event */
  isZombie = false;
  adminJail = false;
  adminJailTime: Date | null = null;
  adminJailReason: string | null = null;
  adminJailOldX = 0;
  adminJailOldY = 0;
  adminJailOldZ = 0;
  cpjail = false;
  cpjailCheckpointsTotal = 0;
  cpjailCheckpointsDone = 0;
  cpjailReason: string | null = null;
  cpjailOldX = 0;
  cpjailOldY = 0;
  cpjailOldZ = 0;
  cpjailLastCheckpointTime: Date | null = null;

  // --- Besitz ---
  phoneNumber = 0;
  ownHouse = -1;
  storageAmount = 0;
  healthInsurance = false;
  inBusiness = false;
  /** Angeln läuft (ECO-06) – Handy gesperrt, PressF2Event */
  isFishing = false;
  businessId = 0;
  marriedCharacterId = 0;
  /** Hochzeit: Zustimmung und Partner während der Eheschließung (nicht gespeichert) */
  weddingAccept = false;
  weddingCharacterId = 0;
  masked = false;
  /** Animations-Slots anim1–anim9 (IDs; das Animationssystem löst sie später auf). */
  animationSlots: number[] = [];
  /** Gespeicherter Laufstil (characters.walkingStyle, V013); „none“ = keiner */
  walkingStyle = 'none';
  /** Team hat „Charakter neu erstellen“ angeordnet (characters.appearance_reset, V015) */
  appearanceReset = false;
  /**
   * Rückkehrort während einer Aussehens-Bearbeitung (Creator-Raum, Klinik): gespeichert wird dieser Ort statt des
   * Raums, damit ein Disconnect den Spieler nicht im Creator-Raum (Dimension 0) spawnen lässt.
   */
  editReturn: Vec3 | null = null;
  /**
   * Einsteiger-Tutorial (characters.tutorialStep, 12.12.2026): null = nichts offen (Altbestand, abgeschlossen),
   * 0 = übersprungen (Startbelohnung noch offen, /tutorial beginnt neu), 1–7 = aktueller Schritt des ersten Durchlaufs.
   */
  tutorialStep: number | null = null;

  // --- Laufzeitstatus (nicht persistiert) ---
  online = true;
  loaded = false;
  newLogin = true;
  invisible = false;
  noClip = false;
  aduty = false;
  // --- Admin/Chat (PLY-07) ---
  /** aShowName (Namen über Köpfen; ab Adminlevel 4 im Admindienst) */
  showName = false;
  /** /showmsg – Admin-Log-Meldungen anzeigen */
  showAdminMSG = false;
  /** /togglechat – Team-/Admin-Chat anzeigen (Bestand: Standard true) */
  toggleChat = true;
  /** player_chatOpen */
  chatOpen = false;
  /** Rücksprungpunkt für /back (gesetzt von /ai, /goto, /gotopos, /stp) */
  supportLocation: Vec3 | null = null;
  /** Support-Chat (wird vom Admin-Laptop geöffnet, ADM-01) */
  supportChat = false;
  supportAccountName = '';
  // --- Animation / Tasten (PLY-06, Kern von CharacterHandler.playAnimation) ---
  animation = false;
  animationLoop = false;
  itemUse = false;
  /** ECANCEL 15.12.2026: Zeitpunkt des letzten E-Abbruchs (press_eWeste) – das E desselben Tastendrucks startet nichts neu */
  eCancelAt = 0;
  currentAnimDict: string | null = null;
  currentAnimName: string | null = null;
  /** CharacterHandler.Task – Zähler, mit dem laufende Item-Aktionen abgebrochen werden */
  task = 0;
  /** J – Helm (Bestand: Standard true) */
  helmed = true;
  /** H – Hände hoch */
  handUp = false;
  /** Sack über dem Kopf (Entführung, folgt mit dem Item-System) */
  sack = false;
  activity = 0;
  inPaintball = false;
  inInterior = false;
  inBasement = false;
  inHouseId = -1;
  inBusinessTower = false;
  inStorageId = -1;
  /** FRA-01: Fraktions-ID der betretenen Basis bzw. ID des Eingangs (-1 = keine) */
  inFractionBase = -1;
  inFractionBaseId = -1;
  inVehicleTest = false;
  /** vehicle_enterCheck: steigt gerade ein (5 s) */
  enterVehicle = false;
  inCamper = false;
  /** Fahrzeug-ID des betretenen Campers (FRA-02, -1 = keiner) */
  camperId = -1;
  /** Beim Disconnect erfasste Position (der Ped kann beim asynchronen Speichern schon entfernt sein). */
  lastKnownPosition: Vec3 | null = null;
  /** Freie Ablage für Systeme, die noch nicht portiert sind (vermeidet ungetypte Zusatzfelder). */
  readonly ext = new Map<string, unknown>();
  /** Taschen- und Rucksack-Inventar (INV-01) */
  readonly inv: CharacterInventory;
  /** Waffen (WEAPON, `weapons/`) */
  readonly weapons: CharacterWeapons;
  /** pdInformation (character_lspd_information) */
  readonly pdInformation = new PoliceInformation();

  constructor(player: IvPlayer, accountId: number, characterId: number) {
    this.player = player;
    this.accountId = accountId;
    this.characterId = characterId;
    this.inv = new CharacterInventory(player, characterId);
    this.weapons = new CharacterWeapons(this);
  }

  get fullName(): string {
    return `${this.firstname} ${this.lastname}`;
  }

  /** Spaltenzuordnung aus loadCharacterInformations (Standardwerte bei NULL unverändert übernommen). */
  applyCharacterRow(r: Row): void {
    this.pedId = num(r.ped, 0);
    this.gender = bool(r.gender);
    this.birthDate = str(r.birthDate, '12.12.2000');
    this.firstname = str(r.firstname, 'Unbekannt');
    this.lastname = str(r.lastname, 'Unbekannt');
    this.createdDate = str(r.createdDate, '');
    this.moneyHand = roundMoney(num(r.moneyHand, 0));
    this.moneyBank = roundMoney(num(r.moneyBank, 0));
    this.bankId = str(r.bankID, '');
    this.health = num(r.health, 100);
    this.armor = num(r.armor, 0);
    this.level = num(r.level, 1);
    this.foodLevel = num(r.food, 100);
    this.thirstLevel = num(r.thirst, 100);
    this.trainingLevel = num(r.trainingLevel, 100);
    this.trainingProgress = num(r.training_progress, 0);
    this.trainingGains = num(r.training_gains, 0);
    this.trainingDay = str(r.training_day, '');
    this.trainingDecayDay = str(r.training_decay_day, '');
    this.exp = num(r.exp, 0);
    this.paydayTime = num(r.paydayTime, 3600);
    this.created = bool(r.created);
    this.workedMoney = roundMoney(num(r.workedMoney, 0));
    this.x = num(r.x, 0);
    this.y = num(r.y, 0);
    this.z = num(r.z, 0);
    this.frakInvite = date(r.frakInvite);
    this.frakSperre = date(r.frakSperre);
    this.suspend = date(r.suspend);
    this.licenseSperreCar = date(r.licenseSperreCar);
    this.licenseSperreTruck = date(r.licenseSperreTruck);
    this.licenseSperreBike = date(r.licenseSperreBike);
    this.licenseSperreBoat = date(r.licenseSperreBoat);
    this.licenseSperrePlaneA = date(r.licenseSperrePlaneA);
    this.licenseSperrePlaneB = date(r.licenseSperrePlaneB);
    this.licenseSperreWeapon = date(r.licenseSperreWeapon);
    this.licenseSperreTransport = date(r.licenseSperreTransport);
    this.licenseSperreHunting = date(r.licenseSperreHunting);
    this.doubleXpUntil = date(r.double_xp_until);
    this.doubleFarmingUntil = date(r.double_farming_until);
    this.doublePaydayUntil = date(r.double_payday_until);
    if (r.fractionID !== null && r.fractionID !== undefined) this.fractionId = num(r.fractionID, 0);
    this.fracRank = num(r.fracRank, 0);
    this.duty = bool(r.duty);
    this.specialduty = bool(r.specialduty);
    this.prisonTime = num(r.prisonTime, 0);
    this.inPrison = bool(r.inPrison);
    this.inPrisonX = num(r.inPrisonX, 0);
    this.inPrisonY = num(r.inPrisonY, 0);
    this.inPrisonZ = num(r.inPrisonZ, 0);
    this.inPrisonCell = num(r.inPrisonCell, 0);
    this.dead = bool(r.dead);
    this.deathTime = num(r.deathTime, 0);
    this.respawnTime = num(r.respawnTime, 0);
    this.respawn = bool(r.respawn);
    this.car = bool(r.car);
    this.truck = bool(r.truck);
    this.bike = bool(r.bike);
    this.boat = bool(r.boat);
    this.planeA = bool(r.planeA);
    this.planeB = bool(r.planeB);
    this.weapon = bool(r.weapon);
    this.firstAid = bool(r.firstAid);
    this.transport = bool(r.transport);
    this.hunting = bool(r.hunting);
    this.phoneNumber = num(r.phoneNumber, 0);
    this.masked = bool(r.masked);
    this.revived = bool(r.revived);
    this.ownHouse = num(r.ownHouse, -1);
    this.jobId = num(r.jobID, 0);
    this.flightMode = bool(r.flightMode);
    this.partnerPayday = roundMoney(num(r.partnerPayday, 0));
    this.dailyBonusTime = num(r.dailyBonus, 0);
    this.usedDailyBonus = num(r.usedDailyBonus, 0) === 1;
    this.healthInsurance = bool(r.healthInsurance);
    this.inBusiness = bool(r.inBusiness);
    if (r.businessID !== null && r.businessID !== undefined) this.businessId = num(r.businessID, 0);
    if (r.marriedCharacterID !== null && r.marriedCharacterID !== undefined) this.marriedCharacterId = num(r.marriedCharacterID, 0);
    this.drunkLevel = num(r.drunkLevel, 0);
    this.dienstnummer = str(r.dienstnummer, '');
    this.gtf = bool(r.gtf);
    this.fmedic = bool(r.fmedic);
    this.swatchief = bool(r.swatchief);
    this.hrtchief = bool(r.hrtchief);
    this.sfchief = bool(r.sfchief);
    this.secrservchief = bool(r.secrservchief);
    this.unitCommander = bool(r.unit_commander);
    this.swatcn = str(r.swatcn, '');
    this.hrtcn = str(r.hrtcn, '');
    this.sfcn = str(r.sfcn, '');
    this.secrservcn = str(r.secrservcn, '');
    if ('civilduty' in r) this.civilduty = bool(r.civilduty);
    if ('civilduty_active' in r) this.civildutyActive = bool(r.civilduty_active);
    if ('civilduty_firstname' in r) this.civildutyFirstName = r.civilduty_firstname == null ? null : String(r.civilduty_firstname);
    if ('civilduty_lastname' in r) this.civildutyLastName = r.civilduty_lastname == null ? null : String(r.civilduty_lastname);
    this.applyJailColumns(r);
    this.animationSlots = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => num(r[`anim${i}`], 0));
    this.walkingStyle = typeof r.walkingStyle === 'string' && r.walkingStyle !== '' ? r.walkingStyle : 'none';
    this.appearanceReset = num(r.appearance_reset, 0) === 1;
    // 12.12.2026: ohne Spalte (ALTER noch nicht eingespielt) oder NULL → wie Altbestand, kein Tutorial offen
    this.tutorialStep = r.tutorialStep === null || r.tutorialStep === undefined ? null : num(r.tutorialStep, 0);
  }

  /**
   * AdminJail-/CPJail-Spalten. Im Bestand zuerst aus `characters`, danach vom Account überschrieben.
   * Die Account-Spalten haben im Dump abweichende Typen (z. B. adminjail VARCHAR, adminjailreason FLOAT);
   * der Bestand fing Lesefehler still ab – hier wird nur übernommen, was sich sinnvoll lesen lässt.
   */
  applyJailColumns(r: Row): void {
    const g = (k: string): unknown => {
      for (const key of Object.keys(r)) if (key.toLowerCase() === k.toLowerCase()) return r[key];
      return undefined;
    };
    const has = (k: string) => g(k) !== undefined;
    if (has('adminJail') && g('adminJail') !== null) this.adminJail = bool(g('adminJail'));
    if (has('adminJailTime')) this.adminJailTime = date(g('adminJailTime'));
    if (has('adminJailReason')) this.adminJailReason = g('adminJailReason') == null ? null : String(g('adminJailReason'));
    if (has('adminJailOldX')) this.adminJailOldX = num(g('adminJailOldX'), 0);
    if (has('adminJailOldY')) this.adminJailOldY = num(g('adminJailOldY'), 0);
    if (has('adminJailOldZ')) this.adminJailOldZ = num(g('adminJailOldZ'), 0);
    if (has('cpjail') && g('cpjail') !== null) this.cpjail = bool(g('cpjail'));
    if (has('cpjailCheckpointsTotal') && g('cpjailCheckpointsTotal') !== null) this.cpjailCheckpointsTotal = num(g('cpjailCheckpointsTotal'), 0);
    if (has('cpjailCheckpointsDone') && g('cpjailCheckpointsDone') !== null) this.cpjailCheckpointsDone = num(g('cpjailCheckpointsDone'), 0);
    if (has('cpjailReason')) this.cpjailReason = g('cpjailReason') == null ? null : String(g('cpjailReason'));
    if (has('cpjailOldX')) this.cpjailOldX = num(g('cpjailOldX'), 0);
    if (has('cpjailOldY')) this.cpjailOldY = num(g('cpjailOldY'), 0);
    if (has('cpjailOldZ')) this.cpjailOldZ = num(g('cpjailOldZ'), 0);
  }

  /** loadCharacterInformations: Charakterzeile + account-gebundener Knast. */
  async loadFromDb(q: Queryable): Promise<boolean> {
    const rows = await q.query('SELECT * FROM `characters` WHERE `id` = ? LIMIT 1', [this.characterId]);
    const row = rows[0];
    if (!row) return false;
    this.applyCharacterRow(row);
    try {
      const acc = await q.query(
        'SELECT `adminJail`, `adminJailTime`, `adminJailReason`, `adminJailOldX`, `adminJailOldY`, `adminJailOldZ`, `cpjail`, `cpjailCheckpointsTotal`, `cpjailCheckpointsDone`, `cpjailReason`, `cpjailOldX`, `cpjailOldY`, `cpjailOldZ` FROM `account` WHERE `id` = ? LIMIT 1',
        [this.accountId],
      );
      if (acc[0]) this.applyJailColumns(acc[0]);
    } catch {
      /* Account-Spalten evtl. nicht vorhanden – wie Bestand still ignorieren */
    }
    return true;
  }

  /** Parameter der beiden Stat-UPDATEs aus saveStats (ohne Waffen – folgt mit WEAPON-System). */
  statsUpdate(): { sql: string; params: (string | number | null)[] }[] {
    const d = (v: Date | null) => (v ? toDbDateTime(v) : null);
    const r = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;
    const out = [
      {
        sql: 'UPDATE `characters` SET `food` = ?, `thirst` = ?, `drunkLevel` = ?, `marriedCharacterID` = ?, `paydayTime` = ?, `exp` = ?, `level` = ?, `moneyHand` = ?, `moneyBank` = ?, `double_xp_until` = ?, `double_farming_until` = ?, `double_payday_until` = ? WHERE `id` = ?',
        params: [
          this.foodLevel,
          this.thirstLevel,
          r(this.drunkLevel, 2),
          this.marriedCharacterId === 0 ? null : this.marriedCharacterId,
          this.paydayTime,
          this.exp,
          this.level,
          r(this.moneyHand, 4),
          r(this.moneyBank, 4),
          d(this.doubleXpUntil),
          d(this.doubleFarmingUntil),
          d(this.doublePaydayUntil),
          this.characterId,
        ] as (string | number | null)[],
      },
    ];
    if (!this.inPaintball) {
      out.push({
        sql: 'UPDATE `characters` SET `flightMode` = ?, `jobID` = ?, `healthInsurance` = ?, `ownHouse` = ?, `respawn` = ?, `respawnTime` = ?, `revived` = ?, `masked` = ?, `fracRank` = ?, `fractionID` = ?, `deathTime` = ?, `cuffed` = ?, `inPrisonCell` = ?, `inPrison` = ?, `prisonTime` = ?, `dead` = ?, `duty` = ?, `specialduty` = ?, `workedMoney` = ? WHERE `id` = ?',
        params: [
          +this.flightMode,
          this.jobId,
          +this.healthInsurance,
          this.ownHouse,
          +this.respawn,
          this.respawnTime,
          +this.revived,
          +this.masked,
          this.fracRank,
          this.fractionId === 0 ? null : this.fractionId,
          this.deathTime,
          +this.cuffed,
          this.inPrisonCell,
          +this.inPrison,
          this.prisonTime,
          +this.dead,
          +this.duty,
          +this.specialduty,
          r(this.workedMoney, 2),
          this.characterId,
        ],
      });
      const pos = this.positionToSave();
      if (pos) {
        if (pos.withVitals) {
          out.push({
            sql: 'UPDATE `characters` SET `x` = ?, `y` = ?, `z` = ?, `health` = ?, `armor` = ? WHERE `id` = ?',
            params: [r(pos.x, 4), r(pos.y, 4), r(pos.z, 4), this.health, this.armor, this.characterId],
          });
        } else {
          out.push({ sql: 'UPDATE `characters` SET `x` = ?, `y` = ?, `z` = ? WHERE `id` = ?', params: [r(pos.x, 4), r(pos.y, 4), r(pos.z, 4), this.characterId] });
        }
      }
    }
    return out;
  }

  /** Positionslogik aus saveStats: in Interiors/Tests/Fights wird die Position nicht gespeichert. */
  positionToSave(): (Vec3 & { withVitals: boolean }) | null {
    // Audit 12.12.2026: vor dem Setzen der gespeicherten Position (setStats) stünde hier der Login-Strand
    if (!this.spawned) return null;
    if (this.inInterior || this.inBasement || this.inStorageId > 0 || this.inHouseId > 0 || this.inBusinessTower) return null;
    if (this.inVehicleTest || this.fracFight || this.inCamper) return null;
    let p: Vec3;
    if (this.editReturn) return { ...this.editReturn, withVitals: false };
    if (this.lastKnownPosition) p = this.lastKnownPosition;
    else {
      try {
        p = this.player.position;
      } catch {
        return null;
      }
    }
    if (p.x === 0 || p.y === 0 || p.z === 0) return null;
    if (this.dead && !this.revived) {
      if (!this.deathLocation) return null;
      return { ...this.deathLocation, withVitals: false };
    }
    // Bestand speichert die Position nur, solange der Spieler online ist; beim Disconnect wird hier die
    // unmittelbar vorher erfasste Position verwendet, damit der letzte Stand (max. 10 s) nicht verloren geht.
    if (!this.online && !this.lastKnownPosition) return null;
    return { ...p, withVitals: true };
  }

  /** Zuletzt geschriebene Parameter je Stat-UPDATE (PERF-02: unveränderte Zeilen nicht erneut schreiben) */
  private readonly lastSavedStats = new Map<string, string>();

  /**
   * saveStats inkl. Waffen (aktiver Satz in seinen Speicher-Satz, dann SaveWeaponsToDatabase).
   * onlyChanged: nur UPDATEs mit geänderten Werten (regelmäßiges Speichern); ohne Option wird alles geschrieben
   * (Disconnect, Neustart, Vollspeicherung). activity: false, wenn log_activity gesammelt geschrieben wird.
   */
  async saveStats(q: Queryable, now: Date = new Date(), opts: { onlyChanged?: boolean; activity?: boolean } = {}): Promise<void> {
    for (const u of this.statsUpdate()) {
      const key = JSON.stringify(u.params);
      if (opts.onlyChanged && this.lastSavedStats.get(u.sql) === key) continue;
      await q.execute(u.sql, u.params);
      this.lastSavedStats.set(u.sql, key);
    }
    if (!this.inPaintball) {
      this.weapons.commitActive();
      await this.weapons.save(q);
    }
    if (opts.activity === false) return;
    await q.execute(
      'INSERT INTO `log_activity` (`characterID`, `day`, `month`, `year`, `time`) VALUES (?, ?, ?, ?, 8) ON DUPLICATE KEY UPDATE `time` = `time` + 8',
      [this.characterId, now.getDate(), now.getMonth() + 1, now.getFullYear()],
    );
  }

  /** setStats: Gesundheit/Rüstung/Position nach dem Spawn setzen. */
  /** false zwischen Laden und setStats (lifecycle setzt es beim Login zurück) */
  spawned = true;
  setStats(): void {
    this.spawned = true;
    this.player.setHealth(this.health);
    this.player.armor = this.armor;
    this.player.position = { x: this.x, y: this.y, z: this.z + 0.76 };
  }

  /** bankTransaction(title, amount): Betrag kann negativ sein (Abbuchung). Prüfungen liegen beim Aufrufer. */
  bankTransaction(title: string, amount: number, showAtmHistory = true): void {
    assertFinite(amount);
    amount = roundMoney(amount);
    this.moneyBank += amount;
    for (const l of moneyListeners) l(this, amount, title);
    if (showAtmHistory) this.atmHistory.push({ title, amount, time: localIso(new Date()) });
    logMoney(this.characterId, this.moneyBank, amount, `${this.fullName}(${this.player.accountName ?? ''})${title}`, true);
  }

  /** handTransaction(title, amount) inkl. stats_setMoney. */
  handTransaction(title: string, amount: number): void {
    assertFinite(amount);
    amount = roundMoney(amount);
    this.moneyHand += amount;
    for (const l of moneyListeners) l(this, amount, title);
    logMoney(this.characterId, this.moneyHand, amount, title, false);
    this.player.triggerEvent('stats_setMoney', this.moneyHand);
  }

  /** CharacterHandler.atm: Kontoauszug der Sitzung (nur im Speicher, wie im Bestand) */
  readonly atmHistory: { title: string; amount: number; time: string }[] = [];

  /** exitHouseAndJumppoint: 6 s nach Interior-/Sprungpunkt-Teleport keine Flyhack-Meldung (AntiCheatEvent) */
  exitPointUntil = 0;
  get exitPoint(): boolean {
    return Date.now() < this.exitPointUntil;
  }
  exitHouseAndJumppoint(): void {
    this.exitPointUntil = Date.now() + 6000;
  }

  shortFreeze(): void {
    this.player.triggerEvent('player_freezePosition');
    setTimeout(() => this.player.triggerEvent('player_unfreezePosition'), 1500);
  }
  longFreeze(): void {
    this.player.triggerEvent('player_freezePosition');
    setTimeout(() => this.player.triggerEvent('player_unfreezePosition'), 5500);
  }
}

function assertFinite(n: number): void {
  if (!Number.isFinite(n)) throw new RangeError('Ungültiger Geldbetrag');
}

/** Var.character: aktive Charaktere je Account-ID. */
export const characters = new Map<number, Character>();

export function characterOf(player: IvPlayer): Character | undefined {
  return player.accountId === null ? undefined : characters.get(player.accountId);
}

// Gesamtprüfung 13.12.2026: strukturierte Event-Logs (core/events) nennen die Charakter-ID; core darf character.ts
// nicht importieren (Abhängigkeitsrichtung), daher meldet sich der Auflöser hier beim Logger an.
setCharacterIdResolver((accountId) => characters.get(accountId)?.characterId);
