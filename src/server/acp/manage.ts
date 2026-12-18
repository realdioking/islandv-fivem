import { CHARACTER_LICENSES, isLicenseKey, type LicenseKey } from '../../shared/licenses';
import { roundMoney } from '../../shared/math';
import { characters, type Character } from '../character/character';
import { db, type Row } from '../core/db';
import { logMoney } from '../core/gamelog';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import { defineRights, rightDef } from '../core/rights';
import { actorLabel, canActor, logActor, type AdminActor } from '../admin/actor';
import { canTarget, TARGET_DENIED } from '../admin/target';
import { listWarns, tbanAs, warnAs, WARN_RIGHTS } from '../admin/commands/warn';
import { FRACTION_ADMIN_RIGHTS, setFractionOf } from '../admin/commands/rights';
import { parkVehicle } from '../admin/commands/vehicles';
import { businessBankDebit, businessBankTransaction } from '../business/bank';
import { loadedCharacterById } from '../economy/bank-credit';
import { allFractions, fractionById, fractionTransaction } from '../fraction/core';
import { debitFractionMoneyIfCovered } from '../fraction/bank';
import { releaseServiceIdentity } from '../fraction/service-identity';
import { deleteVehicleRecords } from '../vehicles/delete-records';
import { vehicleById } from '../vehicles/vehicle';
import { cancelErasure, ERASURE_CONNECT_TEXT, erasureBlockers, exportAccountData, loadSubject, planErasure, PRIVACY_RIGHTS, requestErasure } from '../admin/privacy';

/**
 * ACPEDIT 18.12.2026 (Betreiber: „Im ACP soll man auch alles Mögliche an einem User ändern können sowie Business,
 * Fahrzeuge, Fraktionen und so weiter – anhand dessen, welches Recht der Admin unter /rechte eingestellt bekommen hat“).
 *
 * Jede Aktion hat ein eigenes Recht (Kategorie „Web-ACP Verwaltung“, unter /rechte änderbar). Wo es schon ein Recht für
 * denselben Eingriff gibt (Verwarnen, Zeitbann, Kick, Bann, Entbannen, /sf), gilt dieses – ingame und Web sind gleich.
 * Gegen gleich- oder höherrangige Teammitglieder gilt der Zielschutz wie ingame (canTarget).
 *
 * Online-Charaktere werden im Speicher geändert (das Speichern schreibt absolute Werte und würde eine reine DB-Änderung
 * überschreiben), Offline-Charaktere direkt in der DB. Jede Änderung steht im Admin-Log (vorher/nachher).
 */
const log = createLogger('acp:manage');

export const MANAGE_RIGHTS = defineRights('Web-ACP Verwaltung', {
  playerView: { key: 'acp.playerView', label: 'Web-ACP: Spieler suchen und ansehen', minRank: 3 },
  playerMoney: { key: 'acp.playerMoney', label: 'Web-ACP: Bargeld/Kontostand eines Charakters buchen', minRank: 8 },
  playerLevel: { key: 'acp.playerLevel', label: 'Web-ACP: Visum und Erfahrung setzen', minRank: 7 },
  playerLicenses: { key: 'acp.playerLicenses', label: 'Web-ACP: Lizenzen erteilen/entziehen', minRank: 6 },
  businessView: { key: 'acp.businessView', label: 'Web-ACP: Businesses ansehen', minRank: 4 },
  businessEdit: { key: 'acp.businessEdit', label: 'Web-ACP: Business umbenennen', minRank: 7 },
  businessMoney: { key: 'acp.businessMoney', label: 'Web-ACP: Business-Konto buchen', minRank: 8 },
  vehicleView: { key: 'acp.vehicleView', label: 'Web-ACP: Fahrzeuge suchen und ansehen', minRank: 3 },
  vehicleEdit: { key: 'acp.vehicleEdit', label: 'Web-ACP: Fahrzeug einparken / Besitzer übertragen', minRank: 6 },
  vehicleDelete: { key: 'acp.vehicleDelete', label: 'Web-ACP: Fahrzeug löschen (mit Inhalt)', minRank: 8 },
  fractionView: { key: 'acp.fractionView', label: 'Web-ACP: Fraktionen und Mitglieder ansehen', minRank: 4 },
  fractionMoney: { key: 'acp.fractionMoney', label: 'Web-ACP: Fraktionskasse buchen', minRank: 8 },
});
const M = MANAGE_RIGHTS;
const MOD = { kick: 'moderation.kick', ban: 'moderation.ban', unban: 'moderation.unban' } as const;

export type Res = { ok: true; text: string } | { ok: false; error: string };
const ok = (text: string): Res => ({ ok: true, text });
const fail = (error: string): Res => ({ ok: false, error });
const DENIED = fail('Dazu fehlt dir das Recht.');
const MAX_MONEY = 10_000_000;
const fmt = (n: number) => `${Math.round(n).toLocaleString('de-DE')} $`;
const num = (v: unknown) => Number(v) || 0;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const fullName = (r: { firstname?: unknown; lastname?: unknown }) => `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim();
const likeArg = (s: string) => `%${s.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
const intIn = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const reasonOf = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  return s.length >= 3 ? s : null;
};
const accountOnline = (accountId: number): Character | undefined => {
  for (const c of characters.values()) if (c.loaded && c.accountId === accountId) return c;
  return undefined;
};

