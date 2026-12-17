import { type Character } from '../../character/character';
import { hooks } from '../../core/hooks';
import { adminRankName, resolveStageArg } from '../ranks';
import { ladderName, OWNER_ID, rankIdFor, stageOf } from '../../core/admin-ladder';
import { asActor, canActor, logActor, type AdminActor } from '../actor';
import { findPlayer, resolveTargetArgs, selfTarget, takeOnlinePlayer, type TargetRef } from '../../character/lookup';
import { db } from '../../core/db';
import { notify } from '../../core/notify';
import { adminRankId, setAdminLevel, setFrakVer, setTeamVer } from '../../core/permissions';
import { players, type IvPlayer } from '../../core/player';
import { characterOf } from '../../character/character';
import { parseDbDate, toDbDateTime } from '../../../shared/datetime';
import { isSuspended, suspensionPhrase } from '../../../shared/suspension';
import { liftSuspension, loadSuspensionTarget } from '../../fraction/suspension';
import { toggleAduty } from '../aduty';
import { logAdmin } from '../log';
import { command, tryInt } from '../../chat/registry';
import { can, defineRights } from '../../core/rights';
import { applyDutyStatus, fractionById, releaseFractionRoles } from '../../fraction/core';
import { rankLevelError } from '../../fraction/recruit';
import { announceRankChange } from '../../fraction/rank-names';
import { memberCap, memberCapState, memberCapText } from '../../fraction/member-cap';
import { actorOf, releaseServiceIdentity } from '../../fraction/service-identity';

/** Manager (Grundrang-ID 7): ab hier vergibt nur die Projektleitung */
const MANAGER_ID = 7;

const R = defineRights('Team', {
  setRank: { label: '/sa – Adminrang setzen (Rang 7+ vergibt nur die Projektleitung)', minRank: 7, roles: ['teamver'] },
  setTeamVer: { label: '/settv – Teamverwaltung vergeben/entziehen', minRank: 7 },
  setFrakVer: { label: '/setfv – Fraktionsverwaltung vergeben/entziehen', minRank: 7, roles: ['teamver'] },
});
export const FRACTION_ADMIN_RIGHTS = defineRights('Fraktionen', {
  setfs: { label: '/setfs – Fraktionssperre setzen', minRank: 7, roles: ['frakver'] },
  remfs: { label: '/remfs und Admin-Panel – Fraktionssperre aufheben', minRank: 7, roles: ['frakver'] },
  duty: { label: '/dienst, /specialdienst – (Spezial-)Dienst für sich oder andere setzen', minRank: 6 },
  setFraction: { label: '/sf – Fraktion und Rang eines Spielers vorübergehend setzen', minRank: 7 },
  unsuspend: { label: '/unsuspend – Suspendierung aufheben', minRank: 6 },
});

/** PLAYERARG 16.12.2026: Online-Spieler eines Ziels (auch ohne geladenen Charakter, z. B. in der Charakterauswahl) */
function playerOfRef(ref: TargetRef): IvPlayer | undefined {
  return ref.online?.player ?? (ref.accountName ? findPlayer(true, ref.accountName, '', '') : undefined);
}

export interface TeamResult {
  ok: boolean;
  text: string;
}
export const TEAM_RIGHTS = R;

/**
 * /sa für Spieler und Web-ACP (ACP 18.12.2026): Zahl = Stufe in der Rangleiter (ADMINLEITER). Wer nicht Projektleiter
 * ist, vergibt nur unter dem eigenen Rang und nie Manager oder höher; Admins mit gleichem oder höherem Rang bleiben.
 */
