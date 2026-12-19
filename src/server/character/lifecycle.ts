import { setVoiceRange } from '../keypress/voice';
import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import { isConnected, players, type IvPlayer } from '../core/player';
import { every } from '../core/timers';
import { runLimited, type ShutdownGuard } from '../core/concurrency';
import { logLogin } from '../core/gamelog';
import { world } from '../core/world';
import { Character, characters } from './character';
import { savedWalkingStyle } from './animation-menu';
import { applyDailyDecay } from './training';
import { beginAppearanceEdit } from './creator';
import { applySkin, loadAppearance, MODEL_FEMALE, MODEL_MALE, setPedModel } from './skin';

/**
 * CORE-01 (Charakterkern) – Port von:
 *   LoginEvent.login_select, CharacterHandler-Konstruktor + loadCharacterInformations (Kern),
 *   SaveThreads.savePlayers (10 s), ServerEvent/PlayerDisconnect.cs.
 */
const log = createLogger('character');

/** Ped-Modelle aus CharacterSelectEvent/LoginEvent (gender=true → männlich, wie im Bestand). */
export { MODEL_FEMALE, MODEL_MALE } from './skin';
export const ADMIN_JAIL_POS = { x: 4840.571, y: -5174.425, z: 2.0 } as const;
/** CheckpointPrison.JailDimension */
export const JAIL_DIMENSION = 9999;
export const CREATE_CHAR_POS = { x: 402.8664, y: -996.4108, z: -99.00027 } as const;

let teamspeakCounter = 0;

/** Kern des CharacterHandler-Konstruktors (ohne noch nicht portierte Teilsysteme). */
async function loadCharacter(p: IvPlayer, charId: number): Promise<Character | null> {
  const accId = p.accountId!;
  const c = new Character(p, accId, charId);
  if (!(await c.loadFromDb(db()))) return null;
  c.skin = await loadAppearance(db(), charId, c.gender);
  await c.inv.load(db());
  // Während des Ladens getrennt → keinen verwaisten Charakter anlegen.
  if (!isConnected(p) || p.accountId !== accId) return null;
  c.spawned = false; // Audit 12.12.2026: bis setStats keine Position speichern (sonst Login-Strand)
  characters.set(accId, c);

  p.data.set('accID', accId);
  p.setShared('accID', accId);
  setTimeout(() => (c.newLogin = false), 10_000);

  // Shared-Data aus loadCharacterInformations
  setVoiceRange(p, 'Flüstern');
  p.setShared('dead', c.dead);
  p.setShared('isPlayer', true);
  p.setShared('invisible', c.invisible);
  p.setShared('funkKanal', -1);
  p.setShared('funkStayOnline', false);
  p.setShared('funkPushToTalk', false);
  p.setShared('funkPressPushToTalk', false);
  p.setShared('id', accId);
  if (c.drunkLevel >= 0.51) {
    p.setShared('walkingStyle', 'move_m@drunk@verydrunk');
    p.triggerEvent('player_drunk');
    p.triggerEvent('player_startEffect', 'MenuMGIn');
    p.triggerEvent('player_startEffect', 'PPFilter');
    p.triggerEvent('player_startEffect', 'Rampage');
    p.setShared('drunk', true);
  } else {
    p.triggerEvent('player_undrunk');
    p.setShared('walkingStyle', savedWalkingStyle(c));
    p.setShared('drunk', false);
  }
  const active = () => characters.get(accId) === c && c.online;
  setTimeout(() => {
    if (!active()) return;
    p.setHealth(c.health);
    p.armor = c.armor;
  }, 4750);

  teamspeakCounter++;
  const now = new Date();
  c.teamspeakId = `${now.getHours()}L${now.getMinutes()}S${teamspeakCounter}`;
  setTimeout(() => {
    p.triggerEvent(
      'player_loadData',
      c.firstname,
      c.lastname,
      c.accountId,
      c.inBusiness,
      c.teamspeakId,
      c.moneyHand,
      c.level,
      c.fractionId,
      c.fracRank,
      c.fmedic,
      c.swatchief,
      c.hrtchief,
      c.sfchief,
      c.secrservchief,
      c.aduty,
      Number(p.data.get('adminlevel') ?? 0),
      c.cuffed,
      world.keypress,
      null,
    );
  }, 500);
  // TRAIN2 19.12.2026: erster Online-Tag nach dem letzten Abbau → −5 (Offline-Tage zählen nicht, nie unter 90)
  applyDailyDecay(c);
  setTimeout(() => {
    p.triggerEvent('stats_setHealthLevel', c.foodLevel, c.thirstLevel);
    p.triggerEvent('updatePlayerTraining', c.trainingLevel);
    p.triggerEvent('stats_setDailyTime', c.dailyBonusTime);
    p.triggerEvent('stats_setMoney', c.moneyHand);
    p.triggerEvent('stats_setTrainingLevel', c.trainingLevel);
  }, 1500);

  if (c.dead) {
    p.triggerEvent('mouse_disable');
    p.triggerEvent('player_freeze', true);
    c.deathLocation = { x: c.x, y: c.y, z: c.z };
    p.triggerEvent('player_setDeath', true);
    if (c.pedId === 0) p.triggerEvent('death_pose', c.respawn ? 'coma' : 'injured');
    p.triggerEvent('death_godmode', true);
    p.triggerEvent('window_show', 'Deathscreen');
    p.position = c.deathLocation;
    // Liegeanimation (playAnimation) folgt mit dem ANIM-System über hooks.characterLoaded.
  }

  setTimeout(() => {
    p.setShared('name', c.fullName);
    p.setShared('charID', c.characterId);
  }, 2000);
  setTimeout(() => {
    c.cooldownEat = false;
    c.cooldownDrink = false;
  }, 90_000);
  setTimeout(() => {
    // Clientseitig: behält Gesundheit/Rüstung und ist ohne Wirkung, wenn das Modell schon stimmt.
    if (active() && c.pedId !== 0) setPedModel(p, c.pedId);
  }, 5000);

  c.loaded = true;
  await hooks.characterLoaded.run(p);
  await db()
    .execute('UPDATE `characters` SET `lastLogin` = NOW() WHERE `id` = ?', [charId])
    .catch((e) => log.error('lastLogin konnte nicht gesetzt werden', e));
  return c;
}