/** Welche Verwaltungsbereiche/Aktionen darf der Akteur? (für die Oberfläche – geprüft wird je Aktion erneut) */
export function manageRights(a: AdminActor): Record<string, boolean> {
  const has = (k: string) => Boolean(rightDef(k)) && canActor(a, k);
  return {
    playerView: canActor(a, M.playerView),
    playerMoney: canActor(a, M.playerMoney),
    playerLevel: canActor(a, M.playerLevel),
    playerLicenses: canActor(a, M.playerLicenses),
    playerFraction: canActor(a, FRACTION_ADMIN_RIGHTS.setFraction),
    warn: canActor(a, WARN_RIGHTS.warn),
    tban: canActor(a, WARN_RIGHTS.tban),
    kick: has(MOD.kick),
    ban: has(MOD.ban),
    unban: has(MOD.unban),
    businessView: canActor(a, M.businessView),
    businessEdit: canActor(a, M.businessEdit),
    businessMoney: canActor(a, M.businessMoney),
    vehicleView: canActor(a, M.vehicleView),
    vehicleEdit: canActor(a, M.vehicleEdit),
    vehicleDelete: canActor(a, M.vehicleDelete),
    fractionView: canActor(a, M.fractionView),
    fractionMoney: canActor(a, M.fractionMoney),
    // PRIVACY 18.12.2026: Datenauskunft / Löschauftrag (DSGVO)
    privacyExport: canActor(a, PRIVACY_RIGHTS.export),
    privacyErase: canActor(a, PRIVACY_RIGHTS.erase),
  };
}

// =====================================================================================================================
// Spieler
// =====================================================================================================================

export async function searchPlayers(a: AdminActor, raw: unknown): Promise<Res | { ok: true; list: unknown[] }> {
  if (!canActor(a, M.playerView)) return DENIED;
  const q = typeof raw === 'string' ? raw.trim().slice(0, 48) : '';
  if (q.length < 2 && !/^\d+$/.test(q)) return fail('Mindestens 2 Zeichen eingeben.');
  const id = /^\d+$/.test(q) ? Number(q) : 0;
  const rows = await db().query(
    'SELECT a.`id`, a.`username`, a.`adminLevel`, a.`banned`, a.`timeban`, a.`warns`, ' +
      "GROUP_CONCAT(CONCAT(c.`firstname`, ' ', c.`lastname`) ORDER BY c.`id` SEPARATOR ', ') AS `chars` " +
      'FROM `account` a LEFT JOIN `characters` c ON c.`account_id` = a.`id` ' +
      "WHERE a.`id` = ? OR a.`username` LIKE ? OR CONCAT(c.`firstname`, ' ', c.`lastname`) LIKE ? " +
      'GROUP BY a.`id` ORDER BY a.`id` LIMIT 30',
    [id, likeArg(q), likeArg(q)],
  );
  return {
    ok: true,
    list: rows.map((r) => ({
      id: num(r.id),
      name: String(r.username ?? ''),
      adminLevel: num(r.adminLevel),
      banned: num(r.banned) === 1 || (r.timeban ? new Date(r.timeban as string).getTime() > Date.now() : false),
      warns: num(r.warns),
      characters: String(r.chars ?? ''),
      online: Boolean(accountOnline(num(r.id))),
    })),
  };
}

function licensesOf(src: Record<string, unknown>): Record<LicenseKey, boolean> {
  const out = {} as Record<LicenseKey, boolean>;
  for (const [k] of CHARACTER_LICENSES) out[k] = src[k] === true || Number(src[k]) === 1;
  return out;
}

export async function playerDetail(a: AdminActor, accountId: number): Promise<Res | ({ ok: true } & Record<string, unknown>)> {
  if (!canActor(a, M.playerView)) return DENIED;
  const [acc] = await db().query(
    'SELECT `id`, `username`, `adminLevel`, `banned`, `timeban`, `warns`, `regDate`, `discordID` FROM `account` WHERE `id` = ? LIMIT 1',
    [accountId],
  );
  if (!acc) return fail('Account nicht gefunden.');
  const lic = CHARACTER_LICENSES.map(([k]) => `c.\`${k}\``).join(', ');
  const rows = await db().query(
    `SELECT c.\`id\`, c.\`firstname\`, c.\`lastname\`, c.\`level\`, c.\`exp\`, c.\`moneyHand\`, c.\`moneyBank\`, c.\`fractionID\`, c.\`fracRank\`, c.\`jobID\`, c.\`businessID\`, b.\`name\` AS \`businessName\`, c.\`lastLogin\`, c.\`inPrison\`, ${lic} ` +
      'FROM `characters` c LEFT JOIN `business` b ON b.`id` = c.`businessID` WHERE c.`account_id` = ? ORDER BY c.`id`',
    [accountId],
  );
  const chars = rows.map((r) => {
    const live = loadedCharacterById(num(r.id));
    const src: Record<string, unknown> = live ? (live as unknown as Record<string, unknown>) : r;
    const fid = live ? live.fractionId : num(r.fractionID);
    return {
      id: num(r.id),
      name: fullName(r),
      online: Boolean(live),
      level: live ? live.level : num(r.level),
      exp: live ? live.exp : num(r.exp),
      cash: live ? live.moneyHand : num(r.moneyHand),
      bank: live ? live.moneyBank : num(r.moneyBank),
      fractionId: fid,
      fraction: fid ? (fractionById(fid)?.name ?? `#${fid}`) : null,
      fractionRank: live ? live.fracRank : num(r.fracRank),
      business: r.businessName ? String(r.businessName) : null,
      inPrison: num(r.inPrison) === 1,
      lastLogin: iso(r.lastLogin),
      licenses: licensesOf(src),
    };
  });
  const warns = await listWarns(accountId, 20);
  const timeban = acc.timeban && new Date(acc.timeban as string).getTime() > Date.now() ? iso(acc.timeban) : null;
  return {
    ok: true,
    account: {
      id: num(acc.id),
      name: String(acc.username ?? ''),
      adminLevel: num(acc.adminLevel),
      banned: num(acc.banned) === 1,
      timeban,
      warns: num(acc.warns),
      registered: iso(acc.regDate),
      discord: acc.discordID ? String(acc.discordID) : null,
      online: Boolean(accountOnline(accountId)),
    },
    characters: chars,
    warnList: warns,
    licenseNames: CHARACTER_LICENSES,
    fractions: [{ id: 0, name: 'Keine Fraktion' }, ...[...allFractions()].sort((x, y) => x.id - y.id).map((f) => ({ id: f.id, name: f.name }))],
  };
}

