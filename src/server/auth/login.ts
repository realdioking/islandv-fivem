import { primaryLicense } from '../../shared/identity';
import { arg } from '../../shared/validation';
import { characters } from '../character/character';
import { MODEL_FEMALE, MODEL_MALE, selectCharacter } from '../character/lifecycle';
import { loadAppearance, setPedModel } from '../character/skin';
import { loadConfig } from '../core/config';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { logLogin } from '../core/gamelog';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { checkPassword, hashPassword } from '../core/password';
import { setFrakVer, setTeamVer } from '../core/permissions';
import { loadRoles } from '../core/rights';
import { MINUTES_MS, scaledSetting } from '../core/tuning';
import { isConnected, players, type IvPlayer } from '../core/player';
import { world } from '../core/world';
import {
  bindDiscord,
  bindLicense,
  characterBelongsToAccount,
  evaluateBan,
  findAccountByDiscord,
  findAccountByLicense,
  findAccountByUsername,
  loadCharacterList,
  loadPreviewBase,
  recordIdentifiers,
  storeNewPasswordHash,
} from './accounts';

/**
 * AUTH-01/AUTH-02 – Port von PlayerConnected (Login-Bildschirm), RemoteEvent/Login/LoginEvent.cs
 * und RemoteEvent/Character/CharacterSelectEvent.cs.
 */
const log = createLogger('auth:login');

export const LOGIN_CAM = { x: -1596.016, y: -1037.1941, z: 13.018749, tx: -1603.9207, ty: -1047.5209, tz: 12.994145 } as const;
export const LOGIN_POS = { x: -1603.9207, y: -1047.5209, z: 12.994145, heading: -40.27279 } as const;
/** Login.vue zählt 4:59 Minuten herunter; danach wird jetzt serverseitig getrennt (Bestand: kein Handler). */
export const LOGIN_TIMEOUT_MS = 5 * 60_000;
/** 13.12.2026: Zeit bis zum Kick ohne Login – live über /settings (Standard LOGIN_TIMEOUT_MS) */
const loginTimeoutMs = scaledSetting('auth.loginTimeout', 'Anmeldung: Kick ohne Login nach', 'Server', MINUTES_MS, LOGIN_TIMEOUT_MS, { min: 1, max: 60 });
export const MAX_LOGIN_ATTEMPTS = 3;

const PASSWORD_HASH = /^[0-9a-f]{32}$/;
const USERNAME = /^[^\u0000-\u001f]{1,32}$/;

const loginTimers = new Map<number, ReturnType<typeof setTimeout>>();

function clearLoginTimer(p: IvPlayer): void {
  const t = loginTimers.get(p.id);
  if (t) clearTimeout(t);
  loginTimers.delete(p.id);
}

/** PlayerConnected – alles, was nach den Prüfungen an den Client ging. */
async function showLoginScreen(p: IvPlayer): Promise<void> {
  p.setShared('finger_id', p.id);
  let prefill = '';
  // Vorbelegung: zuerst über die Discord-ID (account.discordID), sonst über die Rockstar-Lizenz. Nur der Name –
  // das Passwort bleibt Pflicht.
  const ids = p.identifiers();
  if (ids.discord) prefill = (await findAccountByDiscord(db(), ids.discord))?.username ?? '';
  const license = primaryLicense(ids);
  if (!prefill && license) prefill = (await findAccountByLicense(db(), license))?.username ?? '';
  p.data.set('loginPrefill', prefill);

  p.triggerEvent('window_show', 'Login', prefill);
  p.triggerEvent('mouse_set', true);
  p.triggerEvent('player_weather', world.weather);
  p.triggerEvent('freeze_set', true);
  await hooks.loginScreen.run(p); // Türen, Blitzer, Peds (ped_show) – folgen mit ihren Systemen
  // Während der awaits kann der Spieler gegangen oder schon eingeloggt sein.
  if (!isConnected(p) || p.accountId !== null) return;
  p.triggerEvent('cam_setpos', LOGIN_CAM.x, LOGIN_CAM.y, LOGIN_CAM.z, LOGIN_CAM.tx, LOGIN_CAM.ty, LOGIN_CAM.tz);
  p.position = LOGIN_POS;
  p.heading = LOGIN_POS.heading;
  p.setShared('invisible', true);
  // Fix 12.12.2026: "invisible" blendet nur für andere aus – der eigene Ped stand sichtbar hinter dem Login-Fenster
  p.triggerEvent('iv:login:pedVisible', false);
  p.dimension = loginBucket();
  armLoginTimer(p);
}