export async function setAdminStage(who: IvPlayer | AdminActor, ref: TargetRef, stageArg: number): Promise<TeamResult> {
  const a = asActor(who);
  const fail = (text: string): TeamResult => ({ ok: false, text });
  if (!canActor(a, R.setRank)) return fail('Deine Rechte reichen hierfür nicht aus.');
  // ADMINLEITER 17.12.2026: geprüft wird über die Stufe, gespeichert Vergleichs-Level (adminLevel) + Rang-ID
  // (adminRankId, NULL bei Grundrängen)
  const resolved = resolveStageArg(stageArg);
  if ('error' in resolved) return fail(resolved.error);
  const { level: newLevel, rankId: newRankId, stage: newStage } = resolved;
  const myStage = stageOf(a.subject.rankId);
  const owner = a.subject.rankId === OWNER_ID;
  if (!owner && newStage >= stageOf(MANAGER_ID)) return fail(`Nur die Projektleitung kann ${ladderName(MANAGER_ID) ?? 'Manager'} und höher vergeben.`);
  // Audit 12.12.2026: (außer Projektleitung) nur unter den eigenen Rang
  if (!owner && newStage >= myStage) return fail('Du kannst nur Ränge unter deinem eigenen vergeben.');
  if (!owner && ref.accountId === a.accountId) return fail('Den eigenen Rang kann nur die Projektleitung ändern.');

  const isInTeam = newLevel >= 1 ? 1 : 0;
  const rankName = newStage === 0 ? 'Spieler' : adminRankName(newLevel, newRankId);
  let foundOnline = false;
  const target = playerOfRef(ref);
  if (target) {
    if (!owner && stageOf(adminRankId(target)) >= myStage && adminRankId(target) !== 0) return fail('Du kannst den Rang dieses Admins nicht ändern.');
    setAdminLevel(target, newLevel);
    target.data.set('adminRankId', newRankId);
    notify(target, 'blue', 'Team', `Dein Rang wurde von ${a.name} auf ${rankName} gesetzt.`);
    foundOnline = true;
  }
  // Gesamtprüfung 13.12.2026: DB-Bedingung wie die Online-Prüfung (Projektleitung darf jeden Rang ändern) – sonst
  // änderte /sa bei einem Rang-8-Ziel nur den Speicher und meldete Erfolg; ohne Treffer wird das gemeldet
  // offline: Vergleich über das Vergleichs-Level (bei eigenen Rängen auf gleicher Vergleichsstufe eher zu streng)
  const affected = (
    await db().execute('UPDATE `account` SET `adminLevel` = ?, `isInTeam` = ?, `adminRankId` = ? WHERE `id` = ?' + (owner ? '' : ' AND `adminLevel` < ?'), owner ? [newLevel, isInTeam, newRankId, ref.accountId] : [newLevel, isInTeam, newRankId, ref.accountId, a.adminLevel])
  ).affectedRows;
  const label = ref.displayName;
  if (!foundOnline && affected === 0) return fail(`${label}: nicht geändert (nicht gefunden, Rang bereits gesetzt oder zu hoher Rang).`);
  logActor(a, 'SetAdmin', `${a.name}${a.player ? '' : ' (ACP)'} hat ${label} auf ${rankName} (Stufe ${newStage}${newRankId ? `, Rang-ID ${newRankId}` : ''}) gesetzt.`, true, { targetAccount: ref.accountId, after: newStage });
  return { ok: true, text: `${label} auf ${rankName} gesetzt (${foundOnline ? 'Online' : 'Offline'}).` };
}

/** /settv und /setfv für Spieler und Web-ACP */
export async function setVerwaltung(who: IvPlayer | AdminActor, ref: TargetRef, kind: 'teamver' | 'frakver', grant: boolean): Promise<TeamResult> {
  const a = asActor(who);
  if (!canActor(a, kind === 'teamver' ? R.setTeamVer : R.setFrakVer)) return { ok: false, text: 'Deine Rechte reichen hierfür nicht aus.' };
  const state = grant ? 1 : 0;
  const target = playerOfRef(ref);
  if (target) {
    if (kind === 'teamver') {
      setTeamVer(target, state);
      notify(target, state === 1 ? 'green' : 'red', 'Berechtigung', state === 1 ? 'Du bist nun Team-Verwaltung.' : 'Team-Verwaltung entzogen.');
    } else {
      setFrakVer(target, state);
      notify(target, state === 1 ? 'green' : 'red', 'Berechtigung', state === 1 ? 'Du bist nun Teil der Fraktions-Verwaltung.' : 'Du wurdest aus der Fraktions-Verwaltung entfernt.');
    }
  }
  await db().execute(kind === 'teamver' ? 'UPDATE `account` SET `teamVer` = ? WHERE `id` = ?' : 'UPDATE `account` SET `frakVer` = ? WHERE `id` = ?', [state, ref.accountId]);
  const label = ref.displayName;
  const by = `${a.name}${a.player ? '' : ' (ACP)'}`;
  // Gesamtprüfung 13.12.2026 (SEC-19): Rechtevergabe protokollieren
  if (kind === 'teamver') {
    logActor(a, 'SetTeamVer', `${by} hat Team-Verwaltung für ${label} auf ${state} gesetzt.`, true, { targetAccount: ref.accountId, after: state });
    return { ok: true, text: `TV für ${label} auf ${state} gesetzt.` };
  }
  logActor(a, 'SetFrakVer', `${by} hat Frak-Verwaltung für ${label} auf ${state} gesetzt.`, true, { targetAccount: ref.accountId, after: state });
  return { ok: true, text: `FrakVer für ${label} auf ${state} gesetzt (${target ? 'Online' : 'Offline'}).` };
}