/** PRIVACY 18.12.2026: Datenauskunft (Art. 15/20 DSGVO) als JSON – jeder Abruf steht im Admin-Log */
export async function privacyExport(a: AdminActor, accountId: number): Promise<Res | { ok: true; data: unknown }> {
  if (!canActor(a, PRIVACY_RIGHTS.export)) return DENIED;
  const data = await exportAccountData(db(), accountId);
  if (!data) return fail('Account nicht gefunden.');
  const rows = Object.values(data.tabellen).reduce((s, t) => s + t.zeilen.length, 0);
  logActor(a, 'Datenschutz', `${actorLabel(a)} hat die Datenauskunft für ${data.account.name} (Acc ${accountId}) erstellt: ${Object.keys(data.tabellen).length} Tabellen, ${rows} Zeilen.`, true, { targetAccount: accountId });
  return { ok: true, data };
}

/** PRIVACY 18.12.2026: Vorschau eines Löschauftrags (was hängt daran, was blockiert, offener Auftrag) */
export async function privacyPlan(a: AdminActor, accountId: number): Promise<Res | ({ ok: true } & Record<string, unknown>)> {
  if (!canActor(a, PRIVACY_RIGHTS.erase)) return DENIED;
  const plan = await planErasure(db(), accountId);
  if (!plan) return fail('Account nicht gefunden.');
  return { ok: true, ...plan };
}

/** Charakter des Accounts laden (Zugehörigkeit prüfen) */
async function charRow(accountId: number, characterId: number): Promise<Row | null> {
  const [r] = await db().query('SELECT `id`, `account_id`, `firstname`, `lastname`, `level`, `exp`, `fractionID`, `fracRank` FROM `characters` WHERE `id` = ? AND `account_id` = ? LIMIT 1', [characterId, accountId]);
  return r ?? null;
}

type PlayerBody = Record<string, unknown>;