/** Eigener Bucket je Einloggenden (keine Sicht auf die Spielwelt/andere Spieler vor dem Login) */
const loginBucket = () => 10000 + Math.floor(Math.random() * 90000);

function armLoginTimer(p: IvPlayer): void {
  clearLoginTimer(p);
  loginTimers.set(
    p.id,
    setTimeout(() => {
      if (p.accountId === null) p.kick('Du hast dich nicht in der vorgegebenen Zeit eingeloggt.');
    }, loginTimeoutMs()),
  );
}

export function registerLogin(): void {
  const config = loadConfig();

  on('playerDropped', () => {
    const p = players.find(source);
    if (p) clearLoginTimer(p);
  });

  // Audit 12.12.2026: Wer nie iv:auth:clientReady meldet (abgestürzte NUI, manipulierter Client), stand ohne Frist in
  // Bucket 0 in der Spielwelt. Ab dem Beitritt: eigener Bucket und Login-Frist; der Login-Bildschirm setzt beides neu.
  on('playerJoining', () => {
    const p = players.get(source);
    if (p.accountId !== null) return;
    p.dimension = loginBucket();
    armLoginTimer(p);
  });

  // Ersatz für ServerEvent.PlayerConnected: der Client meldet sich, sobald Skript und NUI bereit sind.
  onClient(
    'iv:auth:clientReady',
    [],
    async (p) => {
      if (p.accountId !== null || p.data.get('loginScreenShown')) return;
      p.data.set('loginScreenShown', true);
      await showLoginScreen(p);
    },
    { requireLogin: false },
  );

  // login_getUsername entfernt 12.12.2026 (tot): kein Client/UI fragte an, Vorbelegung kommt mit dem Login-Fenster (loginPrefill)

  onClient(
    'login_sendInformation',
    [arg.str(64), arg.optional(arg.str(64), '')] as const,
    async (p, passwordHash, usernameRaw) => {
      if (p.accountId !== null || p.data.get('loginBusy')) return;
      // Erkannter Account (Discord/Lizenz) ist im Login-Fenster gesperrt – serverseitig gilt nur dieser Name.
      const prefill = String(p.data.get('loginPrefill') ?? '');
      const username = prefill || usernameRaw.trim();
      if (!PASSWORD_HASH.test(passwordHash) || !USERNAME.test(username)) return loginFailed(p);
      p.data.set('loginBusy', true);
      try {
        await attemptLogin(p, username, passwordHash, config.testServer);
      } finally {
        p.data.delete('loginBusy');
      }
    },
    { requireLogin: false, cost: 5 },
  );

  onClient('login_select', [arg.int(1)] as const, async (p, charId) => {
    if (p.data.get('characterSelected')) {
      log.warn(`login_select erneut von Account ${p.accountId} – verworfen`);
      return;
    }
    // Vor dem await sperren: zwei schnelle login_select dürfen nicht zwei Charaktere laden.
    p.data.set('characterSelected', true);
    if (!(await characterBelongsToAccount(db(), charId, p.accountId!))) {
      log.warn(`login_select: Charakter ${charId} gehört nicht zu Account ${p.accountId} (Spieler ${p.id})`);
      p.data.delete('characterSelected');
      return;
    }
    // Audit 12.12.2026: Fehler beim Laden ließ den Spieler mit gesperrter Auswahl hängen. Ein teilweise geladener
    // Charakter darf nicht ein zweites Mal geladen werden – daher sauber trennen (Verlassen-Hooks räumen auf).
    try {
      await selectCharacter(p, charId);
    } catch (e) {
      log.error(`login_select: Charakter ${charId} (Account ${p.accountId}) konnte nicht geladen werden`, e);
      if (isConnected(p)) p.kick('Dein Charakter konnte nicht geladen werden. Bitte verbinde dich neu.');
    }
  });

  /**
   * Charakterauswahl-Vorschau (12.12.2026): vollständiges Aussehen wie im Spiel (Kleidung, Gesicht, Gesichtszüge,
   * Make-up/Bart, Tattoos, Accessoires bzw. fester Ped) und am Boden stehend. Ersetzt in CharSelect.vue die
   * Einzelaufrufe charselect_gender/_setcloth/_skin (die nur Kleidung und Grundgesicht setzten; Handler bleiben).
   * Nur eigene Charaktere, nur vor der Auswahl; schnelle Klickfolgen: nur die letzte Anfrage wird angewendet.
   */
  onClient('charselect_preview', [arg.int(1)] as const, async (p, charId) => {
    if (p.accountId === null || p.data.get('characterSelected')) return;
    const seq = Number(p.data.get('charPreviewSeq') ?? 0) + 1;
    p.data.set('charPreviewSeq', seq);
    const base = await loadPreviewBase(db(), charId, p.accountId);
    if (!base) return log.warn(`charselect_preview: Charakter ${charId} gehört nicht zu Account ${p.accountId} (Spieler ${p.id})`);
    const appearance = base.ped === 0 ? await loadAppearance(db(), charId, base.gender) : undefined;
    if (!isConnected(p) || p.data.get('characterSelected') || p.data.get('charPreviewSeq') !== seq) return;
    const model = base.ped !== 0 ? base.ped : base.gender ? MODEL_MALE : MODEL_FEMALE;
    p.triggerEvent('iv:skin:apply', JSON.stringify({ model, appearance, at: { ...LOGIN_POS, ground: true } }));
    p.triggerEvent('iv:login:pedVisible', true);
  }, { cost: 2 });

  // CharacterSelectEvent.charselect_gender – Vorschau in der Charakterauswahl.
  onClient('charselect_gender', [arg.bool()] as const, (p, gender) => {
    if (p.data.get('characterSelected')) return;
    setPedModel(p, gender ? MODEL_MALE : MODEL_FEMALE);
  });
}

