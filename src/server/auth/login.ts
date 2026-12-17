import { primaryLicense } from '../../shared/identity';
import { checkCode, enterCode } from '../economy/referral';
import { arg } from '../../shared/validation';
import { characters } from '../character/character';
import { canCreate, createCharacter, CREATE_ERROR_TEXT, loadCharacterSlots, validateNewCharacter } from '../character/create';
import { MODEL_FEMALE, MODEL_MALE, selectCharacter } from '../character/lifecycle';
import { loadAppearance, setPedModel } from '../character/skin';
import { notifyTeam } from '../anticheat/report';
import { loadConfig, type ServerConfig } from '../core/config';
import { db, type Queryable } from '../core/db';
import { sendWebhook } from '../core/discord';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import { logAnticheat, logLogin } from '../core/gamelog';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { checkPassword, hashPassword } from '../core/password';
import { setFrakVer, setTeamVer } from '../core/permissions';
import { loadRoles } from '../core/rights';
import { loadPlayerRankId } from '../admin/ranks';
import { defineSetting } from '../core/server-settings';
import { MINUTES_MS, scaledSetting } from '../core/tuning';
import { isConnected, players, type IvPlayer } from '../core/player';
import { world } from '../core/world';
import {
  accountDiscordId,
  type AccountRow,
  type CharacterListEntry,
  bindDiscord,
  bindLicense,
  characterBelongsToAccount,
  evaluateBan,
  findAccountById,
  findAccountByLicense,
  findAccountByUsername,
  findAccountsByDiscord,
  isDiscordId,
  loadCharacterList,
  loadPreviewBase,
  recordIdentifiers,
  steamBanVerdict,
  storeNewPasswordHash,
} from './accounts';
import { discordAccountCreatedAt, discordAuthConfig, discordCheckConfigured, guildChecker, type MemberCheck } from './discord-guild';
import { rulesConfig, rulesConfigured, rulesLink, rulesRoleRequired } from './discord-rules';
import { AUTH_TEXT, notMemberText, testServerCreatedText, tooYoungText, rulesMissingText } from './messages';
import { createAccount, findAccountsSharingSteam, findAccountsSharingTokens, sharedDeviceText, sharedSteamText, syncAccountName } from './registration';

/**
 * AUTH-01/AUTH-02 – Port von PlayerConnected (Login-Bildschirm), RemoteEvent/Login/LoginEvent.cs
 * und RemoteEvent/Character/CharacterSelectEvent.cs.
 *
 * 13.12.2026 – Betreiberentscheidung „First-Connect + Discord“ (docs/phase2/DECISIONS.md):
 *   - Lizenz bekannt (account.fivem_license)  → automatischer Login ohne Passwort, wenn Discord passt (sonst Discord
 *     binden, falls der Account noch keine Discord-ID hat)
 *   - Lizenz unbekannt, Discord-ID gehört einem RageMP-Account → einmalige Verknüpfung mit Name + altem Passwort
 *     (login_sendInformation, Name fest vorgegeben)
 *   - sonst Auswahl im Login-Fenster: neuen Account anlegen (login_createAccount: Discord-Mitgliedschaft, Name aus
 *     Discord) oder alten Account einmalig mit Name + Passwort verknüpfen. Eine automatische Neuanlage ohne Auswahl
 *     würde RageMP-Spielern ohne gespeicherte Discord-ID die Verknüpfung ihres alten Accounts unmöglich machen
 *     (die Lizenz wäre dann schon vergeben).
 */
const log = createLogger('auth:login');

/** 13.12.2026: optional – bestehende Accounts bei jedem Login erneut auf Discord-Mitgliedschaft prüfen (Standard aus) */
const discordRecheck = defineSetting({
  key: 'auth.discordRecheck',
  label: 'Discord-Mitgliedschaft bei jedem Login prüfen (bestehende Accounts)',
  category: 'Server',
  type: 'bool',
  default: false,
  hint: 'Neue Accounts werden immer geprüft. Bei Discord-Störung kommen bestehende Accounts trotzdem rein.',
});
/** 13.12.2026: optional – Mindestalter des Discord-Kontos für neue Accounts (Tage, 0 = aus) */
const discordMinAgeDays = defineSetting({
  key: 'auth.discordMinAgeDays',
  label: 'Mindestalter des Discord-Kontos für neue Accounts (Tage, 0 = aus)',
  category: 'Server',
  type: 'int',
  default: 0,
  min: 0,
  max: 3650,
});
/** 13.12.2026 (Betreiber): Accountname bei jedem Login an den Discord-Namen angleichen (Standard an) */
const discordNameSync = defineSetting({
  key: 'auth.discordNameSync',
  label: 'Accountname beim Login an den Discord-Namen angleichen',
  category: 'Server',
  type: 'bool',
  default: true,
  hint: 'Gilt für alle Accounts mit Discord-ID. Ohne Bot-Konfiguration oder bei Discord-Störung bleibt der Name; der Login wird nie blockiert.',
});