/** Alle Spieler-Aktionen: Zielschutz, Recht je Aktion, dann ausführen */
export async function playerAction(a: AdminActor, b: PlayerBody): Promise<Res> {
  // accountId im Body ist der angemeldete ACP-Account (setzt die Website) – das Ziel kommt als targetAccountId
  const accountId = intIn(b.targetAccountId, 1, 2_000_000_000);
  const action = typeof b.action === 'string' ? b.action : '';
  if (!accountId || !action) return fail('Ungültige Eingabe.');
  const [acc] = await db().query('SELECT `id`, `username` FROM `account` WHERE `id` = ? LIMIT 1', [accountId]);
  if (!acc) return fail('Account nicht gefunden.');
  const accName = String(acc.username ?? '');
  // Zielschutz wie ingame: nicht gegen gleich-/höherrangige Teammitglieder (Rang 8 darf alles)
  if (!(await canTarget(a, accountId))) return fail(TARGET_DENIED);
  const by = actorLabel(a);
  const online = accountOnline(accountId);
  const target = { accountId, displayName: online ? `${online.firstname} ${online.lastname}` : accName, online };

  switch (action) {
    // PRIVACY 18.12.2026: Löschauftrag (ausgeführt beim nächsten Serverstart, admin/privacy.ts)
    case 'erase': {
      if (!canActor(a, PRIVACY_RIGHTS.erase)) return DENIED;
      if (accountId === a.accountId) return fail('Den eigenen Account kannst du hier nicht löschen.');
      const reason = reasonOf(b.reason);
      if (!reason) return fail('Bitte einen Grund angeben, z. B. die Ticket-Nummer der Anfrage (mind. 3 Zeichen).');
      if (typeof b.confirmName !== 'string' || b.confirmName.trim() !== accName) return fail('Zur Bestätigung den Accountnamen genau eintippen.');
      const subject = await loadSubject(db(), accountId);
      if (!subject) return fail('Account nicht gefunden.');
      const blockers = await erasureBlockers(db(), subject);
      if (blockers.length) return fail(blockers.join(' '));
      if ((await requestErasure(db(), accountId, a.accountId, reason)) === 'exists') return fail('Für diesen Account gibt es schon einen offenen Löschauftrag.');
      logActor(a, 'Datenschutz', `${by} hat einen Löschauftrag für ${accName} (Acc ${accountId}) angelegt: ${reason}`, true, { targetAccount: accountId, after: 'Löschauftrag offen' });
      if (online) online.player.kick(ERASURE_CONNECT_TEXT);
      return ok(`Löschauftrag angelegt. ${accName} kann sich nicht mehr verbinden und wird beim nächsten Serverneustart gelöscht${subject.banned ? ' – der Account selbst bleibt wegen des Banns mit Kennungen und Verwarnungen bestehen' : ''}.`);
    }
    case 'eraseCancel': {
      if (!canActor(a, PRIVACY_RIGHTS.erase)) return DENIED;
      if (!(await cancelErasure(db(), accountId, a.accountId))) return fail('Es gibt keinen offenen Löschauftrag.');
      logActor(a, 'Datenschutz', `${by} hat den Löschauftrag für ${accName} (Acc ${accountId}) zurückgezogen.`, true, { targetAccount: accountId, after: 'Löschauftrag zurückgezogen' });
      return ok(`Löschauftrag für ${accName} zurückgezogen.`);
    }
    case 'warn': {
      if (!canActor(a, WARN_RIGHTS.warn)) return DENIED;
      const reason = reasonOf(b.reason);
      if (!reason) return fail('Bitte einen Grund angeben (mind. 3 Zeichen).');
      const r = await warnAs(a, target, reason);
      return r.ok ? ok(r.text) : fail(r.text);
    }
    case 'tban': {
      if (!canActor(a, WARN_RIGHTS.tban)) return DENIED;
      const hours = intIn(b.hours, 1, 8760);
      const reason = reasonOf(b.reason);
      if (!hours || !reason) return fail('Dauer (1–8760 Stunden) und Grund angeben.');
      const err = await tbanAs(a, target, hours, reason);
      return err ? fail(err) : ok(`${target.displayName} ist für ${hours} Stunden gesperrt.`);
    }
    case 'ban': {
      if (!canActor(a, MOD.ban)) return DENIED;
      const reason = reasonOf(b.reason);
      if (!reason) return fail('Bitte einen Grund angeben (mind. 3 Zeichen).');
      if (accountId === a.accountId) return fail('Du kannst dich nicht selbst bannen!');
      await db().execute('UPDATE `account` SET `banned` = 1 WHERE `id` = ?', [accountId]);
      logActor(a, 'Bann', `${by} hat ${target.displayName} (Acc ${accountId}) dauerhaft gebannt: ${reason}`, true, { targetAccount: accountId, after: 'gebannt' });
      if (online) {
        const pl = online.player;
        pl.dimension = 100;
        notify(pl, 'red', 'Bann', 'BANN');
        setTimeout(() => pl.kick('Du wurdest gebannt!'), 10_000);
      }
      announceAll('Administration', `Der Spieler ${target.displayName} wurde von ${by} vom Server Gebannt! Grund: ${reason}`, '773f3f', 20);
      return ok(`${target.displayName} ist dauerhaft gebannt.`);
    }
    case 'unban': {
      if (!canActor(a, MOD.unban)) return DENIED;
      await db().execute('UPDATE `account` SET `banned` = 0, `timeban` = NULL WHERE `id` = ?', [accountId]);
      logActor(a, 'Entbannt', `${by} hat ${accName} (Acc ${accountId}) entbannt.`, true, { targetAccount: accountId, after: 'entbannt' });
      return ok(`${accName} ist entbannt.`);
    }
    case 'kick': {
      if (!canActor(a, MOD.kick)) return DENIED;
      const reason = reasonOf(b.reason);
      if (!reason) return fail('Bitte einen Grund angeben (mind. 3 Zeichen).');
      if (!online) return fail('Der Spieler ist nicht online.');
      online.player.kick(`Du wurdest gekickt! Grund: ${reason}`);
      logActor(a, 'Kick', `${by} hat ${target.displayName} (Acc ${accountId}) gekickt: ${reason}`, true, { targetAccount: accountId });
      announceAll('Administration', `Der Spieler ${target.displayName} wurde von ${by} vom Server Gekickt! Grund: ${reason}`, '773f3f', 20);
      return ok(`${target.displayName} wurde gekickt.`);
    }
  }

  // Charakter-Aktionen
  const characterId = intIn(b.characterId, 1, 2_000_000_000);
  const row = characterId ? await charRow(accountId, characterId) : null;
  if (!characterId || !row) return fail('Charakter nicht gefunden.');
  const name = fullName(row);
  const live = loadedCharacterById(characterId);

  switch (action) {
    case 'money': {
      if (!canActor(a, M.playerMoney)) return DENIED;
      const kind = b.kind === 'bank' ? 'bank' : b.kind === 'hand' ? 'hand' : null;
      const amount = intIn(b.amount, -MAX_MONEY, MAX_MONEY);
      const reason = reasonOf(b.reason);
      if (!kind || !amount || !reason) return fail(`Art, Betrag (±1 bis ${fmt(MAX_MONEY)}, nicht 0) und Grund angeben.`);
      const label = kind === 'bank' ? 'Konto' : 'Bargeld';
      const text = `Administration: ${reason}`;
      let total: number;
      if (live) {
        const before = kind === 'bank' ? live.moneyBank : live.moneyHand;
        if (before + amount < 0) return fail(`${label} würde negativ (${fmt(before)} vorhanden).`);
        if (kind === 'bank') live.bankTransaction(text, amount);
        else live.handTransaction(text, amount);
        total = kind === 'bank' ? live.moneyBank : live.moneyHand;
        notify(live.player, amount > 0 ? 'green' : 'red', 'Administration', `${label}: ${amount > 0 ? '+' : ''}${fmt(amount)} (${reason})`, 15);
      } else {
        const col = kind === 'bank' ? 'moneyBank' : 'moneyHand';
        const res = await db().execute(`UPDATE \`characters\` SET \`${col}\` = ROUND(\`${col}\` + ?, 4) WHERE \`id\` = ? AND \`${col}\` + ? >= 0`, [amount, characterId, amount]);
        if (res.affectedRows !== 1) return fail(`${label} würde negativ.`);
        const [m] = await db().query(`SELECT \`${col}\` AS \`v\` FROM \`characters\` WHERE \`id\` = ?`, [characterId]);
        total = num(m?.v);
        logMoney(characterId, total, amount, `${name}(${accName})${text}`, kind === 'bank');
        if (loadedCharacterById(characterId)) log.warn(`Charakter #${characterId} hat sich während einer ACP-Buchung eingeloggt – bitte Kontostand prüfen`);
      }
      logActor(a, 'Geld', `${by} hat ${name} (Acc ${accountId}) ${label} ${amount > 0 ? '+' : ''}${fmt(amount)} gebucht: ${reason}`, true, { targetAccount: accountId, before: roundMoney(total - amount), after: roundMoney(total) });
      return ok(`${name}: ${label} jetzt ${fmt(total)}.`);
    }
    case 'level': {
      if (!canActor(a, M.playerLevel)) return DENIED;
      const level = intIn(b.level, 1, 500);
      const exp = intIn(b.exp ?? 0, 0, 100_000);
      if (level === null || exp === null) return fail('Visum 1–500 und Erfahrung ≥ 0 angeben.');
      const before = live ? `Visum ${live.level}, ${live.exp} EP` : `Visum ${num(row.level)}, ${num(row.exp)} EP`;
      const up = level > (live ? live.level : num(row.level));
      if (live) {
        live.level = level;
        live.exp = exp;
        notify(live.player, 'yellow', 'Administration', `Dein Visum wurde auf ${level} gesetzt.`, 15);
        if (up) void hooks.characterLevelUp.run(live.player);
      } else {
        await db().execute('UPDATE `characters` SET `level` = ?, `exp` = ? WHERE `id` = ?', [level, exp, characterId]);
      }
      logActor(a, 'Visum', `${by} hat bei ${name} (Acc ${accountId}) das Visum gesetzt: ${before} → Visum ${level}, ${exp} EP`, true, { targetAccount: accountId, before, after: `Visum ${level}, ${exp} EP` });
      return ok(`${name}: Visum ${level}, ${exp} Erfahrung.`);
    }
    case 'license': {
      if (!canActor(a, M.playerLicenses)) return DENIED;
      const key = b.license;
      if (!isLicenseKey(key)) return fail('Unbekannte Lizenz.');
      const value = b.value === true;
      const title = CHARACTER_LICENSES.find(([k]) => k === key)![1];
      if (live) (live as unknown as Record<LicenseKey, boolean>)[key] = value;
      await db().execute(`UPDATE \`characters\` SET \`${key}\` = ? WHERE \`id\` = ?`, [value ? 1 : 0, characterId]);
      if (live) notify(live.player, value ? 'green' : 'red', 'Administration', `${title}: ${value ? 'erteilt' : 'entzogen'}.`, 15);
      logActor(a, 'Lizenz', `${by} hat ${name} (Acc ${accountId}) „${title}“ ${value ? 'erteilt' : 'entzogen'}.`, true, { targetAccount: accountId, before: value ? 'nein' : 'ja', after: value ? 'ja' : 'nein' });
      return ok(`${name}: ${title} ${value ? 'erteilt' : 'entzogen'}.`);
    }
    case 'fraction': {
      if (!canActor(a, FRACTION_ADMIN_RIGHTS.setFraction)) return DENIED;
      const fid = intIn(b.fractionId, 0, 100_000);
      const rank = intIn(b.rank, 0, 20);
      if (fid === null || rank === null) return fail('Fraktion und Rang (0–20) angeben.');
      if (fid !== 0 && !fractionById(fid)) return fail(`Fraktion ${fid} gibt es nicht.`);
      if (live) {
        const r = await setFractionOf(a, live, fid, rank);
        return r.ok ? ok([r.text, ...r.hints].join(' ')) : fail(r.text);
      }
      // offline: wie /sf, aber direkt in der DB (Dienst aus; Dienstnummer/Codename bei Wechsel frei)
      const oldFid = num(row.fractionID);
      const before = `Fraktion ${oldFid}, Rang ${num(row.fracRank)}`;
      await db().transaction(async (tx) => {
        if (oldFid !== fid && oldFid !== 0) {
          await releaseServiceIdentity({ characterId, fractionId: oldFid, expectFraction: oldFid }, { characterId: 0, name: `${a.name} (ACP)` }, 'sf', tx);
        }
        await tx.execute('UPDATE `characters` SET `fractionID` = ?, `fracRank` = ?, `duty` = 0 WHERE `id` = ?', [fid === 0 ? null : fid, rank, characterId]);
      });
      logActor(a, 'SetFraction', `${by} hat ${name} (offline) auf Fraktion ${fid}, Rang ${rank} gesetzt.`, true, { targetAccount: accountId, before, after: `Fraktion ${fid}, Rang ${rank}` });
      return ok(`${name}: Fraktion ${fid}, Rang ${rank} gesetzt.`);
    }
  }
  return fail('Unbekannte Aktion.');
}

