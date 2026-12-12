import { characterOf } from '../../character/character';
import { orderRecreate, restoreAppearanceBackup } from '../../character/creator';
import { command } from '../../chat/registry';
import { db } from '../../core/db';
import { notify } from '../../core/notify';
import { fullName, resolveJailTarget, type JailTarget } from '../jail';
import type { IvPlayer } from '../../core/player';
import { logAdmin } from '../log';
import { can, defineRights } from '../../core/rights';

export const APPEARANCE_RIGHTS = defineRights('Charakter', {
  recreatechar: { label: '/recreatechar – Spieler zur Neuerstellung des Aussehens schicken', minRank: 4 },
  restorechar: { label: '/restorechar – gesichertes Aussehen wiederherstellen', minRank: 6 },
});

/**
 * Betreiberwunsch 12.12.2026 – Spieler zurück in den Charakter-Creator schicken. Übergangsweise als Chat-Befehl;
 * das Spielerfenster im Support-Laptop (ROADMAP Phase 3) ruft dieselben Funktionen auf.
 * - /recreatechar (Level 4+): Neuerstellung anordnen (nur online; Aussehen wird vorher gesichert)
 * - /restorechar (Level 6+): Aussehen aus der Sicherung vor der letzten Neuerstellung zurückholen
 */
const R = APPEARANCE_RIGHTS;
const NO_RIGHTS = 'Du hast keine Berechtigung für diesen Befehl!';

/** Neuerstellung anordnen (Rechte prüft der Aufrufer) – /recreatechar und Support-Laptop */
export async function recreateAction(p: IvPlayer, target: JailTarget): Promise<void> {
  if (!target.online) return notify(p, 'red', 'Fehler', 'Der Spieler muss online sein!');
  const error = await orderRecreate(target.online);
  if (error) return notify(p, 'red', 'Fehler', error);
  notify(p, 'green', 'Charakter', `${target.displayName} erstellt jetzt das Aussehen neu. Das alte Aussehen ist gesichert (/restorechar).`);
  const admin = characterOf(p);
  logAdmin(p, 'Charakter neu erstellen', `${admin ? fullName(admin) : p.accountName ?? ''} hat bei ${target.displayName} (Acc ${target.accountId}) die Neuerstellung des Aussehens angeordnet.`, true, { targetAccount: target.accountId });
}

export function registerAppearanceCommands(): void {
  command('/recreatechar', async ({ p, words, check }) => {
    if (!can(p, R.recreatechar)) return notify(p, 'red', 'Fehler', NO_RIGHTS);
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /recreatechar [Vorname] [Nachname] ODER /recreatechar [Accountname]');
    const target = await resolveJailTarget(check.length === 2, words[1]!, words[2] ?? '');
    if (!target?.online) return notify(p, 'red', 'Fehler', 'Der Spieler muss online sein!');
    await recreateAction(p, target);
  });

  command('/restorechar', async ({ p, words, check }) => {
    if (!can(p, R.restorechar)) return notify(p, 'red', 'Fehler', NO_RIGHTS);
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /restorechar [Vorname] [Nachname] ODER /restorechar [Accountname]');
    const target = await resolveJailTarget(check.length === 2, words[1]!, words[2] ?? '');
    if (!target || target.accountId <= 0) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden!');
    if (target.online?.player.data.has('appearanceEdit')) return notify(p, 'red', 'Fehler', 'Der Spieler bearbeitet gerade sein Aussehen!');
    let characterId = target.online?.characterId;
    if (characterId === undefined) {
      const [row] = await db().query<{ id: number }>('SELECT `id` FROM `characters` WHERE `account_id` = ? LIMIT 1', [target.accountId]);
      characterId = row ? Number(row.id) : undefined;
    }
    if (characterId === undefined || !(await restoreAppearanceBackup(characterId, target.online))) return notify(p, 'red', 'Fehler', 'Für diesen Charakter gibt es keine Sicherung des Aussehens!');
    notify(p, 'green', 'Charakter', `Das Aussehen von ${target.displayName} wurde wiederhergestellt.`);
    const admin = characterOf(p);
    logAdmin(p, 'Aussehen wiederhergestellt', `${admin ? fullName(admin) : p.accountName ?? ''} hat das Aussehen von ${target.displayName} (Acc ${target.accountId}) aus der Sicherung wiederhergestellt.`, true);
  });
}