/** Convars bei Bedarf lesen (wenige GetConvar-Aufrufe, nur beim Anmelden) */
const cfg = (): ServerConfig => loadConfig();

export const LOGIN_CAM = { x: -1596.016, y: -1037.1941, z: 13.018749, tx: -1603.9207, ty: -1047.5209, tz: 12.994145 } as const;
export const LOGIN_POS = { x: -1603.9207, y: -1047.5209, z: 12.994145, heading: -40.27279 } as const;
/** Login.vue zählt 4:59 Minuten herunter; danach wird jetzt serverseitig getrennt (Bestand: kein Handler). */
export const LOGIN_TIMEOUT_MS = 5 * 60_000;
/** 13.12.2026: Zeit bis zum Kick ohne Login – live über /settings (Standard LOGIN_TIMEOUT_MS) */
const loginTimeoutMs = scaledSetting('auth.loginTimeout', 'Anmeldung: Kick ohne Login nach', 'Server', MINUTES_MS, LOGIN_TIMEOUT_MS, { min: 1, max: 60 });
/**
 * LOADKICK 16.12.2026 (Betreibermeldung: „Laden dauert so lange, dass man getrennt wird“ – seit den Asset-Packs,
 * ~1,4 GB beim ersten Verbinden): Die Login-Frist lief schon ab playerJoining, also während des Ladebildschirms.
 * Jetzt: eigene, längere Frist bis der Client „bereit“ meldet (Schutz gegen Clients, die nie fertig werden), die
 * eigentliche Login-Frist startet erst mit dem Login-Fenster (showLoginScreen).
 */
export const LOADING_TIMEOUT_MS = 30 * 60_000;
const loadingTimeoutMs = scaledSetting('auth.loadingTimeout', 'Anmeldung: Kick, wenn das Laden länger dauert als', 'Server', MINUTES_MS, LOADING_TIMEOUT_MS, { min: 5, max: 120 });
export const LOGIN_TIMEOUT_TEXT = 'Du hast dich nicht in der vorgegebenen Zeit eingeloggt.';
export const LOADING_TIMEOUT_TEXT = 'Das Laden hat zu lange gedauert. Bitte erneut verbinden (die Dateien sind dann schon heruntergeladen).';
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
  const entry = await resolveEntry(p);
  if (!entry || !isConnected(p) || p.accountId !== null) return;
  p.data.set('loginMode', entry.mode);
  // Verknüpfung eines erkannten RageMP-Accounts: Name fest vorgegeben, der Server nimmt nur diesen (login_sendInformation)
  p.data.set('loginPrefill', entry.mode === 'link' ? entry.name : '');

  // Automatischer Login: kein Login-Fenster, nach den Prüfungen direkt die Charakterauswahl (finishLogin)
  if (entry.mode !== 'auto') p.triggerEvent('window_show', 'Login', JSON.stringify({ mode: entry.mode, name: entry.name }));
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
  if (entry.mode === 'auto') await exclusive(p, () => enterAccount(p, entry.account, null));
}

type Entry = { mode: 'auto'; account: AccountRow; name: string } | { mode: 'link' | 'choose'; name: string };

/**
 * Welcher Weg? Lizenz bekannt → automatisch; Discord-ID gehört einem noch nicht gebundenen Account → einmalige
 * Verknüpfung mit Passwort; sonst Auswahl (neu anlegen oder alten Account verknüpfen). null = getrennt.
 */