// =====================================================================================================================
// Businesses
// =====================================================================================================================

export async function businessList(a: AdminActor, raw: unknown): Promise<Res | { ok: true; list: unknown[] }> {
  if (!canActor(a, M.businessView)) return DENIED;
  const q = typeof raw === 'string' ? raw.trim().slice(0, 48) : '';
  const id = /^\d+$/.test(q) ? Number(q) : 0;
  const rows = await db().query(
    'SELECT b.`id`, b.`name`, b.`money`, ' +
      '(SELECT COUNT(*) FROM `business_member` m WHERE m.`businessID` = b.`id`) AS `members`, ' +
      "(SELECT CONCAT(c.`firstname`, ' ', c.`lastname`) FROM `business_member` m JOIN `characters` c ON c.`id` = m.`memberCharacterID` WHERE m.`businessID` = b.`id` AND m.`owner` = 1 LIMIT 1) AS `owner` " +
      'FROM `business` b ' +
      (q ? 'WHERE b.`id` = ? OR b.`name` LIKE ? ' : '') +
      'ORDER BY b.`id` LIMIT 100',
    q ? [id, likeArg(q)] : [],
  );
  return { ok: true, list: rows.map((r) => ({ id: num(r.id), name: String(r.name ?? ''), money: num(r.money), members: num(r.members), owner: r.owner ? String(r.owner) : null })) };
}