export interface TeamMember {
  accountId: number;
  name: string;
  stage: number;
  rank: string;
  teamver: boolean;
  frakver: boolean;
}

/** ACP: Team-Übersicht (alle mit Adminrang oder Verwaltung), höchste Stufe zuerst */
export async function teamList(): Promise<TeamMember[]> {
  const rows = await db().query<{ id: number; username: string; adminLevel: number | null; adminRankId: number | null; teamver: number | null; frakver: number | null }>(
    'SELECT `id`, `username`, `adminLevel`, `adminRankId`, `teamver`, `frakver` FROM `account` WHERE `adminLevel` > 0 OR `teamver` = 1 OR `frakver` = 1 ORDER BY `adminLevel` DESC, `username` LIMIT 500',
  );
  return rows
    .map((r) => {
      const level = Number(r.adminLevel) || 0;
      const id = rankIdFor(level, r.adminRankId);
      const stage = level > 0 ? stageOf(id) : 0;
      return { accountId: Number(r.id), name: String(r.username), stage, rank: level > 0 ? adminRankName(level, r.adminRankId) : 'Spieler', teamver: Number(r.teamver) === 1, frakver: Number(r.frakver) === 1 };
    })
    .sort((x, y) => y.stage - x.stage || x.name.localeCompare(y.name, 'de'));
}

/** ADM-01 / PLY-07 – Rechte, Verwaltung und Dienst (/sa, /settv, /setfv, /setfs, /remfs, /aduty, /dienst, /specialdienst, /unsuspend). Quelle: ChatEvent.chat_send (Abschnitt "TEAM COMMANDS"). */
/**
 * /sf-Kern (SetFraction.cs), ACPEDIT 18.12.2026 auch fürs Web-ACP: Fraktion und Rang eines geladenen Charakters setzen.
 * Rechte prüft der Aufrufer. Mindest-Visum und Mitglieder-Cap darf die Administration übersteuern (nur Hinweis).
 * Fraktionswechsel gibt Leitstellen-Rollen, Dienstnummer und Codenamen frei; Fraktion/Rang sofort in der DB; Dienst an
 * (nur im Speicher wie im Bestand), außer suspendiert.
 */