async function resolveEntry(p: IvPlayer): Promise<Entry | null> {
  const ids = p.identifiers();
  const license = primaryLicense(ids);
  if (!license) return p.kick(AUTH_TEXT.noLicense), null;
  if (!isDiscordId(ids.discord)) return p.kick(AUTH_TEXT.discordMissing), null;
  const q = db();
  const byLicense = await findAccountByLicense(q, license);
  if (byLicense) return { mode: 'auto', account: byLicense, name: byLicense.username };
  const byDiscord = await findAccountsByDiscord(q, ids.discord);
  if (byDiscord.length > 1) return p.kick(AUTH_TEXT.discordAmbiguous), null;
  const linked = byDiscord[0];
  if (linked) {
    if (linked.fivem_license !== null) return p.kick(AUTH_TEXT.discordOtherLicense), null;
    return { mode: 'link', name: linked.username };
  }
  return { mode: 'choose', name: '' };
}

/** Ein Anmeldevorgang je Spieler gleichzeitig (Passwort, automatisch, Neuanlage) */
async function exclusive(p: IvPlayer, fn: () => Promise<void>): Promise<void> {
  if (p.accountId !== null || p.data.get('loginBusy')) return;
  p.data.set('loginBusy', true);
  try {
    await fn();
  } catch (e) {
    // Gesamtprüfung 13.12.2026: Serverfehler (z. B. DB) ließ das Login-Fenster mit gesperrten Knöpfen bzw. einen halb
    // eingeloggten Spieler ohne Charakterauswahl bis zur Frist hängen – laut loggen und mit Meldung trennen
    log.error(`Anmeldung von Spieler ${p.id} fehlgeschlagen`, e);
    if (isConnected(p)) p.kick(AUTH_TEXT.loginError);
  } finally {
    p.data.delete('loginBusy');
  }
}

/** Eigener Bucket je Einloggenden (keine Sicht auf die Spielwelt/andere Spieler vor dem Login) */
const loginBucket = () => 10000 + Math.floor(Math.random() * 90000);

/** Frist bis zum Kick ohne Login; Standard = Login-Frist ab dem Login-Fenster, `loading` = Ladefrist ab dem Beitritt */
function armLoginTimer(p: IvPlayer, phase: 'login' | 'loading' = 'login'): void {
  clearLoginTimer(p);
  const ms = phase === 'loading' ? loadingTimeoutMs() : loginTimeoutMs();
  const text = phase === 'loading' ? LOADING_TIMEOUT_TEXT : LOGIN_TIMEOUT_TEXT;
  loginTimers.set(
    p.id,
    setTimeout(() => {
      if (p.accountId === null) p.kick(text);
    }, ms),
  );
}