function loginFailed(p: IvPlayer): void {
  const attempts = Number(p.data.get('loginAttempts') ?? 0) + 1;
  p.data.set('loginAttempts', attempts);
  p.triggerEvent('login_failed');
  if (attempts >= MAX_LOGIN_ATTEMPTS) {
    // Login.vue zeigt nach dem dritten Fehlversuch "Du hast mehrmals dein Passwort falsch eingegeben!".
    setTimeout(() => p.kick('Zu viele fehlgeschlagene Logins!'), 3000);
  }
}

async function attemptLogin(p: IvPlayer, username: string, passwordHash: string, testServer: boolean): Promise<void> {
  const q = db();
  const account = await findAccountByUsername(q, username);
  // Unbekannter Account zählt als Fehlversuch (verrät nicht, ob der Name existiert).
  if (!account) return loginFailed(p);

  const pw = await checkPassword(passwordHash, account.password, account.password_v2);
  if (!pw.ok) return loginFailed(p);

  const verdict = evaluateBan(account);
  if (verdict.banned) return p.kick(verdict.reason);

  const license = primaryLicense(p.identifiers());
  if (!license) return p.kick('Keine Rockstar-Lizenz gefunden.');
  if (account.fivem_license === null) {
    if (!(await bindLicense(q, account.id, license))) {
      const fresh = await findAccountByUsername(q, username);
      if (fresh?.fivem_license !== license) return p.kick('Dieser Account ist mit einer anderen Rockstar-Lizenz verknüpft. Bitte wende dich an den Support.');
    }
    log.info(`Account ${account.id} an ${license.split(':')[0]} gebunden`);
  } else if (account.fivem_license !== license) {
    return p.kick('Dieser Account ist mit einer anderen Rockstar-Lizenz verknüpft. Bitte wende dich an den Support.');
  }

  const other = players.byAccount(account.id);
  if (other && other.id !== p.id) return p.kick('Dieser Account ist bereits eingeloggt!');
  // 12.12.2026 (Audit): Zwischen dieser Prüfung und p.accountId = … liegen mehrere awaits – zwei gleichzeitige Logins
  // auf denselben Account kamen beide durch. Reservierung synchron direkt nach der Prüfung.
  const claim = loginClaims.get(account.id);
  if (claim !== undefined && claim !== p.id && players.find(claim)) return p.kick('Dieser Account ist bereits eingeloggt!');
  loginClaims.set(account.id, p.id);
  try {
    // SEC-09: SHA1-Althash ablösen – vorhandenen scrypt-Hash behalten, sonst neu erzeugen
    const upgradePassword = pw.needsUpgrade ? async () => storeNewPasswordHash(q, account.id, account.password_v2 ?? (await hashPassword(passwordHash))) : null;
    await finishLogin(p, account, testServer, q, upgradePassword);
  } finally {
    if (loginClaims.get(account.id) === p.id) loginClaims.delete(account.id);
  }
}