/**
 * LoginEvent.login_select – Besitzprüfung erfolgt vorher in auth/login.ts.
 * Gesamtprüfung 13.12.2026: liefert false, wenn der Charakter nicht geladen werden konnte (der Aufrufer zeigt dann
 * die Charakterauswahl erneut – vorher blieb das Fenster geschlossen bzw. das Anlage-Formular gesperrt).
 */
export async function selectCharacter(p: IvPlayer, charId: number): Promise<boolean> {
  const accId = p.accountId!;
  // schneller Reconnect: erst den Speicherstand der alten Verbindung abwarten, dann laden
  await leaveSettled(accId);
  const old = characters.get(accId);
  if (old) characters.delete(accId);

  const c = await loadCharacter(p, charId);
  if (!c) {
    log.warn(`Charakter ${charId} konnte nicht geladen werden (Account ${accId})`);
    p.data.delete('characterSelected');
    return false;
  }

  p.triggerEvent('window_force', 'CharSelect');
  // 15.12.2026 (Betreibermeldung „neuer Charakter unsichtbar, nicht schlag-/anvisierbar“): Der Login-Bildschirm blendet
  // den eigenen Ped mit SetEntityVisible aus (iv:login:pedVisible false, auth/login.ts) – das wird für Spieler-Peds an
  // alle synchronisiert. Wieder eingeblendet wurde er nur durch die Vorschau (charselect_preview) bzw. clientseitig in
  // login_select. Ein neu angelegter Charakter (charselect_create → enterCharacter) durchlief beides nicht; gleiches
  // Modell (Startmodell männlich) → kein neuer Ped → blieb unsichtbar. Jetzt serverseitig für jeden Ladeweg.
  p.triggerEvent('iv:login:pedVisible', true);
  p.triggerEvent('mouse_set', false);
  p.triggerEvent('hud_show', 'Stats');
  p.dimension = p.id;
  // LightControl.setAllLightsForPlayer: core/lights.ts (hooks.characterLoaded)

  if (!c.created) {
    p.dimension = 100 + accId;
    setPedModel(p, c.gender ? MODEL_MALE : MODEL_FEMALE, { ...CREATE_CHAR_POS, heading: 180.2, ground: true, probe: 0.5 }); // 15.12.2026 auf den Boden (wie CREATE_ROOM_AT)
    p.position = CREATE_CHAR_POS;
    p.heading = 180.2;
    p.triggerEvent('stats_setVisible', false);
    beginAppearanceEdit(p, 'create');
    p.triggerEvent('window_show', 'CreateChar');
    p.triggerEvent('radar_disable');
    return true;
  }

  p.triggerEvent('moveSkyCamera', null, 'up', 1);
  p.dimension = 0;
  applySkin(p, c); // Character.load
  p.triggerEvent('chat_enable');
  p.triggerEvent('freeze_set', false);
  p.triggerEvent('player_actionLock', false);
  p.triggerEvent('mouse_disable');
  p.triggerEvent('radar_enable');
  p.triggerEvent('cam_stop');

  const active = () => characters.get(accId) === c && c.online;
  setTimeout(() => {
    if (!active()) return;
    c.setStats();
    c.longFreeze();
  }, 250);
  setTimeout(() => p.triggerEvent('moveSkyCamera', null, 'down', 1), 2000);
  setTimeout(() => {
    if (!active()) return;
    if (c.adminJail) {
      p.position = ADMIN_JAIL_POS;
      p.dimension = JAIL_DIMENSION;
      if (c.adminJailTime) {
        const remaining = (c.adminJailTime.getTime() - Date.now()) / 60_000;
        if (remaining > 0) {
          notify(p, 'red', 'Admin Knast', `Du bist noch im Admin Knast! Verbleibende Zeit: ${Math.round(remaining)} Minuten. Grund: ${c.adminJailReason ?? ''}`);
        }
      }
    }
    // Checkpoint-Prison (cpjail_start …) folgt mit dem CPJAIL-System über hooks.characterSpawned.
    void hooks.characterSpawned.run(p);
  }, 3000);
  return true;
}