export function registerLogin(): void {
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
    armLoginTimer(p, 'loading'); // LOADKICK: Ladebildschirm zählt nicht zur Login-Frist
  });

  // Ersatz für ServerEvent.PlayerConnected: der Client meldet sich, sobald Skript und NUI bereit sind.
  onClient(
    'iv:auth:clientReady',
    [],
    async (p) => {
      if (p.accountId !== null || p.data.get('loginScreenShown')) return;
      p.data.set('loginScreenShown', true);
      try {
        await showLoginScreen(p);
      } catch (e) {
        // Gesamtprüfung 13.12.2026: Fehler (z. B. DB beim Ermitteln des Login-Wegs) ließ den Spieler bis zur Frist
        // (5 min) ohne Fenster hängen – Markierung zurücknehmen, laut loggen und mit Meldung trennen
        p.data.delete('loginScreenShown');
        log.error(`Login-Bildschirm für Spieler ${p.id} fehlgeschlagen`, e);
        if (isConnected(p) && p.accountId === null) p.kick(AUTH_TEXT.loginError);
      }
    },
    { requireLogin: false },
  );

  // login_getUsername entfernt 12.12.2026 (tot): kein Client/UI fragte an, Vorbelegung kommt mit dem Login-Fenster (loginPrefill)

  onClient(
    'login_sendInformation',
    [arg.str(64), arg.optional(arg.str(64), '')] as const,
    async (p, passwordHash, usernameRaw) => {
      if (p.accountId !== null || p.data.get('loginBusy')) return;
      // 13.12.2026: Bei erkannter Lizenz gibt es kein Passwort-Login mehr (automatisch) – nur Verknüpfung/Auswahl.
      // Gesamtprüfung 13.12.2026: nur nach dem Login-Fenster (link/choose) – vor iv:auth:clientReady war loginMode
      // leer und umging diese Sperre (fremden Account mit eigener, schon gebundener Lizenz verknüpfen)
      const mode = p.data.get('loginMode');
      if (mode !== 'link' && mode !== 'choose') return;
      // Gesamtprüfung 13.12.2026: nach dem letzten Fehlversuch bis zum Kick keine weiteren Passwörter prüfen
      if (Number(p.data.get('loginAttempts') ?? 0) >= MAX_LOGIN_ATTEMPTS) return;
      // Erkannter Account (Discord/Lizenz) ist im Login-Fenster gesperrt – serverseitig gilt nur dieser Name.
      const prefill = String(p.data.get('loginPrefill') ?? '');
      const username = prefill || usernameRaw.trim();
      if (!PASSWORD_HASH.test(passwordHash) || !USERNAME.test(username)) return loginFailed(p);
      await exclusive(p, () => attemptLogin(p, username, passwordHash));
    },
    { requireLogin: false, cost: 5 },
  );

  // 13.12.2026 („First-Connect + Discord“): neuen Account anlegen – nur angeboten, wenn weder Lizenz noch Discord-ID
  // einem Account gehören (Auswahl im Login-Fenster). Alle Prüfungen laufen hier erneut serverseitig.
  onClient(
    'login_createAccount',
    [],
    async (p) => {
      if (p.accountId !== null || p.data.get('loginMode') !== 'choose') return;
      await exclusive(p, () => createAndEnter(p));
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
    await enterCharacter(p, charId);
  });

  /**
   * 13.12.2026 (Betreiberauftrag, Folge ADR-036): neuen Charakter in der Charakterauswahl anlegen – nur solange die
   * Anzahl unter account.maxCharacters liegt. Alles wird hier geprüft (Name, Geburtsdatum, Geschlecht, Obergrenze,
   * Name frei); angelegt in einer Transaktion (character/create.ts). Danach wie login_select: der Charakter hat noch
   * kein Aussehen (created = 0) → Creator. Testserver: Nicht-Teammitglieder erreichen die Auswahl nie (finishLogin).
   */
  onClient(
    'charselect_create',
    [arg.str(64), arg.str(64), arg.str(10), arg.int(0, 1), arg.optional(arg.str(16), '')] as const,
    async (p, firstname, lastname, birthDate, gender, referralCode) => {
      const fail = (text: string) => p.triggerEvent('charselect_createResult', false, text);
      // Gesamtprüfung 13.12.2026: characterSelected bleibt still – ein Laden läuft bereits und meldet selbst (Erfolg →
      // Creator/Spiel, Fehlschlag → Auswahl neu, siehe enterCharacter); die Antwort käme sonst nach dem Erfolg an.
      if (p.data.get('characterSelected')) return;
      // Gesamtprüfung 13.12.2026: dieser Abbruch wird gemeldet (Formular blieb sonst gesperrt „wird angelegt …“)
      if (cfg().testServer && Number(p.data.get('adminlevel') ?? 0) === 0) return fail('Der Testserver ist nur für Teammitglieder.'); // Testserver nur für Teammitglieder
      const input = validateNewCharacter({ firstname, lastname, birthDate, gender });
      if (!input.ok) return fail(input.error);
      // REFERRAL 18.12.2026: Werbe-Code (optional) nur beim ersten Charakter; vor dem Anlegen prüfen, damit ein Tippfehler
      // korrigiert werden kann, gespeichert wird er nach erfolgreicher Anlage
      const code = referralCode.trim();
      if (code) {
        const [n] = await db().query<{ n: number }>('SELECT COUNT(*) AS `n` FROM `characters` WHERE `account_id` = ?', [p.accountId!]);
        if (Number(n?.n ?? 0) > 0) return fail('Den Werbe-Code gibst du nur beim ersten Charakter ein (später im UCP auf der Website).');
        const chk = await checkCode(p.accountId!, code);
        if (!chk.ok) return fail(chk.error);
      }
      // Wie login_select vor dem await sperren: Doppelklick legt nicht zwei Charaktere an und lädt nicht parallel
      p.data.set('characterSelected', true);
      let res: Awaited<ReturnType<typeof createCharacter>>;
      try {
        res = await createCharacter(db(), p.accountId!, p.accountName ?? String(p.accountId), input.data);
      } catch (e) {
        log.error(`charselect_create: Anlage für Account ${p.accountId} fehlgeschlagen`, e);
        res = { ok: false, reason: 'busy' };
      }
      if (!res.ok) {
        p.data.delete('characterSelected');
        if (isConnected(p)) fail(CREATE_ERROR_TEXT[res.reason]);
        return;
      }
      if (code) {
        const linked = await enterCode(p.accountId!, code, { late: false }).catch((e: unknown) => {
          log.error(`Werbe-Code für Account ${p.accountId} nicht gespeichert`, e);
          return null;
        });
        if (linked && !linked.ok) log.warn(`Werbe-Code für Account ${p.accountId} abgelehnt: ${linked.error}`);
      }
      if (!isConnected(p)) return; // bleibt angelegt; beim nächsten Login in der Auswahl, Creator folgt dann
      p.triggerEvent('charselect_createResult', true, '');
      await enterCharacter(p, res.characterId);
    },
    { cost: 5 },
  );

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