export async function businessDetail(a: AdminActor, businessId: number): Promise<Res | ({ ok: true } & Record<string, unknown>)> {
  if (!canActor(a, M.businessView)) return DENIED;
  const [b] = await db().query('SELECT `id`, `name`, `money` FROM `business` WHERE `id` = ? LIMIT 1', [businessId]);
  if (!b) return fail('Business nicht gefunden.');
  const members = await db().query(
    'SELECT c.`id`, c.`account_id`, c.`firstname`, c.`lastname`, m.`owner`, m.`coOwner`, m.`bankPermission` FROM `business_member` m JOIN `characters` c ON c.`id` = m.`memberCharacterID` WHERE m.`businessID` = ? ORDER BY m.`owner` DESC, m.`coOwner` DESC, c.`lastname`',
    [businessId],
  );
  const money = await db().query('SELECT `amount`, `total`, `text`, `dateTime` FROM `log_business_money` WHERE `businessID` = ? ORDER BY `id` DESC LIMIT 15', [businessId]).catch((e: unknown) => {
    log.error(`Business ${businessId}: Buchungen nicht lesbar`, e);
    return [] as Row[];
  });
  return {
    ok: true,
    business: { id: num(b.id), name: String(b.name ?? ''), money: num(b.money) },
    members: members.map((m) => ({
      characterId: num(m.id),
      accountId: num(m.account_id),
      name: fullName(m),
      role: num(m.owner) === 1 ? 'Besitzer' : num(m.coOwner) === 1 ? 'Manager' : num(m.bankPermission) === 1 ? 'Finanzmanager' : 'Mitarbeiter',
      online: Boolean(loadedCharacterById(num(m.id))),
    })),
    moneyLog: money.map((r) => ({ amount: num(r.amount), total: num(r.total), text: String(r.text ?? ''), time: iso(r.dateTime) })),
  };
}