/** Jeder wievielte 10-s-Durchlauf alle Werte schreibt */
export const FULL_SAVE_EVERY = 6;
/**
 * Gesamtprüfung 13.12.2026 (Perf., Fund 2): gleichzeitig gespeicherte Charaktere im 10-s-Lauf. Pool = 10 Verbindungen
 * (core/db.ts); 6 lässt Luft für Spielaktionen, die währenddessen Geld/Items buchen.
 */
export const SAVE_PLAYERS_CONCURRENCY = 6;

/** log_activity: je Charakter +8 s für heute, eine Anweisung für alle (Inhalt wie bisher je Spieler) */
export async function logActivity(characterIds: number[], now: Date = new Date()): Promise<void> {
  if (!characterIds.length) return;
  const day = [now.getDate(), now.getMonth() + 1, now.getFullYear()];
  await db().execute(
    `INSERT INTO \`log_activity\` (\`characterID\`, \`day\`, \`month\`, \`year\`, \`time\`) VALUES ${characterIds.map(() => '(?, ?, ?, ?, 8)').join(', ')} ON DUPLICATE KEY UPDATE \`time\` = \`time\` + 8`,
    characterIds.flatMap((id) => [id, ...day]),
  );
}

/** Gesamtprüfung 13.12.2026: liefert, ob gespeichert wurde (Verlassen wiederholt dann gezielt) */
async function saveCharacter(c: Character, opts?: { onlyChanged?: boolean; activity?: boolean }): Promise<boolean> {
  try {
    await c.saveStats(db(), new Date(), opts);
    return true;
  } catch (e) {
    log.error(`Speichern von Charakter ${c.characterId} fehlgeschlagen`, e);
    return false;
  }
}

/**
 * Gesamtprüfung 13.12.2026: Beim Verlassen ist das Speichern die letzte Gelegenheit – danach wird der Charakter
 * ausgetragen und der 10-s-Speicherlauf erreicht ihn nicht mehr. Bei einer kurzen DB-Störung daher begrenzt
 * wiederholen (LEAVE_SAVE_RETRIES weitere Versuche im Abstand von LEAVE_SAVE_RETRY_MS), danach laut loggen.
 * Ein Reconnect desselben Accounts wartet währenddessen über leaveSettled().
 */
export const LEAVE_SAVE_RETRIES = 2;
export const LEAVE_SAVE_RETRY_MS = 2000;
async function saveOnLeave(c: Character, guard?: ShutdownGuard): Promise<void> {
  let attempts = 0;
  for (let attempt = 0; attempt <= LEAVE_SAVE_RETRIES; attempt++) {
    if (attempt > 0) {
      // Gesamtprüfung 13.12.2026 (Perf., Neustart): im Neustart vor dem Warten global prüfen, ob die DB überhaupt
      // erreichbar ist – sonst wartete jeder Spieler einzeln 2 × 2 s (200 Spieler ≈ 13 min „hängender“ Server)
      if (guard && !(await guard.dbReachable())) break;
      await new Promise((r) => setTimeout(r, LEAVE_SAVE_RETRY_MS));
    }
    if (guard?.aborted) break;
    attempts++;
    if (await saveCharacter(c)) {
      if (attempt > 0) log.warn(`Charakter ${c.characterId} (Account ${c.accountId}) beim Verlassen erst im ${attempt + 1}. Versuch gespeichert`);
      return;
    }
  }
  log.error(
    `DATENVERLUST MÖGLICH: Charakter ${c.characterId} (Account ${c.accountId}) konnte beim Verlassen nach ${attempts} Versuch(en) nicht gespeichert werden${guard?.aborted ? ' (Neustart: Datenbank nicht erreichbar, Speichern abgebrochen)' : ''} – Stand seit dem letzten erfolgreichen Speichern fehlt`,
  );
}