/** Ausgewählten (oder gerade angelegten) Charakter laden – die Sperre `characterSelected` ist bereits gesetzt */
async function enterCharacter(p: IvPlayer, charId: number): Promise<void> {
  // Audit 12.12.2026: Fehler beim Laden ließ den Spieler mit gesperrter Auswahl hängen. Ein teilweise geladener
  // Charakter darf nicht ein zweites Mal geladen werden – daher sauber trennen (Verlassen-Hooks räumen auf).
  try {
    if (!(await selectCharacter(p, charId)) && isConnected(p) && p.accountId !== null) {
      // Gesamtprüfung 13.12.2026: Laden fehlgeschlagen (Charakter fehlt) – Auswahl neu anzeigen statt Hängen
      // (Auswahl war geschlossen bzw. das Anlage-Formular blieb nach dem Erfolg gesperrt)
      const payload = await charSelectPayload(db(), p.accountId);
      if (!isConnected(p) || p.data.get('characterSelected')) return;
      p.triggerEvent('window_force', 'CharSelect');
      p.triggerEvent('window_show', 'CharSelect', JSON.stringify(payload));
      p.triggerEvent('mouse_set', true);
      notify(p, 'red', 'Charakter', 'Der Charakter konnte nicht geladen werden. Bitte versuche es erneut.');
    }
  } catch (e) {
    log.error(`login_select: Charakter ${charId} (Account ${p.accountId}) konnte nicht geladen werden`, e);
    if (isConnected(p)) p.kick('Dein Charakter konnte nicht geladen werden. Bitte verbinde dich neu.');
  }
}

/**
 * Daten der Charakterauswahl. Seit 13.12.2026 ein Objekt (vorher nur die Liste; CharSelect.vue versteht beides):
 * `canCreate` blendet „Neuer Charakter“ ein – maßgeblich bleibt die Prüfung in charselect_create.
 */