export async function setFractionOf(
  who: IvPlayer | AdminActor,
  t: Character,
  fid: number,
  rank: number,
): Promise<{ ok: boolean; text: string; hints: string[]; rankChange: { oldRank: number; newRank: number } | null }> {
  const a = asActor(who);
  const hints: string[] = [];
  const name = `${t.firstname} ${t.lastname}`;
  // DISCORDSYNC 17.12.2026: nur bestehende Fraktionen (0 = keine Fraktion) – der Discord-Abgleich liest die Datenbank
  if (fid !== 0 && !fractionById(fid)) return { ok: false, text: `Fraktion ${fid} gibt es nicht.`, hints, rankChange: null };
  // 13.12.2026: Admins dürfen das Mindest-Visum (Rekrut 3, Staat ab Rang 1: 4, Bad ab Rang 1: 5) übersteuern – nur Hinweis
  const levelHint = rankLevelError(fid, rank, t.level, name);
  if (levelHint) hints.push(`${levelHint} Rang wird trotzdem gesetzt (Admin-Übersteuerung).`);
  // 13.12.2026: Mitglieder-Cap (fraction/member-cap.ts) – Admins dürfen es überschreiten, nur Hinweis
  if (t.fractionId !== fid && memberCap(fid) > 0) {
    const capState = await memberCapState(fid);
    if (capState.full) hints.push(`Die Fraktion hat ihre Mitgliederobergrenze bereits erreicht (${memberCapText(capState)}). Wird trotzdem gesetzt (Admin-Übersteuerung).`);
  }
  const adminChar = a.player ? characterOf(a.player) : undefined;
  if (t.fractionId !== fid) {
    releaseFractionRoles(t); // 12.12.2026: Leitstelle/Streifen der alten Fraktion freigeben
    // 13.12.2026 (Betreiber): Fraktionswechsel gibt Dienstnummer und Codenamen frei – sofort in DB und Speicher,
    // mit Protokoll (Bestand SetFraction leerte sie ebenfalls)
    await releaseServiceIdentity({ characterId: t.characterId, fractionId: t.fractionId }, adminChar ? actorOf(adminChar) : { characterId: 0, name: `${a.name} (ACP)` }, 'sf');
  }
  const before = `Fraktion ${t.fractionId}, Rang ${t.fracRank}`;
  // SFRANK 16.12.2026 (Betreiber): reine Rangänderung in derselben Fraktion wie Befördern/Degradieren im Laptop melden
  const rankChange = t.fractionId === fid && t.fracRank !== rank ? { oldRank: t.fracRank, newRank: rank } : null;
  t.fracRank = rank;
  t.fractionId = fid;
  // DISCORDSYNC 17.12.2026: Fraktion und Rang sofort speichern – der Discord-Bot gleicht aus der DB ab
  await db().execute('UPDATE `characters` SET `fractionID` = ?, `fracRank` = ? WHERE `id` = ?', [fid, rank, t.characterId]);
  if (t.online) void hooks.fractionChanged.run(t.player); // ADMINTAG2
  // 13.12.2026: Suspendierte bleiben außer Dienst (Dienstsperre gilt auch für /sf)
  const onDuty = !isSuspended(t);
  if (isSuspended(t)) hints.push(`${name} ist suspendiert und wird nicht in den Dienst gesetzt.`);
  // Gesamtprüfung 13.12.2026: Dienst über den gemeinsamen Ablauf (Waffensätze), weiterhin nur im Speicher wie im Bestand
  await applyDutyStatus(t, { duty: onDuty, specialduty: false }, { persist: false });
  t.player.triggerEvent('player_setFraction', fid, rank);
  if (!a.player && t.online) notify(t.player, 'yellow', 'Fraktion', fid === 0 ? 'Die Administration hat dich aus deiner Fraktion genommen.' : `Die Administration hat dich auf Fraktion ${fractionById(fid)?.name ?? fid}, Rang ${rank} gesetzt.`);
  const by = a.player ? (a.player.accountName ?? '') : `${a.name} (ACP)`;
  logActor(a, 'SetFraction', `${by} hat ${name} auf Fraktion ${fid}, Rang ${rank} gesetzt.`, true, { targetAccount: t.accountId, before, after: `Fraktion ${fid}, Rang ${rank}` });
  return { ok: true, text: `${name}: Fraktion ${fid}, Rang ${rank} gesetzt.`, hints, rankChange };
}

