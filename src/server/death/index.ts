import { arg } from '../../shared/validation';
import { endCall } from '../phone/calls';
import { playAnimation, stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { isAllowedSelf, selfBlocked } from '../core/self-target';
import { rpName } from '../character/lookup';
import { setPedModel } from '../character/skin';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { logDeath } from '../core/gamelog';
import { hooks, type DeathKind } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { defineSetting } from '../core/server-settings';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { every } from '../core/timers';
import { elapsedClock, KeyedJobs } from '../core/tick-clock';
import { world } from '../core/world';
import { fractionBankTransaction } from '../fraction/bank';
import { itemByName } from '../inventory/catalog';
import { radioOff } from '../inventory/item-effects';
import { forgetLastHit, lastHitOf } from '../weapons/damage';
import { dropAmmunition } from '../weapons/evidence';
import { loadHospitals, operationPoints, respawnHospital } from './hospital';
import { countHalloweenKill, rememberZombie, ZOMBIE_MODEL } from '../events/zombies';
import { addMedicCall, removeMedicCallsOf } from './medic-calls';
import { Fraction } from '../../shared/fractions';
import { MINUTES_S, quickOverride, tunedSetting } from '../core/tuning';
import { rememberDeath } from '../ops/last-death';

/**
 * PLY-02 Tod, Respawn & Krankenhaus.
 * ServerEvent/PlayerDeath.cs, CharacterHandler.setDeath/respawnCharacter/checkTime (Todesteil), Load/LoadDeath.cs,
 * MenuPlayerEvent menu_ped_stabilisate/menu_ped_revive.
 *
 * Ablauf: verletzt (deathTime, Standard 6 min) → Koma (respawnTime, zusammen 16 min) → Krankenhaus.
 * Medics stabilisieren (+3 min verletzt, −3 min Koma) und behandeln am OP-Platz mit Defibrilator.
 *
 * FiveM hat kein serverseitiges PlayerDeath: der Client meldet den Tod (iv:death:died), der Server prüft die
 * Gesundheit des Peds selbst (OneSync) und nimmt Täter und Waffe aus dem eigenen Trefferprotokoll (SEC-34).
 */
const log = createLogger('death');

export const WEAPON_SMG = 736523883;
const DEFAULT_DEATH_TIME = tunedSetting('death.injuredTime', 'Tod: verletzt (s)', 'Tod', MINUTES_S, 6 * 60, 30, { min: 1, max: 30 });
const TOTAL_TIME = tunedSetting('death.totalTime', 'Tod: bis Krankenhaus gesamt (s)', 'Tod', MINUTES_S, 16 * 60, 90, { min: 2, max: 60 });
const DEATH_REASON_TEST_S = quickOverride('Tod: verletzt je Todesursache (s)', 'deathreason.deathTime (DB)', 30);
const RESPAWN_FOOD_INSURED = 50;
const RESPAWN_FOOD_UNINSURED = 10;
/** 13.12.2026: Kosten/Verluste beim Respawn und Behandlungsgeld live über /settings (Standard = Bestand) */
const S_DEATH = {
  insuredLoss: defineSetting({ key: 'death.insuredCashLossPercent', label: 'Respawn mit Krankenversicherung: Bargeld-Abzug (%)', category: 'Tod', type: 'int', default: 50, min: 0, max: 100 }),
  uninsuredLoss: defineSetting({ key: 'death.uninsuredCashLossPercent', label: 'Respawn ohne Krankenversicherung: Bargeld-Verlust (%)', category: 'Tod', type: 'int', default: 100, min: 0, max: 100 }),
  foodInsured: defineSetting({ key: 'death.respawnFoodInsured', label: 'Respawn mit Versicherung: Essen/Trinken (%)', category: 'Tod', type: 'int', default: RESPAWN_FOOD_INSURED, min: 0, max: 100 }),
  foodUninsured: defineSetting({ key: 'death.respawnFoodUninsured', label: 'Respawn ohne Versicherung: Essen/Trinken (%)', category: 'Tod', type: 'int', default: RESPAWN_FOOD_UNINSURED, min: 0, max: 100 }),
  treatmentIncome: defineSetting({ key: 'death.treatmentFractionIncome', label: 'Behandlung durch LSMC: Gutschrift Fraktionskasse ($)', category: 'Tod', type: 'int', default: 300, min: 0, max: 100_000, hint: '0 = keine Gutschrift' }),
};
/** Standard-Spawn (Observatorium) */
const OBSERVATORY: Vec3 = { x: -427.52, y: 1116.45, z: 326.78 };
const ADMIN_JAIL_POS: Vec3 = { x: 4840.571, y: -5174.425, z: 2.0 };
/** Var.zombiePos */
export const ZOMBIE_POSITIONS: readonly Vec3[] = [
  [-118.11141, -968.17224, 27.27934], [280.88458, -489.5288, 43.24847], [129.37138, -1299.9512, 29.241571],
  [-5.3075747, -939.722, 29.36414], [720.91315, -1087.8611, 22.24778], [720.91315, -1087.8611, 22.24778],
  [-312.52002, -617.49176, 33.555176], [-890.809, -854.9444, 20.562119], [1066.9735, -588.14514, 56.88545],
  [-1406.8176, -388.8902, 36.534824], [76.76744, -387.4994, 40.015728], [-250.75102, -972.5999, 31.219822],
  [-370.68506, -101.92669, 39.540627], [-612.21936, -284.22125, 38.89553], [-761.33746, -33.535507, 37.82535],
  [288.67294, -1601.3936, 31.282026], [85.31519, -681.10046, 44.20666], [423.33847, -664.1078, 28.975006],
  [515.5268, -1166.1714, 29.31441], [529.2624, -177.29935, 54.546593], [658.1965, -894.29694, 22.261745],
].map(([x, y, z]) => ({ x: x!, y: y!, z: z! }));

/* ---------- Todesgründe (deathreason) ---------- */
const reasons = new Map<number, number>();
export async function loadDeathReasons(q: Queryable): Promise<number> {
  reasons.clear();
  for (const r of await q.query('SELECT `deathHash`, `deathTime` FROM `deathreason`')) reasons.set(Number(r.deathHash) >>> 0, Number(r.deathTime));
  return reasons.size;
}
export function setDeathReasons(m: Map<number, number>): void {
  reasons.clear();
  for (const [k, v] of m) reasons.set(k >>> 0, v);
}

/* ---------- Sonderfälle anderer Systeme (Paintball, Probefahrt) ---------- */
type DeathInterceptor = (c: Character, killer: Character | undefined) => boolean;
const interceptors: { name: string; fn: DeathInterceptor }[] = [];
/**
 * Probefahrt (VehicleShopEvent.EndProbefahrt) und Paintball (HandlePaintballRespawn) hängen sich hier ein, wenn
 * ihre Systeme portiert sind. Rückgabe true = Tod behandelt. Reihenfolge: nach Fraktionskampf, vor Halloween (EVT-02 E-06),
 * vor SMG-Knockdown und Standard-Tod.
 */
export function interceptDeath(name: string, fn: DeathInterceptor): void {
  interceptors.push({ name, fn });
}

/** Client: Ped wiederbeleben (RAGE belebte über Health = 100 bzw. player_setDeath) */
export function resurrect(p: IvPlayer, at?: Vec3): void {
  p.triggerEvent('iv:death:resurrect', at ? [at.x, at.y, at.z] : null);
}

const timers = new Set<ReturnType<typeof setTimeout>>();
function later(ms: number, c: Character, fn: () => void): void {
  const t = setTimeout(() => {
    timers.delete(t);
    if (isConnected(c.player) && characterOf(c.player) === c) fn();
  }, ms);
  timers.add(t);
}

/* ---------- PlayerDeath ---------- */
export async function onPlayerDeath(c: Character, killer: Character | undefined, reason: number): Promise<void> {
  if (c.dead) return; // bereits verarbeitet
  reason = reason >>> 0;
  // EVT-01 P-17 / EVT-02 E-06: Fraktionskampf, Probefahrt und Paintball vor Halloween (Bestand machte sie zu Zombies)
  if (c.fracFight) return fractionFightRespawn(c);
  for (const i of interceptors) if (i.fn(c, killer)) return;
  if (world.eventName === 'halloween') return halloweenDeath(c, killer);
  // BUG-42: Bestand prüfte (smgKnockdown || reason == SMG) – wer am Boden lag, wurde in diesen 30 s auch von
  // jeder anderen Waffe nur erneut umgeworfen statt getötet. Maßgeblich ist jetzt allein die tödliche Waffe.
  if (reason === WEAPON_SMG) {
    c.smgKnockdown = true;
    return smgKnockdown(c);
  }
  if (c.smgKnockdown) {
    // laufenden Knockdown beenden, sonst entfriert sein Ende den Toten
    knockdownRun.set(c.characterId, (knockdownRun.get(c.characterId) ?? 0) + 1);
    c.smgKnockdown = false;
    c.player.triggerEvent('player_setSmgKnockdown', false, 0);
  }
  return standardDeath(c, killer, reason);
}

async function halloweenDeath(c: Character, killer: Character | undefined): Promise<void> {
  countHalloweenKill(c, killer);
  await hooks.characterDied.run(c.player, 'halloween');
  later(6000, c, () => {
    const p = c.player;
    radioOff(c);
    const pos = ZOMBIE_POSITIONS[Math.floor(Math.random() * ZOMBIE_POSITIONS.length)]!;
    resurrect(p, pos);
    p.position = pos;
    c.isZombie = true;
    rememberZombie(c); // E-05: Reconnect bleibt Zombie
    later(500, c, () => setPedModel(p, ZOMBIE_MODEL));
    p.setHealth(100);
    p.armor = 100;
    p.triggerEvent('player_setZombie', true);
  });
}

async function fractionFightRespawn(c: Character): Promise<void> {
  if (c.fractionId < 11) {
    // Audit 12.12.2026: Fraktion während des Kampfs verloren – normaler Tod statt Festhängen
    c.fracFight = false;
    return onPlayerDeath(c, undefined, 0);
  }
  await hooks.characterDied.run(c.player, 'fracFight');
  const rows = await db().query('SELECT `x`, `y`, `z` FROM `fraction_interaction` WHERE `fractionID` = ? ORDER BY `id` LIMIT 1', [c.fractionId]);
  later(6000, c, () => {
    const p = c.player;
    RemoveAllPedWeapons(p.ped, true);
    const r = rows[0];
    if (r) {
      const pos = { x: Number(r.x), y: Number(r.y), z: Number(r.z) };
      p.dimension = 0;
      c.fracFight = false;
      resurrect(p, pos);
      p.position = pos;
      p.setHealth(100);
      void hooks.leaveInteriors.run(p);
    } else resurrect(p);
    c.weapons.giveAll();
  });
}

/** Jeder neue Knockdown startet die 30 s neu; ältere Abläufe enden still (Bestand: das erste Ende hob auch den neuen auf). */
const knockdownRun = new Map<number, number>();

async function smgKnockdown(c: Character): Promise<void> {
  await hooks.characterDied.run(c.player, 'smg');
  const run = (knockdownRun.get(c.characterId) ?? 0) + 1;
  knockdownRun.set(c.characterId, run);
  later(100, c, () => {
    const p = c.player;
    c.dead = false;
    resurrect(p);
    p.setHealth(100);
    p.armor = 0;
    p.triggerEvent('player_freeze', true);
    p.triggerEvent('player_setSmgKnockdown', true, 30000);
    later(30000, c, () => {
      if (knockdownRun.get(c.characterId) !== run) return;
      knockdownRun.delete(c.characterId); // Audit: Eintrag nicht dauerhaft behalten
      c.smgKnockdown = false;
      p.triggerEvent('player_setSmgKnockdown', false, 0);
      if (!c.cuffed && !c.policeCuffed) p.triggerEvent('player_freeze', false);
    });
  });
}

async function standardDeath(c: Character, killer: Character | undefined, reason: number): Promise<void> {
  const p = c.player;
  // SaltyChat_PlayerDied entfernt 12.12.2026 (tot): Mumble schaltet Tote über state.dead stumm
  await hooks.characterDied.run(p, 'standard'); // Tragen, Farming beenden (Bestand: vor setDeath)
  p.triggerEvent('progress_visible', false);
  if (c.dead) return;
  const pos = p.position;
  stopAnimation(c);
  await setDeath(c, reason);
  c.deathLocation = pos;
  p.setHealth(100);
  p.triggerEvent('death_requestEnvironmentCheck', pos.x, pos.y, pos.z);
  later(10000, c, () => {
    if (!c.dead || c.revived || !c.deathLocation) return;
    p.position = c.deathLocation;
  });
  // OPS 13.12.2026: letzte Todesursache für den Support-Kontext (ops/last-death.ts, nur Speicher)
  rememberDeath(c.characterId, reason, killer && killer !== c ? `${killer.firstname} ${killer.lastname}` : '');
  if (killer && killer !== c) {
    // Betreiberentscheidung 11.12.2026: Patrone bei jedem Kill in der normalen Welt (Bestand: nur Täter aus Fraktion 2/3/6/7).
    // Sonderfälle (Events, Fraktionskampf, SMG, Paintball/Probefahrt) erreichen diesen Zweig nicht.
    if (killer.player.dimension === 0 && c.player.dimension === 0) {
      try {
        dropAmmunition(killer.characterId, reason, killer.player.position);
      } catch (e) {
        log.warn(`Munitionsspur nicht erzeugt: ${(e as Error).message}`);
      }
    }
    logDeath(c.characterId, killer.characterId, `${killer.player.displayName} hat ${p.displayName} gekillt! Reason: ${reason}`);
  } else if (!killer) {
    logDeath(c.characterId, c.characterId, `${p.displayName} ist gestorben! Reason: ${reason}`);
  }
}

/** CharacterHandler.setDeath */
export async function setDeath(c: Character, reason: number): Promise<void> {
  const p = c.player;
  c.deathLocation = p.position;
  stopAnimation(c);
  c.dead = true;
  c.lsmdTreatment = false; // Audit 12.12.2026: RTW-Flag gilt nur für den laufenden Tod
  if (world.eventName !== 'halloween') addMedicCall(c);
  c.deathTime = DEATH_REASON_TEST_S ?? reasons.get(reason >>> 0) ?? DEFAULT_DEATH_TIME();
  c.respawnTime = Math.max(0, TOTAL_TIME() - c.deathTime);
  p.triggerEvent('window_show', 'Deathscreen');
  p.triggerEvent('player_setDeath', true);
  if (c.pedId === 0) deathPose(c); // vorher stand der Charakter eingefroren da
  p.setShared('dead', true);
  p.triggerEvent('mouse_disable');
  p.triggerEvent('death_godmode', true);
  radioOff(c); // ResetFunkAndCalls
  endCall(c);
  await hooks.leaveInteriors.run(p);
  await db().execute('UPDATE `characters` SET `dead` = 1, `deathTime` = ?, `respawnTime` = ? WHERE `id` = ?', [c.deathTime, c.respawnTime, c.characterId]);
}

/* ---------- checkTime (sekündlich, Todesteil) ---------- */
/** Liegepose am Client (verletzt/Koma, 12.12.2026 – nicht aus der Animationsliste; Client hält sie, modules/death.ts) */
export const deathPose = (c: Character) => c.player.triggerEvent('death_pose', c.respawn ? 'coma' : 'injured');

function backToDeathLocation(c: Character, observatoryRadius: number): void {
  const p = c.player;
  const loc = c.deathLocation;
  if (!loc) return;
  if (p.distanceTo(OBSERVATORY) < observatoryRadius) {
    p.triggerEvent('Client:StopAnimInstant');
    p.position = loc;
    p.triggerEvent('death_clearBlood');
    stopAnimation(c);
    if (c.pedId === 0) deathPose(c);
  } else if (p.distanceTo(loc) >= 2) {
    p.position = loc;
    if (c.pedId === 0) deathPose(c);
  }
}

export async function deathTick(c: Character, time = 1): Promise<void> {
  if (!c.online || !c.loaded || !c.dead) return;
  const p = c.player;
  if (c.respawn) {
    c.respawnTime -= time;
    p.triggerEvent('death_setTime', Math.trunc(c.respawnTime / 60));
    p.triggerEvent('death_setText', 'Du bist ins Koma gefallen!');
    backToDeathLocation(c, 1);
    if (c.respawnTime <= 0) {
      p.setShared('dead', false);
      p.setShared('stabilisiert', false);
      p.setShared('player_freeze', false);
      p.setShared('funkKanal', -1);
      p.setShared('funkPushToTalk', false);
      p.setShared('funkStayOnline', false);
      p.triggerEvent('window_force', 'Deathscreen');
      c.dead = false;
      c.respawnTime = 0;
      c.deathTime = 0;
      c.respawn = false;
      c.revived = false;
      await respawnCharacter(c);
    }
    return;
  }
  p.triggerEvent('death_setText', 'Du bist verletzt!');
  p.triggerEvent('death_setTime', Math.trunc(c.deathTime / 60));
  c.deathTime -= time;
  if (!c.lsmdTreatment) backToDeathLocation(c, 35);
  else c.deathLocation = p.position;
  if (c.deathTime <= 0) {
    c.dead = true;
    c.deathTime = 0;
    c.respawn = true;
    if (c.pedId === 0) deathPose(c); // Koma: andere Liegepose
  }
}

/** CharacterHandler.respawnCharacter */
export async function respawnCharacter(c: Character): Promise<void> {
  const p = c.player;
  p.triggerEvent('death_godmode', false);
  if (c.inPrison) {
    const pos = { x: c.inPrisonX, y: c.inPrisonY, z: c.inPrisonZ };
    resurrect(p, pos);
    p.position = pos;
  } else if (c.adminJail) {
    resurrect(p, ADMIN_JAIL_POS);
    p.position = ADMIN_JAIL_POS;
  } else {
    if (c.healthInsurance) {
      const pct = S_DEATH.insuredLoss.get();
      if (c.moneyHand > 0 && pct > 0) c.handTransaction('Krankenversicherung', -((c.moneyHand / 100) * pct));
    } else if (c.moneyHand > 0) {
      const pct = S_DEATH.uninsuredLoss.get();
      if (pct >= 100) c.handTransaction('Verlust durch Tod', -c.moneyHand);
      else if (pct > 0) c.handTransaction('Verlust durch Tod', -((c.moneyHand / 100) * pct));
    }
    const h = respawnHospital(p.position.y);
    resurrect(p, h);
    p.position = h;
    p.heading = h.heading;
    await hooks.characterRespawned.run(p); // Straftaten der letzten 20 Minuten (Bestand: removeCrime)
  }
  const smartphone = c.inv.getItemAmount(4) > 0;
  // Betreiberentscheidung 11.12.2026 (BUG-39): Leben voll, Weste leer; Essen/Trinken mit Versicherung 50 %, ohne 10 %.
  p.setHealth(100);
  p.armor = 0;
  c.foodLevel = c.healthInsurance ? S_DEATH.foodInsured.get() : S_DEATH.foodUninsured.get();
  c.thirstLevel = c.foodLevel;
  p.triggerEvent('stats_setHealthLevel', c.foodLevel, c.thirstLevel);
  c.inv.removeBackpackItems();
  c.inv.removeItems();
  await c.weapons.removeAll(db());
  notify(p, 'green', 'Behandlung', 'Du wurdest behandelt und bist aus dem Koma erwacht!');
  c.dead = false;
  p.setShared('dead', false);
  p.triggerEvent('window_force', 'Deathscreen');
  p.triggerEvent('chat_enable');
  p.triggerEvent('player_freeze', false);
  p.triggerEvent('player_actionLock', false);
  p.triggerEvent('player_setDeath', false);
  p.triggerEvent('mouse_set', false);
  stopAnimation(c);
  removeMedicCallsOf(c);
  if (c.healthInsurance && !c.inPrison && smartphone) c.inv.addItem(4, 1);
  // yaca:setAlive entfernt 12.12.2026 (tot): Mumble regelt Revive über state.dead
  forgetLastHit(c);
}

/* ---------- Medic-Aktionen (Interaktionsmenü) ---------- */
/**
 * Gesamtprüfung 13.12.2026: Gemeinsame Vorprüfung für Stabilisieren/Behandeln. Vorher fehlte sie – ein toter Medic
 * konnte sich am OP-Platz selbst behandeln (und die Fraktionskasse bekam die Behandlungsgebühr), gefesselte Medics
 * behandelten, und durch Wände anderer Dimensionen (gleiche Interior-Koordinaten in eigenem Bucket) ging es auch.
 * Testserver-Selbstziel (core/self-target.ts) bleibt möglich: dann zählen „sich selbst“ und „selbst tot“ nicht.
 */
function medicActionBlocked(medic: Character, patient: Character): boolean {
  if (selfBlocked(medic, patient)) return true;
  const self = isAllowedSelf(medic, patient);
  if (medic.dead && !self) return true;
  if (medic.cuffed || medic.policeCuffed) return true;
  return medic.player.dimension !== patient.player.dimension;
}

/** menu_ped_stabilisate */
export function stabilize(medic: Character, patient: Character): void {
  const p = medic.player;
  if (medic.fractionId !== Fraction.SAMD && !medic.firstAid) return;
  if (medicActionBlocked(medic, patient)) return; // Gesamtprüfung 13.12.2026
  if (!patient.dead) return;
  if (patient.respawn) {
    notify(p, 'red', 'Behandlung', 'Die Person ist verstorben!');
    return;
  }
  if (p.distanceTo(patient.player.position) >= 1) {
    notify(p, 'red', 'Behandlung', 'Die Person ist zu weit weg!');
    return;
  }
  medic.task += 1;
  const task = medic.task;
  playAnimation(medic, 'missheistfbi3b_ig8_2', 'cpr_loop_paramedic', { flag: 9, duration: 15000, freeze: true, progressbar: true });
  medic.itemUse = true;
  later(15000, medic, () => {
    if (medic.task !== task) {
      medic.itemUse = false;
      return;
    }
    // Audit 12.12.2026: nach 15 s erneut prüfen – Patient inzwischen im Koma, respawnt, ausgeloggt oder weggetragen
    const stillValid = patient.online && patient.dead && !patient.respawn && medic.player.distanceTo(patient.player.position) < 3;
    if (!medic.dead && !stillValid) {
      stopAnimation(medic);
      notify(p, 'red', 'Behandlung', 'Die Behandlung wurde abgebrochen!');
    } else if (!medic.dead) {
      if (!patient.revived) {
        patient.revived = true;
        patient.deathTime += 180;
        patient.respawnTime -= 180;
        notify(p, 'green', 'Behandlung', 'Du hast die Person stabilisiert!');
        patient.player.setShared('dead', false);
        patient.player.setShared('stabilisiert', true);
      } else {
        stopAnimation(medic);
        notify(p, 'red', 'Behandlung', 'Die Person wurde bereits stabilisiert!');
      }
    }
    medic.itemUse = false;
  });
}

/** menu_ped_revive – am OP-Platz (beide ≤ 8 m) mit Defibrilator */
export async function revive(medic: Character, patient: Character): Promise<void> {
  const p = medic.player;
  if (medic.fractionId !== Fraction.SAMD && !medic.fmedic) return;
  if (medicActionBlocked(medic, patient)) return; // Gesamtprüfung 13.12.2026
  if (!patient.dead) return;
  const defi = itemByName('Defibrilator');
  if (!defi || medic.inv.getItemAmount(defi.itemID) < 1) {
    notify(p, 'red', 'Behandlung', 'Du hast keinen Defibrilator!');
    return;
  }
  const op = operationPoints().find((o) => p.distanceTo(o) < 8 && patient.player.distanceTo(o) < 8);
  if (!op) return;
  if (patient.respawn) {
    notify(p, 'red', 'Behandlung', 'Die Person ist verstorben!');
    return;
  }
  const t = patient.player;
  patient.dead = false;
  patient.revived = false;
  patient.deathTime = 0;
  patient.lsmdTreatment = false;
  notify(t, 'green', 'Behandlung', 'Du wurdest behandelt!');
  notify(p, 'green', 'Behandlung', `${rpName(patient)} wurde behandelt!`);
  stopAnimation(patient);
  t.triggerEvent('player_freeze', false);
  t.triggerEvent('player_actionLock', false);
  t.setShared('dead', false);
  t.setShared('stabilisiert', false);
  t.triggerEvent('window_force', 'Deathscreen');
  t.triggerEvent('player_setDeath', false);
  t.triggerEvent('death_godmode', false);
  t.triggerEvent('mouse_set', false);
  removeMedicCallsOf(patient);
  forgetLastHit(patient);
  const income = S_DEATH.treatmentIncome.get();
  if (income > 0) await fractionBankTransaction(1, income).catch((e) => log.error('Behandlungsgeld nicht gebucht', e));
}

/* ---------- Registrierung ---------- */
/** Sonderfälle beleben erst nach 6 s wieder – solange wiederholte Meldungen desselben Todes ignorieren */
const PENDING_MS = 7000;
const pending = new Map<number, number>();

/** iv:death:died */
export async function handleDeathReport(p: IvPlayer, cause: number): Promise<void> {
  const c = characterOf(p);
  if (!c || !c.loaded || c.dead) return;
  if (p.health > 0) return; // Ped lebt laut OneSync – Meldung verworfen (Client wiederholt sie)
  const since = pending.get(c.characterId);
  if (since !== undefined && Date.now() - since < PENDING_MS) return;
  pending.set(c.characterId, Date.now());
  const hit = lastHitOf(c);
  const killer = hit ? [...characters.values()].find((k) => k.characterId === hit.attackerCharacterId) : undefined;
  const reason = hit ? hit.weaponHash : cause >>> 0;
  forgetLastHit(c);
  await onPlayerDeath(c, killer, reason);
}

export function registerDeath(): void {
  // Audit 12.12.2026: Einträge je Charakter beim Verlassen entfernen (Knockdown-Ende läuft nach Disconnect nicht mehr)
  hooks.playerLeaving.add('death-maps', (p) => {
    const c = characterOf(p);
    if (!c) return;
    pending.delete(c.characterId);
    knockdownRun.delete(c.characterId);
  });
  // Client meldet den eigenen Tod; der Server glaubt nur, was er selbst sieht (SEC-34)
  onClient(
    'iv:death:died',
    [arg.int()] as const,
    (p, cause) => handleDeathReport(p, cause),
    { cost: 2 },
  );

  // Client prüft Luft/Wasser und schickt die korrigierte Todesposition (SEC-35: nur in der Nähe, nicht höher)
  onClient('death_environmentResult', [arg.num(), arg.num(), arg.num()] as const, (p, x, y, z) => {
    const c = characterOf(p);
    if (!c || !c.dead || !c.deathLocation) return;
    const d = c.deathLocation;
    if (Math.hypot(x - d.x, y - d.y) > 15 || z > d.z + 2) return;
    c.deathLocation = { x, y, z };
  });

  onClient('menu_ped_stabilisate', [arg.int()] as const, (p, accId) => {
    const medic = characterOf(p);
    const patient = characters.get(accId);
    if (medic && patient) stabilize(medic, patient);
  });
  onClient('menu_ped_revive', [arg.int()] as const, async (p, accId) => {
    const medic = characterOf(p);
    const patient = characters.get(accId);
    if (medic && patient) await revive(medic, patient);
  });

  // Gesamtprüfung 13.12.2026 (Takt-Drift, Performance-Review Fund 7): Verletzt-/Koma-Zeit um die echte vergangene
  // Zeit verringern (deathTime/respawnTime bleiben ganzzahlige Sekunden); ein Respawn (DB) hält die anderen Spieler
  // nicht mehr auf – je Charakter höchstens ein laufender Todes-Tick, der Takt wartet nicht darauf.
  const clock = elapsedClock();
  const jobs = new KeyedJobs<number>((id, e) => log.error(`Todes-Tick für Charakter ${id} fehlgeschlagen`, e));
  every('deathCheck', 1000, () => {
    const seconds = clock.take();
    for (const c of [...characters.values()]) jobs.start(c.characterId, () => deathTick(c, seconds));
  });

}

/** Beim Start: Todesgründe und Krankenhäuser laden */
export async function loadDeathData(q: Queryable): Promise<void> {
  const n = await loadDeathReasons(q);
  const h = await loadHospitals(q);
  log.info(`Todesgründe (${n}), Krankenhaus-Einladepunkte (${h.loading}) und OP-Plätze (${h.operation}) geladen`);
}

/** Tests */
export function clearDeathTimers(): void {
  pending.clear();
  for (const t of timers) clearTimeout(t);
  timers.clear();
}
export type { DeathKind };