export async function charSelectPayload(
  q: Queryable,
  accountId: number,
): Promise<{ characters: CharacterListEntry[]; maxCharacters: number; canCreate: boolean }> {
  const list = await loadCharacterList(q, accountId);
  const slots = (await loadCharacterSlots(q, accountId)) ?? { maxCharacters: 1, characterCount: list.length };
  return { characters: list, maxCharacters: slots.maxCharacters, canCreate: canCreate(slots) };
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

async function attemptLogin(p: IvPlayer, username: string, passwordHash: string): Promise<void> {
  const q = db();
  const account = await findAccountByUsername(q, username);
  // Unbekannter Account zählt als Fehlversuch (verrät nicht, ob der Name existiert).
  if (!account) return loginFailed(p);

  const pw = await checkPassword(passwordHash, account.password, account.password_v2);
  if (!pw.ok) return loginFailed(p);

  // SEC-09: SHA1-Althash ablösen – vorhandenen scrypt-Hash behalten, sonst neu erzeugen
  const upgradePassword = pw.needsUpgrade ? async () => storeNewPasswordHash(q, account.id, account.password_v2 ?? (await hashPassword(passwordHash))) : null;
  await enterAccount(p, account, upgradePassword);
}

/**
 * Gemeinsamer Abschluss aller Wege (Passwort-Verknüpfung, automatisch, Neuanlage): Bann, Lizenz- und Discord-Bindung,
 * optional Mitgliedschaft, Doppel-Login-Schutz, dann finishLogin.
 */
async function enterAccount(p: IvPlayer, account: AccountRow, upgradePassword: (() => Promise<unknown>) | null): Promise<void> {
  const q = db();
  const verdict = evaluateBan(account);
  if (verdict.banned) return p.kick(verdict.reason);

  const ids = p.identifiers();
  const license = primaryLicense(ids);
  if (!license) return p.kick('Keine Rockstar-Lizenz gefunden.');
  if (account.fivem_license !== null && account.fivem_license !== license) return p.kick(AUTH_TEXT.licenseMismatch);

  // 13.12.2026: Discord-Pflicht – der Account muss zur Discord-ID passen bzw. wird jetzt daran gebunden
  const discord = ids.discord;
  if (!isDiscordId(discord)) return p.kick(AUTH_TEXT.discordMissing);
  for (const other of await findAccountsByDiscord(q, discord)) {
    if (other.id === account.id) continue;
    const v = evaluateBan(other);
    if (v.banned) return p.kick(v.reason); // Bann über die Discord-ID gilt für alle Accounts dieser ID
  }
  const bound = accountDiscordId(account);
  if (bound && bound !== discord) return p.kick(AUTH_TEXT.discordMismatch);
  if (!bound) {
    if (!(await bindDiscord(q, account.id, discord))) {
      const fresh = await findAccountById(q, account.id);
      if (!fresh || accountDiscordId(fresh) !== discord) return p.kick(AUTH_TEXT.discordTaken);
    }
    log.info(`Account ${account.id}: Discord-ID verknüpft`);
  }

  // 13.12.2026 („Steam-ID binden“, Steam freiwillig): Bann über die Steam-ID wie beim Verbinden (connect.ts)
  const steamBan = await steamBanVerdict(q, ids.steam);
  if (steamBan.banned) return p.kick(steamBan.reason);

  let member: MemberCheck | null = null;
  if (discordRecheck.get()) {
    const r = await guildChecker().check(discord);
    member = r;
    if (r.status === 'notMember') return p.kick(notMemberText(discordAuthConfig().invite, false));
    // Störung/fehlende Konfiguration: bestehende Accounts nicht aussperren (nur neue Accounts werden dann abgewiesen)
    if (r.status === 'error' || r.status === 'unconfigured') log.warn(`Mitgliedsprüfung für Account ${account.id} übersprungen (${r.status})`);
  }
  if (!isConnected(p)) return;

  if (account.fivem_license === null) {
    if (!(await bindLicense(q, account.id, license))) {
      const fresh = await findAccountById(q, account.id);
      if (fresh?.fivem_license !== license) {
        // Gesamtprüfung 13.12.2026: Lizenz gehört schon einem anderen Account → nicht doppelt binden
        const holder = await findAccountByLicense(q, license);
        return p.kick(holder && holder.id !== account.id ? AUTH_TEXT.licenseTaken : AUTH_TEXT.licenseMismatch);
      }
    }
    log.info(`Account ${account.id} an ${license.split(':')[0]} gebunden`);
  }

  const other = players.byAccount(account.id);
  if (other && other.id !== p.id) return p.kick('Dieser Account ist bereits eingeloggt!');
  // 12.12.2026 (Audit): Zwischen dieser Prüfung und p.accountId = … liegen mehrere awaits – zwei gleichzeitige Logins
  // auf denselben Account kamen beide durch. Reservierung synchron direkt nach der Prüfung.
  const claim = loginClaims.get(account.id);
  if (claim !== undefined && claim !== p.id && players.find(claim)) return p.kick('Dieser Account ist bereits eingeloggt!');
  loginClaims.set(account.id, p.id);
  try {
    // Erst nach der Reservierung: keine zweite Sitzung dieses Accounts hält dann noch den alten Namen (p.accountName)
    const current = await syncNameOnLogin(account, discord, member);
    if (!isConnected(p)) return;
    await finishLogin(p, current, cfg().testServer, q, upgradePassword);
  } finally {
    if (loginClaims.get(account.id) === p.id) loginClaims.delete(account.id);
  }
}

/**
 * 13.12.2026 (Betreiber): Accountname = Discord-Name. Discord-Name über dieselbe Bot-Abfrage wie bei der Neuanlage
 * (global_name, sonst username; 60 s Zwischenspeicher, gleichzeitige Anfragen geteilt). Für den Abgleich wird höchstens
 * NAME_SYNC_WAIT_MS gewartet – läuft die Abfrage länger, geht der Login ohne Abgleich weiter (die Anfrage läuft im
 * Hintergrund zu Ende und füllt den Zwischenspeicher für den nächsten Login). Bot nicht eingerichtet, Störung, kein
 * Mitglied, leerer Name, Einstellung aus oder Datenbankfehler: Name bleibt, Login wird nie abgebrochen.
 */
const NAME_SYNC_WAIT_MS = 2000;

function within<T>(job: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([job, timeout]).finally(() => clearTimeout(timer));
}

async function syncNameOnLogin(account: AccountRow, discord: string, known: MemberCheck | null): Promise<AccountRow> {
  if (!discordNameSync.get()) return account;
  try {
    if (!known && !discordCheckConfigured(discordAuthConfig())) return account;
    const r = known ?? (await within(guildChecker().check(discord), NAME_SYNC_WAIT_MS));
    if (!r) {
      log.warn(`Namensabgleich für Account ${account.id} übersprungen (Discord antwortet nicht innerhalb von ${NAME_SYNC_WAIT_MS} ms)`);
      return account;
    }
    if (r.status !== 'member' || !r.name) return account;
    const res = await syncAccountName(db(), account.id, r.name);
    if (res.status === 'failed') {
      log.warn(`Namensabgleich für Account ${account.id} nicht möglich: ${res.detail} – Name bleibt`);
      return account;
    }
    return res.username === account.username ? account : { ...account, username: res.username };
  } catch (e) {
    log.error(`Namensabgleich für Account ${account.id} fehlgeschlagen – Name bleibt`, e);
    return account;
  }
}

/**
 * Neuanlage (login_createAccount): Lizenz + Discord-ID frei, Discord-Konto alt genug, Mitglied im IslandV-Discord
 * (Testserver ohne Bot-Konfiguration: übersprungen), Name aus Discord. Danach Multiaccount-Hinweis und Login.
 */
async function createAndEnter(p: IvPlayer): Promise<void> {
  const ids = p.identifiers();
  const license = primaryLicense(ids);
  if (!license) return p.kick(AUTH_TEXT.noLicense);
  const discord = ids.discord;
  if (!isDiscordId(discord)) return p.kick(AUTH_TEXT.discordMissing);
  const q = db();
  // Zwischen Fenster und Klick kann sich etwas geändert haben (zweiter Client, Website)
  if (await findAccountByLicense(q, license)) return p.kick(AUTH_TEXT.licenseTaken);
  const sameDiscord = await findAccountsByDiscord(q, discord);
  for (const a of sameDiscord) {
    const v = evaluateBan(a);
    if (v.banned) return p.kick(v.reason);
  }
  if (sameDiscord.length) return p.kick(AUTH_TEXT.discordTaken);

  const minDays = discordMinAgeDays.get();
  if (minDays > 0) {
    const created = discordAccountCreatedAt(discord);
    if (!created || Date.now() - created.getTime() < minDays * 86_400_000) return p.kick(tooYoungText(minDays));
  }

  const auth = discordAuthConfig();
  let name: string;
  if (!discordCheckConfigured(auth)) {
    if (!cfg().testServer) {
      log.warn('Neuanlage abgewiesen: Discord-Prüfung nicht eingerichtet (islandv_discord_bot_token/islandv_discord_guild_id)');
      return p.kick(AUTH_TEXT.creationDisabled);
    }
    log.warn(`Testserver ohne Discord-Bot: Mitgliedsprüfung für Spieler ${p.id} übersprungen, Name aus FiveM`);
    name = p.displayName;
  } else {
    let r = await guildChecker().check(discord);
    if (r.status === 'notMember') return p.kick(notMemberText(auth.invite, true));
    if (r.status !== 'member') return p.kick(AUTH_TEXT.discordUnavailable);
    // RULESROLE 17.12.2026 (Betreiber): nur mit Regelwerk-Rolle (Button „Akzeptieren“ im Discord, vergeben vom
    // Bot-Dienst auf dem VPS). Fehlt die Rolle im Zwischenspeicher (bis 60 s alt), einmal frisch bei Discord nachfragen –
    // wer gerade geklickt hat, kommt so sofort durch.
    const rules = rulesConfig();
    const needsRole = rulesRoleRequired.get() && rulesConfigured(rules);
    if (needsRole && !(r.roles ?? []).includes(rules.roleId)) {
      guildChecker().forget(discord);
      r = await guildChecker().check(discord);
      if (r.status === 'notMember') return p.kick(notMemberText(auth.invite, true));
      if (r.status !== 'member') return p.kick(AUTH_TEXT.discordUnavailable);
    }
    if (needsRole && !(r.roles ?? []).includes(rules.roleId)) {
      log.info(`Neuanlage abgewiesen: Regelwerk nicht angenommen (Spieler ${p.id})`);
      return p.kick(rulesMissingText(rulesLink(auth.guildId, rules)));
    }
    name = r.name || p.displayName;
  }
  if (!isConnected(p) || p.accountId !== null) return;

  const res = await createAccount(db(), { name, discordId: discord, license });
  if (!res.ok) {
    return p.kick(res.reason === 'license' ? AUTH_TEXT.licenseTaken : res.reason === 'discord' ? AUTH_TEXT.discordTaken : AUTH_TEXT.nameExhausted);
  }
  const account = res.account;
  await reportSharedDevices(account, p.tokens()).catch((e) => log.error('Multiaccount-Prüfung fehlgeschlagen', e));
  if (!isConnected(p)) return;
  if (cfg().testServer && (Number(account.adminLevel) || 0) === 0) return p.kick(testServerCreatedText(account.username));
  await enterAccount(p, account, null);
}

/**
 * Multiaccount-Hinweis bei der Neuanlage (Betreiberentscheidung: KEIN automatischer Bann/keine Sperre): stimmen
 * Geräte-Kennungen mit anderen Accounts überein → Team ab Level 3 ingame (wie Anti-Cheat-Hinweise), log_anticheat
 * und Discord-Webhook „anticheat“ (islandv_webhook_anticheat, falls gesetzt).
 */
async function reportSharedDevices(account: AccountRow, tokens: readonly string[]): Promise<void> {
  const others = await findAccountsSharingTokens(db(), account.id, tokens);
  if (others.length === 0) return;
  reportMultiaccount(account, sharedDeviceText(account, others), 'Multiaccount-Hinweis (neuer Account)');
}

/** Gemeinsamer Meldeweg der Multiaccount-Hinweise (Geräte-Kennung, Steam-ID): Team ab Level 3, log_anticheat, Webhook */
function reportMultiaccount(account: AccountRow, text: string, title: string): void {
  log.warn(`Multiaccount-Hinweis: ${text}`);
  notifyTeam('Multiaccount', text, { onlyToggleChat: false, color: 'yellow', seconds: 20 });
  logAnticheat(account.id, 0, `Multiaccount-Hinweis: ${text}`);
  sendWebhook(cfg().webhooks.anticheat, 'Multiaccount', { title, description: text.slice(0, 4000), color: '16753920' });
}

/** Reservierte Accounts während eines laufenden Logins (accountId → Spieler-ID) */
const loginClaims = new Map<number, number>();

async function finishLogin(p: IvPlayer, account: AccountRow, testServer: boolean, q: ReturnType<typeof db>, upgradePassword: (() => Promise<unknown>) | null): Promise<void> {
  const adminLevel = Number(account.adminLevel) || 0;
  if (testServer && adminLevel === 0) return p.kick('Der Testserver ist nur für Teammitglieder.');

  if (upgradePassword) await upgradePassword();
  // 13.12.2026 („Steam-ID binden“): Steam-ID an einem anderen Account → Hinweis (keine Sperre). Vor recordIdentifiers
  // prüfen: nur beim ersten Auftreten des Paares Account ↔ Steam-ID melden (findAccountsSharingSteam).
  const steamShared = await findAccountsSharingSteam(q, account.id, p.identifiers().steam).catch((e) => {
    log.error('Steam-Multiaccount-Prüfung fehlgeschlagen', e);
    return [];
  });
  await recordIdentifiers(q, account.id, p.identifiers().all, p.tokens()).catch((e) => log.error('Identifier konnten nicht gespeichert werden', e));
  if (steamShared.length) reportMultiaccount(account, sharedSteamText(account, steamShared), 'Multiaccount-Hinweis (Steam-ID)');
  // Discord-ID wird seit 13.12.2026 vorher in enterAccount gebunden (Pflicht, Konflikt → Abweisung)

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
  await loadPlayerRankId(q, p); // ADMINRANG 17.12.2026: eigener Rangname (Rechte bleiben an der Stufe)
  p.setShared('aduty', false);
  p.setShared('spy', false);

  p.triggerEvent('window_force', 'Login');
  p.triggerEvent('iv:auth:loggedIn');
  const list = await charSelectPayload(q, account.id);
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