export function registerRightsCommands(): void {
  // /sa – SetAdmin via RP-Name ODER Username
  command('/sa', async ({ p, check }) => {
    if (!can(p, R.setRank)) return notify(p, 'red', 'Fehler', 'Deine Rechte reichen hierfür nicht aus.');
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /sa [Vorname Nachname|Accountname] [Level]');
    // PLAYERARG 16.12.2026: gemeinsame Zielsuche (Name oder Accountname, online oder DB) statt Wortzahl
    const found = await resolveTargetArgs(check);
    if (!found.ok) return notify(p, 'red', 'Fehler', found.error);
    const stageArg = tryInt(check[1 + found.target.used]);
    if (stageArg === null) return notify(p, 'red', 'Syntax', 'Benutzung: /sa [Vorname Nachname|Accountname] [Stufe] (0 = kein Rang, Stufen: /adminrang liste)');
    const r = await setAdminStage(p, found.target, stageArg);
    notify(p, r.ok ? 'green' : 'red', 'Team', r.text);
  });

  // /settv – Team-Verwaltung
  command('/settv', async ({ p, check }) => {
    if (!can(p, R.setTeamVer)) return;
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /settv [Vorname Nachname|Accountname] [0/1]');
    const found = await resolveTargetArgs(check); // PLAYERARG 16.12.2026
    if (!found.ok) return notify(p, 'red', 'Fehler', found.error);
    const raw = tryInt(check[1 + found.target.used]);
    if (raw === null) return; // Bestand: Convert.ToInt32 wirft → Abbruch
    const r = await setVerwaltung(p, found.target, 'teamver', raw === 1);
    notify(p, r.ok ? 'green' : 'red', r.ok ? 'Erfolg' : 'Fehler', r.text);
  });

  // /setfv – Fraktions-Verwaltung
  command('/setfv', async ({ p, check }) => {
    if (!can(p, R.setFrakVer)) return notify(p, 'red', 'Fehler', 'Deine Rechte reichen hierfür nicht aus.');
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /setfv [Vorname Nachname|Accountname] [0/1]');
    const found = await resolveTargetArgs(check); // PLAYERARG 16.12.2026
    if (!found.ok) return notify(p, 'red', 'Fehler', found.error);
    const raw = tryInt(check[1 + found.target.used]);
    if (raw === null) return;
    const r = await setVerwaltung(p, found.target, 'frakver', raw === 1);
    notify(p, r.ok ? 'green' : 'red', r.ok ? 'Erfolg' : 'Fehler', r.text);
  });

  command('/setfs', async ({ p, c, check }) => {
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /setfs [Vorname Nachname|Accountname] [Tage]');
    if (!can(p, FRACTION_ADMIN_RIGHTS.setfs)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    // PLAYERARG 16.12.2026: Name oder Accountname (Account mit mehreren Charakteren → Name verlangt); SELFTARGET: nur Tage = man selbst
    const found = check.length === 2 ? ({ ok: true, target: selfTarget(c) } as const) : await resolveTargetArgs(check, 1, { requireCharacter: true });
    if (!found.ok) return notify(p, 'red', 'Fehler', found.error);
    const ref = found.target;
    if (ref.characterId === null) return notify(p, 'red', 'Fehler', 'Dieser Account hat keinen Charakter.');
    const { firstname, lastname } = ref;
    const days = tryInt(check[1 + ref.used]);
    if (days === null || days <= 0) return notify(p, 'red', 'Fehler', 'Die Tage müssen eine positive Zahl sein!');
    const sperre = new Date(Date.now() + days * 86_400_000);
    const t = ref.online;
    const before = t?.frakSperre ? toDbDateTime(t.frakSperre) : null;
    if (t) {
      t.frakSperre = sperre;
      notify(t.player, 'red', 'FrakSperre', `Deine Fraktions-Sperre wurde für ${days} Tage gesetzt!`);
    }
    await db().execute('UPDATE `characters` SET `frakSperre` = ? WHERE `id` = ?', [toDbDateTime(sperre), ref.characterId]);
    notify(p, 'green', 'FrakSperre', `FrakSperre von ${firstname} ${lastname} für ${days} Tage gesetzt (${t ? 'Online' : 'Offline'}).`);
    // Gesamtprüfung 13.12.2026 (SEC-19): Admin-Log
    logAdmin(p, 'FrakSperre', `${p.accountName ?? ''} hat die Fraktionssperre von ${firstname} ${lastname} für ${days} Tage gesetzt.`, false, { targetAccount: t?.accountId ?? null, before, after: toDbDateTime(sperre) });
  });

  // /remfs – FrakSperre entfernen
  command('/remfs', async ({ p, c, check }) => {
    if (!can(p, FRACTION_ADMIN_RIGHTS.remfs)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    // PLAYERARG 16.12.2026; SELFTARGET: ohne Ziel = man selbst
    const found = check.length === 1 ? ({ ok: true, target: selfTarget(c) } as const) : await resolveTargetArgs(check, 1, { requireCharacter: true });
    if (!found.ok) return notify(p, 'red', 'Fehler', found.error);
    const ref = found.target;
    if (ref.characterId === null) return notify(p, 'red', 'Fehler', 'Dieser Account hat keinen Charakter.');
    const { firstname, lastname } = ref;
    const t = ref.online;
    const before = t?.frakSperre ? toDbDateTime(t.frakSperre) : null;
    if (t) {
      t.frakSperre = null;
      notify(t.player, 'green', 'FrakSperre', 'Deine Fraktions-Sperre wurde aufgehoben!');
    }
    await db().execute('UPDATE `characters` SET `frakSperre` = NULL WHERE `id` = ?', [ref.characterId]);
    notify(p, 'green', 'FrakSperre', `FrakSperre von ${firstname} ${lastname} aufgehoben (${t ? 'Online' : 'Offline'}).`);
    // Gesamtprüfung 13.12.2026 (SEC-19): Admin-Log
    logAdmin(p, 'FrakSperre', `${p.accountName ?? ''} hat die Fraktionssperre von ${firstname} ${lastname} aufgehoben.`, false, { targetAccount: t?.accountId ?? null, before, after: null });
  });

  // /aduty – wie F12
  command('/aduty', ({ p }) => toggleAduty(p));

  // /dienst und /specialdienst (AdminLevel 6+)
  const setDuty = async (p: IvPlayer, c: Character, check: string[], special: boolean): Promise<void> => {
    if (!can(p, FRACTION_ADMIN_RIGHTS.duty)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    const title = special ? 'Spezialdienst' : 'Dienst';
    let target: Character | undefined = c;
    // PLAYERARG 16.12.2026: Ziel als Vor- und Nachname oder Accountname (vorher nur Name, ab drei Wörtern)
    if (check.length >= 2) {
      const found = await resolveTargetArgs(check, 1, { requireCharacter: true });
      if (!found.ok) return notify(p, 'red', 'Fehler', found.error);
      const { firstname, lastname } = found.target;
      target = found.target.online;
      if (!target) {
        if (found.target.characterId === null) return notify(p, 'red', 'Fehler', 'Charakter nicht gefunden.');
        const rows = await db().query<{ id: number; suspend: unknown }>('SELECT `id`, `suspend` FROM `characters` WHERE `id` = ? LIMIT 1', [found.target.characterId]);
        if (rows.length === 0) return notify(p, 'red', 'Fehler', 'Charakter nicht gefunden.');
        // 13.12.2026: Dienstsperre bei Suspendierung gilt auch hier – erst /unsuspend
        const suspend = parseDbDate(rows[0]!.suspend);
        if (suspend && isSuspended({ suspend })) return notify(p, 'red', title, `${firstname} ${lastname} ist ${suspensionPhrase(suspend)} suspendiert – erst /unsuspend.`);
        await db().execute('UPDATE `characters` SET `duty` = 1, `specialduty` = ? WHERE `id` = ?', [special ? 1 : 0, rows[0]!.id]);
        // Gesamtprüfung 13.12.2026 (SEC-19): Admin-Log
        logAdmin(p, title, `${p.accountName ?? ''} hat ${title} für ${firstname} ${lastname} gesetzt (Offline).`, false, { after: special ? 'specialduty' : 'duty' });
        return notify(p, 'green', title, `${special ? 'Spezialdienst' : 'Duty'} für ${firstname} ${lastname} gesetzt (Offline).`);
      }
    }
    if (isSuspended(target)) {
      const who = target === c ? 'Du bist' : `${target.firstname} ${target.lastname} ist`;
      return notify(p, 'red', title, `${who} ${suspensionPhrase(target.suspend!)} suspendiert – erst /unsuspend.`);
    }
    // Gesamtprüfung 13.12.2026: über den gemeinsamen Ablauf (Waffensatz sichern/wechseln, Leitstelle, Client-Events) –
    // nur Flags setzen verdoppelte beim Speichern die Waffensätze
    const dutyBefore = target.specialduty ? 'specialduty' : target.duty ? 'duty' : 'aus';
    await applyDutyStatus(target, { duty: true, specialduty: special });
    const self = target === c;
    logAdmin(p, title, `${p.accountName ?? ''} hat ${title} für ${target.firstname} ${target.lastname} gesetzt.`, false, {
      targetAccount: target.accountId,
      before: dutyBefore,
      after: special ? 'specialduty' : 'duty',
    });
    if (special) notify(p, 'green', title, self ? 'Du bist jetzt im Spezialdienst.' : `Spezialdienst für ${target.firstname} ${target.lastname} gesetzt.`);
    else notify(p, 'green', title, self ? 'Du bist jetzt im Dienst.' : `Duty für ${target.firstname} ${target.lastname} gesetzt.`);
  };
  command('/dienst', ({ p, c, check }) => setDuty(p, c, check, false));
  command('/specialdienst', ({ p, c, check }) => setDuty(p, c, check, true));

  // /sf [Spieler] [Fraktion] [Rang] (SetFraction.cs, AdminLevel 7+): nur im Speicher und Dienst an, wie im Bestand
  command('/sf', async ({ p, c, check }) => {
    if (!can(p, FRACTION_ADMIN_RIGHTS.setFraction)) return;
    const sfUsage = 'Benutzung: /sf [Vorname Nachname|Accountname|Spieler-ID] [Fraktion] [Rang]';
    if (check.length < 3) return notify(p, 'red', 'Syntax', sfUsage);
    // PLAYERARG 16.12.2026 (Betreiber: „/sf mit Vor- und Nachnamen funktioniert nicht“): Vor- und Nachname, Accountname
    // oder Spieler-ID. Die ID gilt nur, wenn danach genau Fraktion und Rang folgen (sonst Name/Account).
    // Audit 12.12.2026: find statt get – get legte für jede Zahl einen Phantom-Spieler im Register an
    const id = check.length === 4 ? tryInt(check[1]) : null;
    const byId = id !== null ? players.find(id) : undefined;
    // SELFTARGET 16.12.2026 (Betreiber): /sf <Fraktion> <Rang> setzt einen selbst
    const sel = check.length === 3 ? { player: p, used: 0 as const } : byId ? { player: byId, used: 1 as const } : takeOnlinePlayer(check);
    const t = sel.player && characterOf(sel.player);
    if (!t) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden (Vor- und Nachname, Accountname oder Spieler-ID).');
    const fid = tryInt(check[1 + sel.used]);
    const rank = tryInt(check[2 + sel.used]);
    if (fid === null || rank === null) return notify(p, 'red', 'Syntax', sfUsage);
    const r = await setFractionOf(p, t, fid, rank);
    for (const h of r.hints) notify(p, 'yellow', 'Hinweis', h);
    if (!r.ok) return notify(p, 'red', 'Fehler', r.text);
    if (r.rankChange) announceRankChange({ fractionId: fid, characterId: t.characterId, name: `${t.firstname} ${t.lastname}`, ...r.rankChange, by: c });
  });

  // /unsuspend (AdminLevel 6+)
  // 13.12.2026: über den gemeinsamen Kern (fraction/suspension.ts) – leert auch Grund/Aussteller, Protokoll
  // log_suspension, Hinweis an die Leitung der Fraktion, Admin-Log
  command('/unsuspend', async ({ p, c, check }) => {
    if (!can(p, FRACTION_ADMIN_RIGHTS.unsuspend)) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    // PLAYERARG 16.12.2026: Name oder Accountname, online oder DB; SELFTARGET: ohne Ziel = man selbst
    const found = check.length === 1 ? ({ ok: true, target: selfTarget(c) } as const) : await resolveTargetArgs(check, 1, { requireCharacter: true });
    if (!found.ok) return notify(p, 'red', 'Fehler', found.error);
    const { firstname, lastname, characterId } = found.target;
    if (characterId === null) return notify(p, 'red', 'Fehler', 'Charakter nicht gefunden.');
    const t = await loadSuspensionTarget(characterId);
    if (!t) return notify(p, 'red', 'Fehler', 'Charakter nicht gefunden.');
    // Gesamtprüfung 13.12.2026: ohne aktive Suspendierung nichts protokollieren/mailen (wie liftOfficer)
    if (!isSuspended({ suspend: t.suspend })) return notify(p, 'red', 'Suspendierung', `${firstname} ${lastname} ist nicht suspendiert.`);
    const admin = { characterId: c.characterId, accountId: p.accountId ?? -1, name: p.accountName ?? `${c.firstname} ${c.lastname}` };
    await liftSuspension(t, '', admin, 'admin');
    logAdmin(p, 'Suspendierung', `${admin.name} hat die Suspendierung von ${t.name} aufgehoben.`, false, { before: t.suspend ? toDbDateTime(t.suspend) : null, after: null });
    notify(p, 'green', 'Suspendierung', `Suspendierung für ${firstname} ${lastname} aufgehoben${t.online ? '' : ' (Offline)'}.`);
  });
}