/** Reservierte Accounts während eines laufenden Logins (accountId → Spieler-ID) */
const loginClaims = new Map<number, number>();

async function finishLogin(p: IvPlayer, account: NonNullable<Awaited<ReturnType<typeof findAccountByUsername>>>, testServer: boolean, q: ReturnType<typeof db>, upgradePassword: (() => Promise<unknown>) | null): Promise<void> {
  const adminLevel = Number(account.adminLevel) || 0;
  if (testServer && adminLevel === 0) return p.kick('Der Testserver ist nur für Teammitglieder.');

  if (upgradePassword) await upgradePassword();
  await recordIdentifiers(q, account.id, p.identifiers().all, p.tokens()).catch((e) => log.error('Identifier konnten nicht gespeichert werden', e));
  const discordId = p.identifiers().discord;
  if (discordId) await bindDiscord(q, account.id, discordId).catch((e) => log.error('Discord-ID konnte nicht gespeichert werden', e));

  clearLoginTimer(p);
  p.accountId = account.id;
  p.accountName = account.username;
  p.data.set('accID', account.id);
  p.data.set('adminlevel', adminLevel);
  p.setShared('adminRank', adminLevel);
  // OPEN-08 behoben: Team-/Fraktionsverwaltung aus der DB laden (Bestand setzte sie nur bis zum nächsten Reconnect)
  setTeamVer(p, Number(account.teamver) === 1 ? 1 : 0);
  setFrakVer(p, Number(account.frakver) === 1 ? 1 : 0);
  // Phase 1c: neue Zusatzrollen (Eventverwaltung, Gamedesign)
  await loadRoles(q, p).catch((e) => log.error('Zusatzrollen konnten nicht geladen werden', e));
  p.setShared('aduty', false);
  p.setShared('spy', false);

  p.triggerEvent('window_force', 'Login');
  const list = await loadCharacterList(q, account.id);
  p.triggerEvent('radar_disable');
  p.dimension = account.id;
  p.setShared('invisible', false);
  p.triggerEvent('cam_setpos', LOGIN_CAM.x, LOGIN_CAM.y, LOGIN_CAM.z, LOGIN_CAM.tx, LOGIN_CAM.ty, LOGIN_CAM.tz);
  setTimeout(() => {
    p.triggerEvent('window_show', 'CharSelect', JSON.stringify(list));
    p.position = LOGIN_POS;
    p.heading = LOGIN_POS.heading;
  }, 500);

  logLogin(account.username, true);
  log.info(`Login: ${account.username} (Account ${account.id}, Spieler ${p.id})`);
}

/** Für Tests/Diagnose. */
export function activeCharacterCount(): number {
  return characters.size;
}