export function registerCharacterLifecycle(): void {
  // SaveThreads.savePlayers: alle 10 s, activity += 8.
  // PERF-02: dazwischen nur geänderte Werte; jede Minute (6. Durchlauf) alles wie im Bestand, damit Fremdänderungen
  // an der DB (z. B. Website) weiterhin spätestens nach einer Minute vom Spielstand überschrieben werden.
  // log_activity gesammelt in einer Anweisung statt einer je Spieler.
  let cycle = 0;
  every('savePlayers', 10_000, async () => {
    cycle = (cycle + 1) % FULL_SAVE_EVERY;
    const list = [...characters.values()];
    for (const c of list) c.activity += 8;
    // Gesamtprüfung 13.12.2026 (Perf., Fund 2): Charaktere begrenzt parallel (SAVE_PLAYERS_CONCURRENCY) statt streng
    // nacheinander – je Charakter bleiben die Anweisungen in saveStats seriell; der Lauf dauerte bei Last sonst >10 s
    await runLimited(list, SAVE_PLAYERS_CONCURRENCY, (c) => saveCharacter(c, { onlyChanged: cycle !== 0, activity: false }).then(() => undefined));
    await logActivity(list.map((c) => c.characterId)).catch((e) => log.error('log_activity nicht geschrieben', e));
  });

  // ServerEvent/PlayerDisconnect.cs
  on('playerDropped', () => {
    const p = players.find(source);
    if (!p || p.accountId === null) return;
    const accId = p.accountId;
    let pos: { x: number; y: number; z: number } | null = null;
    try {
      pos = p.position;
    } catch {
      pos = null;
    }
    const c0 = characters.get(accId);
    if (c0 && c0.player === p) c0.lastKnownPosition = pos;
    if (pos && (pos.x !== 0 || pos.y !== 0)) {
      for (const other of players.all()) {
        if (other.id !== p.id && other.distanceTo(pos) <= 8) notify(other, 'purple', 'Disconnect', `${accId} Verbindung getrennt.`);
      }
    }
    if (p.accountName) logLogin(p.accountName, false);
    void leavePlayer(p, accId);
  });
}

/**
 * Verlassen abwickeln: Verlassen-Hooks, dann speichern und austragen – je Spieler genau einmal.
 * 12.12.2026 (Audit):
 * - Schneller Reconnect: Der neue Login lud den Charakter, bevor der alte Stand gespeichert war (verlorene Änderungen).
 *   selectCharacter wartet jetzt über leaveSettled() auf eine laufende Abwicklung desselben Accounts.
 * - Auto-Restart speicherte ohne die Verlassen-Hooks; er nutzt jetzt ebenfalls diese Funktion.
 */
const leaveJobs = new Map<number, Promise<void>>();
const leftPlayers = new WeakSet<IvPlayer>();

export function leavePlayer(p: IvPlayer, accId: number, guard?: ShutdownGuard): Promise<void> {
  if (leftPlayers.has(p)) return leaveJobs.get(accId) ?? Promise.resolve();
  leftPlayers.add(p);
  const job = (async () => {
    await hooks.playerLeaving.run(p);
    const c = characters.get(accId);
    if (!c || c.player !== p) return;
    c.online = false;
    try {
      // Gesamtprüfung 13.12.2026: mit begrenzter Wiederholung; im Neustart (guard) bricht ein DB-Ausfall global ab
      await saveOnLeave(c, guard);
    } finally {
      // nur austragen, wenn inzwischen kein neuer Charakter dieses Accounts geladen wurde
      if (characters.get(accId) === c) characters.delete(accId);
    }
  })().catch((e) => log.error(`Verlassen von Account ${accId} nicht vollständig abgewickelt`, e));
  const tracked = job.finally(() => {
    if (leaveJobs.get(accId) === tracked) leaveJobs.delete(accId);
  });
  leaveJobs.set(accId, tracked);
  return tracked;
}

/** Wartet, bis eine laufende Verlassen-Abwicklung des Accounts gespeichert hat (sofort, wenn keine läuft). */
export function leaveSettled(accId: number): Promise<void> {
  return leaveJobs.get(accId) ?? Promise.resolve();
}