export async function businessAction(a: AdminActor, b: Record<string, unknown>): Promise<Res> {
  const id = intIn(b.businessId, 1, 2_000_000_000);
  if (!id) return fail('Ungültiges Business.');
  const [biz] = await db().query('SELECT `id`, `name`, `money` FROM `business` WHERE `id` = ? LIMIT 1', [id]);
  if (!biz) return fail('Business nicht gefunden.');
  const by = actorLabel(a);
  const old = String(biz.name ?? '');
  if (b.action === 'rename') {
    if (!canActor(a, M.businessEdit)) return DENIED;
    const name = typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim() : '';
    // gleiche Regel wie bei der Gründung (business/index.ts createCompany): 3–32 Zeichen, eindeutig
    if (name.length < 3 || name.length > 32) return fail('Der Name muss 3 bis 32 Zeichen haben.');
    if (!/^[\p{L}\p{N} .&'\-]+$/u.test(name)) return fail('Bitte nur Buchstaben, Ziffern, Leerzeichen und . & \' -');
    const dup = await db().query('SELECT `id` FROM `business` WHERE LOWER(`name`) = LOWER(?) AND `id` <> ? LIMIT 1', [name, id]);
    if (dup.length) return fail('Diesen Namen gibt es schon.');
    await db().execute('UPDATE `business` SET `name` = ? WHERE `id` = ?', [name, id]);
    logActor(a, 'Business', `${by} hat Business ${id} umbenannt: „${old}“ → „${name}“`, true, { before: old, after: name });
    return ok(`Business ${id} heißt jetzt „${name}“.`);
  }
  if (b.action === 'money') {
    if (!canActor(a, M.businessMoney)) return DENIED;
    const amount = intIn(b.amount, -MAX_MONEY, MAX_MONEY);
    const reason = reasonOf(b.reason);
    if (!amount || !reason) return fail(`Betrag (±1 bis ${fmt(MAX_MONEY)}, nicht 0) und Grund angeben.`);
    const title = `Administration: ${reason}`;
    const done = amount > 0 ? await businessBankTransaction(id, title, amount) : await businessBankDebit(id, title, -amount);
    if (!done) return fail(amount > 0 ? 'Business nicht gefunden.' : 'Nicht genug Geld auf dem Business-Konto.');
    const [now] = await db().query('SELECT `money` FROM `business` WHERE `id` = ?', [id]);
    logActor(a, 'Business', `${by} hat Business ${id} („${old}“) ${amount > 0 ? '+' : ''}${fmt(amount)} gebucht: ${reason}`, true, { before: num(biz.money), after: num(now?.money) });
    return ok(`Business-Konto jetzt ${fmt(num(now?.money))}.`);
  }
  return fail('Unbekannte Aktion.');
}

// =====================================================================================================================
// Fahrzeuge
// =====================================================================================================================

const VEH_SELECT =
  'SELECT cv.`id`, cv.`numberPlate`, cv.`inGarage`, cv.`km`, cv.`fractionID`, cv.`businessID`, cv.`ownerCharacterID`, COALESCE(v.`displayName`, v.`vehicleName`) AS `model`, ' +
  'c.`firstname`, c.`lastname`, c.`account_id` FROM `character_vehicles` cv LEFT JOIN `vehicles` v ON v.`id` = cv.`vehicleID` LEFT JOIN `characters` c ON c.`id` = cv.`ownerCharacterID` ';

const vehView = (r: Row) => ({
  id: num(r.id),
  plate: String(r.numberPlate ?? ''),
  model: String(r.model ?? 'Fahrzeug'),
  owner: r.firstname ? fullName(r) : null,
  ownerAccountId: r.account_id ? num(r.account_id) : null,
  fractionId: num(r.fractionID),
  businessId: num(r.businessID),
  inGarage: num(r.inGarage) === 1,
  spawned: Boolean(vehicleById(num(r.id))),
  km: Math.round(num(r.km)),
});

export async function vehicleSearch(a: AdminActor, raw: unknown): Promise<Res | { ok: true; list: unknown[] }> {
  if (!canActor(a, M.vehicleView)) return DENIED;
  const q = typeof raw === 'string' ? raw.trim().slice(0, 48) : '';
  if (!q) return fail('Kennzeichen, Fahrzeug-ID oder Besitzer eingeben.');
  const id = /^\d+$/.test(q) ? Number(q) : 0;
  const rows = await db().query(
    VEH_SELECT + "WHERE cv.`id` = ? OR cv.`numberPlate` LIKE ? OR CONCAT(c.`firstname`, ' ', c.`lastname`) LIKE ? ORDER BY cv.`id` LIMIT 60",
    [id, likeArg(q), likeArg(q)],
  );
  return { ok: true, list: rows.map(vehView) };
}

export async function vehicleAction(a: AdminActor, b: Record<string, unknown>): Promise<Res> {
  const id = intIn(b.vehicleId, 1, 2_000_000_000);
  if (!id) return fail('Ungültiges Fahrzeug.');
  const [row] = await db().query(VEH_SELECT + 'WHERE cv.`id` = ? LIMIT 1', [id]);
  if (!row) return fail('Fahrzeug nicht gefunden.');
  const v = vehView(row);
  const by = actorLabel(a);
  const label = `${v.model} (${v.plate || `#${id}`})`;
  const spawned = vehicleById(id);
  if (b.action === 'park') {
    if (!canActor(a, M.vehicleEdit)) return DENIED;
    if (spawned) await parkVehicle(spawned);
    else await db().execute('UPDATE `character_vehicles` SET `inGarage` = 1 WHERE `id` = ?', [id]);
    logActor(a, 'Fahrzeug', `${by} hat ${label} eingeparkt.`, true, { targetAccount: v.ownerAccountId ?? undefined });
    return ok(`${label} ist eingeparkt.`);
  }
  if (b.action === 'owner') {
    if (!canActor(a, M.vehicleEdit)) return DENIED;
    if (v.fractionId || v.businessId) return fail('Fraktions- und Firmenfahrzeuge können nicht übertragen werden.');
    if (spawned) return fail('Das Fahrzeug ist ausgeparkt – erst einparken.');
    const to = intIn(b.characterId, 1, 2_000_000_000);
    const [c] = to ? await db().query('SELECT `id`, `account_id`, `firstname`, `lastname` FROM `characters` WHERE `id` = ? LIMIT 1', [to]) : [];
    if (!to || !c) return fail('Neuer Besitzer (Charakter-ID) nicht gefunden.');
    if (num(c.id) === num(row.ownerCharacterID)) return fail('Das ist bereits der Besitzer.');
    await db().transaction(async (tx) => {
      await tx.execute('UPDATE `character_vehicles` SET `ownerCharacterID` = ? WHERE `id` = ?', [to, id]);
      // weitergegebene Schlüssel gehören zum alten Besitzer – entziehen
      await tx.execute('DELETE FROM `vehicle_key` WHERE `vehicleID` = ?', [id]);
    });
    logActor(a, 'Fahrzeug', `${by} hat ${label} von ${v.owner ?? '–'} an ${fullName(c)} übertragen (Schlüssel entzogen).`, true, { targetAccount: num(c.account_id), before: v.owner ?? '–', after: fullName(c) });
    return ok(`${label} gehört jetzt ${fullName(c)}.`);
  }
  if (b.action === 'delete') {
    if (!canActor(a, M.vehicleDelete)) return DENIED;
    const reason = reasonOf(b.reason);
    if (!reason) return fail('Bitte einen Grund angeben (mind. 3 Zeichen).');
    if (b.confirm !== true) return fail('Bitte das Löschen bestätigen.');
    if (spawned) return fail('Das Fahrzeug ist ausgeparkt – erst einparken.');
    const done = await db().transaction((tx) => deleteVehicleRecords(tx, id));
    if (!done) return fail('Fahrzeug nicht gefunden.');
    logActor(a, 'Fahrzeug', `${by} hat ${label} von ${v.owner ?? 'Fraktion/Firma'} gelöscht (mit Kofferraum/Schlüsseln): ${reason}`, true, { targetAccount: v.ownerAccountId ?? undefined, before: label, after: 'gelöscht' });
    return ok(`${label} wurde gelöscht.`);
  }
  return fail('Unbekannte Aktion.');
}

// =====================================================================================================================
// Fraktionen
// =====================================================================================================================

export async function fractionList(a: AdminActor): Promise<Res | { ok: true; list: unknown[] }> {
  if (!canActor(a, M.fractionView)) return DENIED;
  const counts = new Map((await db().query('SELECT `fractionID` AS `f`, COUNT(*) AS `n` FROM `characters` WHERE `fractionID` IS NOT NULL AND `fractionID` <> 0 GROUP BY `fractionID`')).map((r) => [num(r.f), num(r.n)]));
  const online = new Map<number, number>();
  for (const c of characters.values()) if (c.loaded && c.fractionId) online.set(c.fractionId, (online.get(c.fractionId) ?? 0) + 1);
  const list = [...allFractions()]
    .sort((x, y) => x.id - y.id)
    .map((f) => ({ id: f.id, name: f.name, money: f.money, members: counts.get(f.id) ?? 0, online: online.get(f.id) ?? 0 }));
  return { ok: true, list };
}

export async function fractionDetail(a: AdminActor, fractionId: number): Promise<Res | ({ ok: true } & Record<string, unknown>)> {
  if (!canActor(a, M.fractionView)) return DENIED;
  const f = fractionById(fractionId);
  if (!f) return fail('Fraktion nicht gefunden.');
  const rows = await db().query('SELECT `id`, `account_id`, `firstname`, `lastname`, `fracRank`, `lastLogin` FROM `characters` WHERE `fractionID` = ? ORDER BY `fracRank` DESC, `lastname` LIMIT 300', [fractionId]);
  const members = rows.map((r) => {
    const live = loadedCharacterById(num(r.id));
    return { characterId: num(r.id), accountId: num(r.account_id), name: fullName(r), rank: live ? live.fracRank : num(r.fracRank), online: Boolean(live), duty: live?.duty ?? false, lastLogin: iso(r.lastLogin) };
  });
  // Online-Mitglieder, die in der DB noch nicht in der Fraktion stehen (z. B. /sf vor dem Speichern) – ergänzen
  for (const c of characters.values()) {
    if (c.loaded && c.fractionId === fractionId && !members.some((m) => m.characterId === c.characterId)) {
      members.push({ characterId: c.characterId, accountId: c.accountId, name: `${c.firstname} ${c.lastname}`, rank: c.fracRank, online: true, duty: c.duty, lastLogin: null });
    }
  }
  return { ok: true, fraction: { id: f.id, name: f.name, money: f.money }, members };
}

export async function fractionAction(a: AdminActor, b: Record<string, unknown>): Promise<Res> {
  const id = intIn(b.fractionId, 1, 100_000);
  const f = id ? fractionById(id) : undefined;
  if (!f) return fail('Fraktion nicht gefunden.');
  if (b.action === 'money') {
    if (!canActor(a, M.fractionMoney)) return DENIED;
    const amount = intIn(b.amount, -MAX_MONEY, MAX_MONEY);
    const reason = reasonOf(b.reason);
    if (!amount || !reason) return fail(`Betrag (±1 bis ${fmt(MAX_MONEY)}, nicht 0) und Grund angeben.`);
    const before = f.money;
    const title = `Administration: ${reason}`;
    if (amount > 0) await fractionTransaction(f, title, amount);
    else {
      // Abbuchung nur bei Deckung, atomar (fraction/bank.ts); Protokoll wie fractionTransaction
      if (!(await debitFractionMoneyIfCovered(f.id, -amount))) return fail(`Nicht genug Geld in der Fraktionskasse (${fmt(f.money)}).`);
      await db().execute('INSERT INTO `log_fraction_money` (`characterID`, `total`, `amount`, `text`, `fractionID`) VALUES (?, ?, ?, ?, ?)', [-99, f.money, amount, title, f.id]);
    }
    logActor(a, 'Fraktion', `${actorLabel(a)} hat der Fraktionskasse ${f.name} ${amount > 0 ? '+' : ''}${fmt(amount)} gebucht: ${reason}`, true, { before, after: f.money });
    return ok(`Fraktionskasse ${f.name}: ${fmt(f.money)}.`);
  }
  return fail('Unbekannte Aktion.');
}

