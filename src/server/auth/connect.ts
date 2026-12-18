import { parseIdentifiers, primaryLicense } from '../../shared/identity';
import { loadConfig } from '../core/config';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { world } from '../core/world';
import { anyErasurePending, ERASURE_CONNECT_TEXT } from '../admin/privacy';
import { maintenanceConnectVerdict } from '../ops/maintenance';
import { accountDiscordId, evaluateBan, findAccountByLicense, findAccountsByDiscord, isDiscordId, steamBanVerdict } from './accounts';
import { announceDiscordAuth } from './discord-guild';
import { registerRulesButtonCommand } from './discord-rules';
import './discord-sync-settings'; // DISCORDSYNC 17.12.2026: Einstellungen des Bot-Abgleichs in /settings
import { AUTH_TEXT } from './messages';

/**
 * AUTH-01 – Port von ServerEvent/PlayerConnected.cs (Verbindungsprüfungen).
 *
 * RAGE kannte den Accountnamen schon beim Verbinden (player.Name). Unter FiveM ist der Anzeigename frei wählbar,
 * deshalb läuft die Prüfung hier über die Rockstar-Lizenz:
 *   - allowConnect=false            → "Der Server wird neugestartet!"   (unverändert)
 *   - keine Rockstar-Lizenz          → Abweisung (ersetzt "Spieler nicht gefunden!")
 *   - an Lizenz gebundener Account gebannt / zeitgebannt → Meldungen unverändert
 * Accounts, die noch nicht an eine Lizenz gebunden sind, werden beim Login erneut geprüft (login.ts).
 *
 * 13.12.2026 (Betreiberentscheidung „First-Connect + Discord“):
 *   - Discord-Pflicht: ohne discord:-Identifier keine Verbindung (Hinweis auf Desktop-App/Verknüpfung in FiveM)
 *   - Bans gelten auch über die Discord-ID (jeder gebannte Account mit dieser Discord-ID weist ab)
 *   - Account der Lizenz mit anderer Discord-ID → Abweisung; Account ohne Discord-ID, dessen Discord-ID schon ein
 *     anderer Account trägt → Abweisung (Support). Das eigentliche Binden passiert beim Login (login.ts).
 *   - Discord-ID gehört zu einem Account mit anderer Lizenz → Abweisung (Support)
 *   - Nachtrag „Steam-ID binden“: Bann gilt auch über die Steam-ID (account_identifiers type='steam'); Steam ist
 *     freiwillig – ohne steam:-Identifier entfällt nur diese Prüfung
 * Die Mitgliedschaft im Discord-Server wird erst bei der Neuanlage geprüft (login.ts): beim Verbinden ist noch nicht
 * entschieden, ob jemand einen neuen Account anlegt oder einen RageMP-Account verknüpft.
 */
const log = createLogger('auth:connect');

interface Deferrals {
  defer(): void;
  update(message: string): void;
  done(failureReason?: string): void;
}

function identifiersOf(src: string): string[] {
  const out: string[] = [];
  const n = GetNumPlayerIdentifiers(src);
  for (let i = 0; i < n; i++) {
    const id = GetPlayerIdentifier(src, i);
    if (id) out.push(id);
  }
  return out;
}

export function registerConnectionChecks(): void {
  announceDiscordAuth(loadConfig().testServer);
  // RULESROLE 17.12.2026: Posten des Regelwerk-Buttons; die Klicks verarbeitet der eigenständige Bot-Dienst auf dem VPS
  registerRulesButtonCommand();
  on('playerConnecting', (_name: string, _setKickReason: (reason: string) => void, deferrals: Deferrals) => {
    const src = String(source);
    deferrals.defer();
    // Laut FiveM-Doku muss nach defer() mindestens ein Tick vergehen, bevor update()/done() aufgerufen wird.
    setTimeout(() => {
      void check(src, deferrals);
    }, 0);
  });
}

/** Prüfungen nach Lizenz und Discord. Liefert den Abweisungstext oder null (darf verbinden). */
export async function connectionVerdict(q: Queryable, identifiers: readonly string[]): Promise<string | null> {
  const ids = parseIdentifiers(identifiers);
  const license = primaryLicense(ids);
  if (!license) return AUTH_TEXT.noLicense;
  const discord = ids.discord;
  if (!isDiscordId(discord)) return AUTH_TEXT.discordMissing;

  const account = await findAccountByLicense(q, license);
  if (account) {
    const verdict = evaluateBan(account);
    if (verdict.banned) return verdict.reason;
  }
  const sameDiscord = await findAccountsByDiscord(q, discord);
  for (const a of sameDiscord) {
    const verdict = evaluateBan(a);
    if (verdict.banned) return verdict.reason;
  }
  // 13.12.2026 („Steam-ID binden“, Steam freiwillig): Bann gilt auch über die Steam-ID; ohne Steam keine Prüfung
  const steamBan = await steamBanVerdict(q, ids.steam);
  if (steamBan.banned) return steamBan.reason;
  // PRIVACY 18.12.2026: offener Löschauftrag – bis zur Ausführung beim nächsten Start nicht mehr einloggen
  if (await anyErasurePending(q, [account?.id ?? 0, ...sameDiscord.map((a) => a.id)])) return ERASURE_CONNECT_TEXT;
  if (account) {
    const bound = accountDiscordId(account);
    if (bound && bound !== discord) return AUTH_TEXT.discordMismatch;
    if (!bound && sameDiscord.some((a) => a.id !== account.id)) return AUTH_TEXT.discordTaken;
    return null;
  }
  if (sameDiscord.length > 1) return AUTH_TEXT.discordAmbiguous;
  const linked = sameDiscord[0];
  if (linked && linked.fivem_license !== null && linked.fivem_license !== license) return AUTH_TEXT.discordOtherLicense;
  return null;
}

async function check(src: string, deferrals: Deferrals): Promise<void> {
  try {
    if (!world.ready) return deferrals.done('Der Server startet gerade. Bitte versuche es gleich erneut.');
    if (!world.allowConnect) return deferrals.done('Der Server wird neugestartet!');
    deferrals.update('Überprüfe Account …');
    const ids = identifiersOf(src);
    const reason = await connectionVerdict(db(), ids);
    if (reason) return deferrals.done(reason);
    // OPS2 14.12.2026: Wartungsmodus – nur Teammitglieder (Recht betrieb.maintenanceJoin), Text mit Grund und Dauer
    const maintenance = await maintenanceConnectVerdict(db(), ids);
    if (maintenance) return deferrals.done(maintenance);
    deferrals.done();
  } catch (e) {
    log.error('Verbindungsprüfung fehlgeschlagen', e);
    deferrals.done('Verbindungsprüfung fehlgeschlagen. Bitte versuche es später erneut.');
  }
}
