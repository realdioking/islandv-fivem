import { parseIdentifiers, primaryLicense } from '../../shared/identity';
import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { world } from '../core/world';
import { evaluateBan, findAccountByLicense } from './accounts';

/**
 * AUTH-01 – Port von ServerEvent/PlayerConnected.cs (Verbindungsprüfungen).
 *
 * RAGE kannte den Accountnamen schon beim Verbinden (player.Name). Unter FiveM ist der Anzeigename frei wählbar,
 * deshalb läuft die Prüfung hier über die Rockstar-Lizenz:
 *   - allowConnect=false            → "Der Server wird neugestartet!"   (unverändert)
 *   - keine Rockstar-Lizenz          → Abweisung (ersetzt "Spieler nicht gefunden!")
 *   - an Lizenz gebundener Account gebannt / zeitgebannt → Meldungen unverändert
 * Accounts, die noch nicht an eine Lizenz gebunden sind, werden beim Login erneut geprüft (login.ts).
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
  on('playerConnecting', (_name: string, _setKickReason: (reason: string) => void, deferrals: Deferrals) => {
    const src = String(source);
    deferrals.defer();
    // Laut FiveM-Doku muss nach defer() mindestens ein Tick vergehen, bevor update()/done() aufgerufen wird.
    setTimeout(() => {
      void check(src, deferrals);
    }, 0);
  });
}

async function check(src: string, deferrals: Deferrals): Promise<void> {
  try {
    if (!world.ready) return deferrals.done('Der Server startet gerade. Bitte versuche es gleich erneut.');
    if (!world.allowConnect) return deferrals.done('Der Server wird neugestartet!');
    deferrals.update('Überprüfe Account …');
    const license = primaryLicense(parseIdentifiers(identifiersOf(src)));
    if (!license) return deferrals.done('Keine Rockstar-Lizenz gefunden. Bitte starte FiveM neu und melde dich bei Rockstar an.');
    const account = await findAccountByLicense(db(), license);
    if (account) {
      const verdict = evaluateBan(account);
      if (verdict.banned) return deferrals.done(verdict.reason);
    }
    deferrals.done();
  } catch (e) {
    log.error('Verbindungsprüfung fehlgeschlagen', e);
    deferrals.done('Verbindungsprüfung fehlgeschlagen. Bitte versuche es später erneut.');
  }
}
