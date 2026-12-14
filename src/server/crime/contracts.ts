import { trackAchievementById } from '../character/achievements';
import { characterOf, characters, type Character } from '../character/character';
import { command, joinFrom, tryInt } from '../chat/registry';
import { logAdmin } from '../admin/log';
import { db, type Queryable, type Row } from '../core/db';
import { dbNum as n } from '../core/db-values';
import { onClient } from '../core/events';
import { applyBankCredits, creditBankInTx, type BankCredit } from '../economy/bank-credit';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { scaledSetting, SECONDS_MS } from '../core/tuning';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';
import { isBadFraction } from '../../shared/fractions';
import { arg, cleanText } from '../../shared/validation';
import { LAPTOP_ITEM } from '../laptop/core';
import {
  CONTRACT_STATUS_LABEL,
  CONTRACT_TEXT,
  contractFee,
  isContractStatus,
  netPerTaker,
  randomAlias,
  splitPayout,
  validateContract,
  type ContractInput,
  type ContractStatus,
} from './contracts-core';

/**
 * CRIME1 Auftragsbrett (Betreiberwunsch 13.12.2026, docs/specs/CRIME1-auftraege-einbruch.md) – eigene Laptop-App
 * „Auftragsbrett“ (CONTRACTS.vue). Die vorhandene Darknet-App ist reine Gang-Mitgliederverwaltung und bleibt unverändert.
 *
 * - Wer darf: Charaktere mit Tablet in einer Bad-Fraktion (Gang/Mafia, Fraktion ≥ 11); Zivilisten (ohne Fraktion) nur,
 *   wenn die Einstellung „contracts.civilians“ an ist. Staats-/Dienstfraktionen nie.
 * - Anonym: Angezeigt wird nur ein stabiles Pseudonym je Charakter (darknet_aliases, zufällig erzeugt). Der echte Name
 *   verlässt den Server nicht; nur das Team sieht ihn über /auftrag <ID>.
 * - Treuhand: Die Belohnung wird beim Einstellen sofort vom Konto bzw. bar eingezogen (synchron vor dem ersten await
 *   nach allen Prüfungen, Speichern fehlgeschlagen → sofortige Erstattung) und in `escrow` gehalten. Jede Abrechnung
 *   läuft in einer DB-Transaktion mit Zeilensperre und setzt `escrow` bedingt auf 0 – genau einmal, auch bei
 *   Doppelklick/zwei Teamlern gleichzeitig. Gutschriften gehen immer aufs Bankkonto (auch offline).
 * - Ablauf: Auftraggeber bestätigt → Auszahlung an die aktiven Auftragnehmer abzüglich Gebühr (Prozent beim Einstellen
 *   festgehalten). Zurückziehen nur ohne Auftragnehmer → volle Erstattung. Ablauf ohne Auftragnehmer → Erstattung;
 *   Ablauf mit Auftragnehmer → Streitfall (sonst könnte der Auftraggeber die Bestätigung einfach aussitzen).
 *   Streitfall melden können Auftraggeber und Auftragnehmer; das Team entscheidet per /auftrag.
 * - Melden-Knopf: Meldung an das Team (Recht auftragsbrett.manage, online sofort benachrichtigt).
 */
const log = createLogger('crime-contracts');
const HEADER = 'Auftragsbrett';
const CATEGORY = 'Auftragsbrett';

export const CONTRACT_RIGHTS = defineRights('Auftragsbrett', {
  manage: { label: 'Auftragsbrett: Streitfälle entscheiden, Aufträge entfernen, Meldungen sehen (/auftrag, /auftragsmeldungen)', minRank: 3 },
});

/* ---------- Einstellungen (/settings, Kategorie „Auftragsbrett“) ---------- */
const int = (key: string, label: string, def: number, min: number, max: number, hint?: string) =>
  defineSetting({ key: `contracts.${key}`, label, category: CATEGORY, type: 'int', default: def, min, max, ...(hint ? { hint } : {}) });
export const CS = {
  civilians: defineSetting({ key: 'contracts.civilians', label: 'Auftragsbrett auch für Zivilisten (ohne Fraktion)', category: CATEGORY, type: 'bool', default: true, hint: 'Gangs/Mafia (Fraktion ≥ 11) haben immer Zugriff' }),
  maxOpen: int('maxOpen', 'Offene Aufträge je Charakter (max.)', 3, 1, 50),
  maxAccepted: int('maxAccepted', 'Angenommene laufende Aufträge je Charakter (max.)', 3, 1, 50),
  minReward: int('minReward', 'Belohnung mindestens ($)', 500, 1, 100_000_000),
  maxReward: int('maxReward', 'Belohnung höchstens ($)', 1_000_000, 1, 100_000_000),
  feePercent: int('feePercent', 'Gebühr bei Auszahlung (% der Belohnung)', 5, 0, 50, 'Wird bei Auszahlung einbehalten (Geld verlässt das Spiel); Erstattungen sind gebührenfrei'),
  maxTakers: int('maxTakers', 'Auftragnehmer je Auftrag (max., wählbar 1 bis Wert)', 3, 1, 10),
  minHours: int('minHours', 'Laufzeit mindestens (Stunden)', 1, 1, 720),
  maxHours: int('maxHours', 'Laufzeit höchstens (Stunden)', 72, 1, 720),
};
const postCooldownMs = scaledSetting('contracts.postCooldownSeconds', 'Auftragsbrett: Abstand zwischen zwei neuen Aufträgen je Charakter', CATEGORY, SECONDS_MS, 60_000, { min: 0, max: 86_400 }, '0 = ohne Abstand');
const limits = () => ({ minReward: CS.minReward.get(), maxReward: CS.maxReward.get(), minHours: CS.minHours.get(), maxHours: CS.maxHours.get(), maxTakers: CS.maxTakers.get() });
const MAX_MESSAGES = 200;
const LIST_LIMIT = 100;
const EXPIRY_TICK_MS = 60_000;

/* ---------- Zugriff ---------- */
export const hasTablet = (c: Character) => c.inv.getItemAmount(LAPTOP_ITEM) > 0;
/** Darf das Auftragsbrett nutzen (ohne Tablet-Prüfung – die App-Liste prüft das Tablet selbst) */
export const contractAccess = (c: Pick<Character, 'fractionId'>) => isBadFraction(c.fractionId) || (c.fractionId <= 0 && CS.civilians.get());
/** Laptop-App „Auftragsbrett“ anzeigen (laptop/core.ts laptopApps, nur mit Tablet) */
export const contractsAppVisible = (c: Character) => contractAccess(c);

const DENIED = 'Das Auftragsbrett ist für dich nicht zugänglich.';
const money = (v: number) => `${v.toLocaleString('de-DE')} $`;
const when = (v: unknown) => {
  const d = parseDbDate(v);
  return d ? formatGermanDateTime(d) : '';
};
const onlineById = (characterId: number): Character | undefined => {
  for (const c of characters.values()) if (c.loaded && c.characterId === characterId) return c;
  return undefined;
};

/* ---------- Pseudonyme ---------- */
const aliasCache = new Map<number, string>();
/** Stabiles Pseudonym des Charakters (angelegt beim ersten Bedarf, danach unverändert) */
export async function ensureAlias(characterId: number, random: () => number = Math.random): Promise<string> {
  const cached = aliasCache.get(characterId);
  if (cached) return cached;
  const read = async () => {
    const [r] = await db().query('SELECT `alias` FROM `darknet_aliases` WHERE `character_id` = ? LIMIT 1', [characterId]);
    return r ? String(r.alias ?? '') : '';
  };
  let alias = await read();
  for (let i = 0; !alias && i < 8; i++) {
    // INSERT IGNORE: ein schon vergebenes Pseudonym (UNIQUE) oder ein paralleles Anlegen ergibt 0 Zeilen → erneut lesen/würfeln
    await db().execute('INSERT IGNORE INTO `darknet_aliases` (`character_id`, `alias`) VALUES (?, ?)', [characterId, randomAlias(random)]);
    alias = await read();
  }
  if (!alias) throw new Error(`Kein freies Pseudonym für Charakter ${characterId}`);
  aliasCache.set(characterId, alias);
  return alias;
}
async function aliasesOf(ids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const missing = [...new Set(ids)].filter((id) => {
    const a = aliasCache.get(id);
    if (a) out.set(id, a);
    return !a;
  });
  if (missing.length) {
    const rows = await db().query(`SELECT \`character_id\`, \`alias\` FROM \`darknet_aliases\` WHERE \`character_id\` IN (${missing.map(() => '?').join(', ')})`, missing);
    for (const r of rows) {
      out.set(n(r.character_id), String(r.alias ?? ''));
      aliasCache.set(n(r.character_id), String(r.alias ?? ''));
    }
  }
  return out;
}

/* ---------- Gutschrift (Bankkonto, online oder offline) ---------- */
// Gesamtprüfung 13.12.2026: Gutschrift in der DB innerhalb der Transaktion, danach geladene Konten nachziehen – nach
// economy/bank-credit.ts verschoben (gemeinsam mit dem Mechaniker-Anteil der Fahrzeugwartung), Verhalten unverändert.

/* ---------- Daten für die App ---------- */
export interface BoardEntry {
  id: number;
  title: string;
  description: string;
  reward: number;
  /** netto je Auftragnehmer bei voller Besetzung */
  netEach: number;
  maxTakers: number;
  takers: number;
  poster: string;
  createdAt: string;
  expiresAt: string;
}
const CONTRACT_COLUMNS = '`id`, `poster_character_id`, `title`, `description`, `reward`, `escrow`, `fee_percent`, `max_takers`, `paid_from`, `status`, `created_at`, `expires_at`, `closed_at`, `close_reason`';
const ACTIVE_TAKERS = "(SELECT COUNT(*) FROM `darknet_contract_takers` t WHERE t.`contract_id` = c.`id` AND t.`status` = 'active')";

export async function boardList(c: Character): Promise<BoardEntry[]> {
  const rows = await db().query(
    `SELECT ${CONTRACT_COLUMNS.replaceAll('`id`', 'c.`id`')}, ${ACTIVE_TAKERS} AS \`takers\` FROM \`darknet_contracts\` c WHERE c.\`status\` = 'open' AND c.\`expires_at\` > NOW() AND c.\`poster_character_id\` <> ? ORDER BY c.\`created_at\` DESC, c.\`id\` DESC LIMIT ?`,
    [c.characterId, LIST_LIMIT],
  );
  const aliases = await aliasesOf(rows.map((r) => n(r.poster_character_id)));
  return rows.map((r) => ({
    id: n(r.id),
    title: String(r.title ?? ''),
    description: String(r.description ?? ''),
    reward: n(r.reward),
    netEach: netPerTaker(n(r.reward), n(r.fee_percent), n(r.max_takers)),
    maxTakers: n(r.max_takers),
    takers: n(r.takers),
    poster: aliases.get(n(r.poster_character_id)) ?? 'Unbekannt',
    createdAt: when(r.created_at),
    expiresAt: when(r.expires_at),
  }));
}

export interface OwnEntry {
  id: number;
  title: string;
  reward: number;
  status: ContractStatus;
  statusLabel: string;
  takers: number;
  maxTakers: number;
  expiresAt: string;
  role: 'poster' | 'taker';
  /** nur Auftragnehmer: eigener Status active/withdrawn/paid, ausgezahlter Betrag */
  myStatus?: string;
  payout?: number;
}
const statusOf = (v: unknown): ContractStatus => {
  const s = String(v ?? 'open');
  return isContractStatus(s) ? s : 'open';
};

/** Eigene (eingestellte) und angenommene Aufträge der letzten 14 Tage bzw. alle noch laufenden */
export async function ownLists(c: Character): Promise<{ posted: OwnEntry[]; taken: OwnEntry[] }> {
  const recent = "(c.`status` IN ('open','disputed') OR c.`created_at` > DATE_SUB(NOW(), INTERVAL 14 DAY))";
  const [posted, taken] = await Promise.all([
    db().query(
      `SELECT c.\`id\`, c.\`title\`, c.\`reward\`, c.\`status\`, c.\`max_takers\`, c.\`expires_at\`, ${ACTIVE_TAKERS} AS \`takers\` FROM \`darknet_contracts\` c WHERE c.\`poster_character_id\` = ? AND ${recent} ORDER BY c.\`id\` DESC LIMIT 50`,
      [c.characterId],
    ),
    db().query(
      `SELECT c.\`id\`, c.\`title\`, c.\`reward\`, c.\`status\`, c.\`max_takers\`, c.\`expires_at\`, ${ACTIVE_TAKERS} AS \`takers\`, k.\`status\` AS \`my_status\`, k.\`payout\` FROM \`darknet_contract_takers\` k JOIN \`darknet_contracts\` c ON c.\`id\` = k.\`contract_id\` WHERE k.\`character_id\` = ? AND ${recent} ORDER BY c.\`id\` DESC LIMIT 50`,
      [c.characterId],
    ),
  ]);
  const entry = (r: Row, role: 'poster' | 'taker'): OwnEntry => {
    const status = statusOf(r.status);
    const e: OwnEntry = { id: n(r.id), title: String(r.title ?? ''), reward: n(r.reward), status, statusLabel: CONTRACT_STATUS_LABEL[status], takers: n(r.takers), maxTakers: n(r.max_takers), expiresAt: when(r.expires_at), role };
    if (role === 'taker') {
      e.myStatus = String(r.my_status ?? '');
      e.payout = n(r.payout);
    }
    return e;
  };
  return { posted: posted.map((r) => entry(r, 'poster')), taken: taken.map((r) => entry(r, 'taker')) };
}

export function contractInfo(c: Character) {
  return {
    alias: aliasCache.get(c.characterId) ?? '',
    feePercent: CS.feePercent.get(),
    ...limits(),
    maxOpen: CS.maxOpen.get(),
    maxAccepted: CS.maxAccepted.get(),
    text: CONTRACT_TEXT,
    bank: c.moneyBank,
    cash: c.moneyHand,
  };
}

export async function sendBoard(p: IvPlayer, c: Character): Promise<void> {
  await ensureAlias(c.characterId);
  const [board, own] = await Promise.all([boardList(c), ownLists(c)]);
  p.triggerEvent('laptop_contracts_setData', 'data', JSON.stringify({ info: contractInfo(c), board, posted: own.posted, taken: own.taken }));
}

interface ContractRow {
  id: number;
  posterCharacterId: number;
  posterAccountId: number;
  title: string;
  description: string;
  reward: number;
  escrow: number;
  feePercent: number;
  maxTakers: number;
  status: ContractStatus;
  createdAt: unknown;
  expiresAt: unknown;
  closeReason: string;
}
const toContract = (r: Row): ContractRow => ({
  id: n(r.id),
  posterCharacterId: n(r.poster_character_id),
  posterAccountId: n(r.poster_account_id),
  title: String(r.title ?? ''),
  description: String(r.description ?? ''),
  reward: n(r.reward),
  escrow: n(r.escrow),
  feePercent: n(r.fee_percent),
  maxTakers: n(r.max_takers),
  status: statusOf(r.status),
  createdAt: r.created_at,
  expiresAt: r.expires_at,
  closeReason: String(r.close_reason ?? ''),
});
async function loadContract(id: number, q: Queryable = db(), lock = false): Promise<ContractRow | undefined> {
  const [r] = await q.query(`SELECT ${CONTRACT_COLUMNS}, \`poster_account_id\` FROM \`darknet_contracts\` WHERE \`id\` = ?${lock ? ' FOR UPDATE' : ''}`, [id]);
  return r ? toContract(r) : undefined;
}
async function takersOf(id: number, q: Queryable = db(), lock = false): Promise<{ characterId: number; accountId: number; status: string; payout: number }[]> {
  const rows = await q.query(`SELECT \`character_id\`, \`account_id\`, \`status\`, \`payout\` FROM \`darknet_contract_takers\` WHERE \`contract_id\` = ? ORDER BY \`accepted_at\`${lock ? ' FOR UPDATE' : ''}`, [id]);
  return rows.map((r) => ({ characterId: n(r.character_id), accountId: n(r.account_id), status: String(r.status ?? ''), payout: n(r.payout) }));
}

/** Detailansicht: Beteiligte sehen Auftragnehmer und Nachrichten (nur Pseudonyme) */
export async function contractDetail(c: Character, id: number): Promise<Record<string, unknown> | string> {
  const k = await loadContract(id);
  if (!k) return 'Auftrag nicht gefunden.';
  const takers = await takersOf(id);
  const isPoster = k.posterCharacterId === c.characterId;
  const mine = takers.find((t) => t.characterId === c.characterId);
  const role = isPoster ? 'poster' : mine ? 'taker' : 'none';
  if (role === 'none' && (k.status !== 'open' || (parseDbDate(k.expiresAt)?.getTime() ?? 0) <= Date.now())) return 'Dieser Auftrag ist nicht mehr verfügbar.';
  const active = takers.filter((t) => t.status === 'active');
  const participant = role !== 'none';
  const msgRows = participant
    ? await db().query('SELECT `id`, `character_id`, `text`, `created_at` FROM `darknet_contract_messages` WHERE `contract_id` = ? ORDER BY `id` DESC LIMIT 50', [id])
    : [];
  const aliases = await aliasesOf([k.posterCharacterId, ...takers.map((t) => t.characterId), ...msgRows.map((r) => n(r.character_id))]);
  const name = (cid: number) => aliases.get(cid) ?? 'Unbekannt';
  return {
    id: k.id,
    title: k.title,
    description: k.description,
    reward: k.reward,
    feePercent: k.feePercent,
    fee: contractFee(k.reward, k.feePercent),
    netEach: netPerTaker(k.reward, k.feePercent, Math.max(1, active.length || k.maxTakers)),
    maxTakers: k.maxTakers,
    status: k.status,
    statusLabel: CONTRACT_STATUS_LABEL[k.status],
    poster: name(k.posterCharacterId),
    createdAt: when(k.createdAt),
    expiresAt: when(k.expiresAt),
    role,
    myStatus: mine?.status ?? '',
    takers: participant ? takers.map((t) => ({ alias: name(t.characterId), status: t.status, payout: t.payout, me: t.characterId === c.characterId })) : [],
    activeTakers: active.length,
    messages: msgRows.reverse().map((r) => ({ id: n(r.id), author: name(n(r.character_id)), own: n(r.character_id) === c.characterId, poster: n(r.character_id) === k.posterCharacterId, text: String(r.text ?? ''), at: when(r.created_at) })),
    closeReason: participant ? k.closeReason : '',
  };
}

/* ---------- Einstellen ---------- */
const lastPost = new Map<number, number>();
/** In-Flight-Sperre je Charakter (Doppelklick/parallele Anfragen) */
const posting = new Set<number>();
/** In-Flight-Sperre je Auftrag (Annehmen/Abrechnen gleichzeitig) */
const busy = new Set<number>();
export function clearContractState(): void {
  lastPost.clear();
  posting.clear();
  busy.clear();
  aliasCache.clear();
}
function cooldownLeft(cid: number, now = Date.now()): number {
  const t = lastPost.get(cid);
  if (t === undefined) return 0;
  if (t + postCooldownMs() <= now) {
    lastPost.delete(cid);
    return 0;
  }
  return Math.ceil((t + postCooldownMs() - now) / 1000);
}
const notEnough = (input: ContractInput) =>
  input.source === 'bank' ? `Dein Kontoguthaben reicht für ${money(input.reward)} nicht aus.` : `Du hast keine ${money(input.reward)} Bargeld dabei.`;
const canPay = (c: Character, input: ContractInput) => (input.source === 'bank' ? c.moneyBank : c.moneyHand) >= input.reward;
function charge(c: Character, input: ContractInput, sign: 1 | -1, text: string): void {
  if (input.source === 'bank') c.bankTransaction(text, sign * input.reward);
  else c.handTransaction(text, sign * input.reward);
}

async function openCount(q: Queryable, characterId: number): Promise<number> {
  const [r] = await q.query("SELECT COUNT(*) AS `n` FROM `darknet_contracts` WHERE `poster_character_id` = ? AND `status` IN ('open','disputed')", [characterId]);
  return n(r?.n);
}

/** Auftrag einstellen; Fehlertext oder null */
export async function createContract(p: IvPlayer, c: Character, input: ContractInput): Promise<string | null> {
  if (!contractAccess(c)) return DENIED;
  if (!hasTablet(c)) return 'Dafür brauchst du ein Tablet.';
  const cid = c.characterId;
  const wait = cooldownLeft(cid);
  if (wait > 0) return `Bitte warte noch ${wait} Sekunden bis zum nächsten Auftrag.`;
  if (!canPay(c, input)) return notEnough(input);
  if (posting.has(cid)) return 'Dein Auftrag wird gerade eingestellt – bitte einen Moment warten.';
  posting.add(cid);
  const prev = lastPost.get(cid);
  const restore = () => (prev === undefined ? lastPost.delete(cid) : lastPost.set(cid, prev));
  lastPost.set(cid, Date.now());
  let charged = false;
  const title = `Auftragsbrett: Treuhand „${input.title}“`;
  try {
    await ensureAlias(cid);
    if ((await openCount(db(), cid)) >= CS.maxOpen.get()) {
      restore();
      return `Du hast bereits ${CS.maxOpen.get()} offene Aufträge.`;
    }
    // während der awaits ausgeloggt/Charakter gewechselt → nicht mehr buchen
    if (characters.get(c.accountId) !== c) {
      restore();
      return 'Abgebrochen.';
    }
    if (!canPay(c, input)) {
      restore();
      return notEnough(input);
    }
    // Geld synchron vor dem nächsten await einziehen (Treuhand)
    charge(c, input, -1, title);
    charged = true;
    const res = await db().execute(
      'INSERT INTO `darknet_contracts` (`poster_character_id`, `poster_account_id`, `title`, `description`, `reward`, `escrow`, `fee_percent`, `max_takers`, `paid_from`, `status`, `created_at`, `expires_at`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, \'open\', NOW(), DATE_ADD(NOW(), INTERVAL ? HOUR))',
      [cid, c.accountId, input.title, input.description, input.reward, input.reward, CS.feePercent.get(), input.maxTakers, input.source, input.hours],
    );
    log.info(`Auftrag #${res.insertId} von Charakter #${cid}: ${input.reward}$ (${input.source}) treuhänderisch eingezogen`);
    notify(p, 'green', HEADER, `Auftrag #${res.insertId} „${input.title}“ ist online. ${money(input.reward)} werden treuhänderisch gehalten (Laufzeit ${input.hours} h).`, 10);
    return null;
  } catch (e) {
    restore();
    if (charged) {
      charge(c, input, 1, `Erstattung – ${title}`);
      notify(p, 'orange', HEADER, `Der Auftrag konnte nicht gespeichert werden – ${money(input.reward)} wurden erstattet.`);
    }
    throw e;
  } finally {
    posting.delete(cid);
  }
}

/* ---------- Annehmen / Zurückziehen ---------- */
async function withContractLock<T>(id: number, fn: () => Promise<T>): Promise<T | string> {
  if (busy.has(id)) return 'Der Auftrag wird gerade bearbeitet – bitte gleich nochmal versuchen.';
  busy.add(id);
  try {
    return await fn();
  } finally {
    busy.delete(id);
  }
}

export async function acceptContract(c: Character, id: number): Promise<string | null> {
  if (!contractAccess(c)) return DENIED;
  await ensureAlias(c.characterId);
  const r = await withContractLock(id, () =>
    db().transaction(async (tx): Promise<string | { poster: number; title: string }> => {
      const k = await loadContract(id, tx, true);
      if (!k || k.status !== 'open' || k.escrow <= 0) return 'Der Auftrag ist nicht mehr offen.';
      if ((parseDbDate(k.expiresAt)?.getTime() ?? 0) <= Date.now()) return 'Der Auftrag ist abgelaufen.';
      if (k.posterCharacterId === c.characterId) return 'Du kannst deinen eigenen Auftrag nicht annehmen.';
      const takers = await takersOf(id, tx, true);
      if (takers.some((t) => t.characterId === c.characterId && t.status === 'active')) return 'Du hast den Auftrag bereits angenommen.';
      if (takers.filter((t) => t.status === 'active').length >= k.maxTakers) return 'Der Auftrag ist bereits vergeben.';
      const [m] = await tx.query(
        "SELECT COUNT(*) AS `n` FROM `darknet_contract_takers` k JOIN `darknet_contracts` c ON c.`id` = k.`contract_id` WHERE k.`character_id` = ? AND k.`status` = 'active' AND c.`status` IN ('open','disputed')",
        [c.characterId],
      );
      if (n(m?.n) >= CS.maxAccepted.get()) return `Du hast bereits ${CS.maxAccepted.get()} laufende Aufträge angenommen.`;
      await tx.execute(
        "INSERT INTO `darknet_contract_takers` (`contract_id`, `character_id`, `account_id`, `status`, `payout`, `accepted_at`) VALUES (?, ?, ?, 'active', 0, NOW()) ON DUPLICATE KEY UPDATE `status` = 'active', `accepted_at` = NOW()",
        [id, c.characterId, c.accountId],
      );
      return { poster: k.posterCharacterId, title: k.title };
    }),
  );
  if (typeof r === 'string') return r;
  const poster = onlineById(r.poster);
  if (poster) notify(poster.player, 'blue', HEADER, `${aliasCache.get(c.characterId) ?? 'Jemand'} hat deinen Auftrag #${id} „${r.title}“ angenommen.`, 10);
  return null;
}

export async function withdrawContract(c: Character, id: number): Promise<string | null> {
  const r = await withContractLock(id, async () => {
    const k = await loadContract(id);
    if (!k || k.status !== 'open') return 'Zurückgeben geht nur bei offenen Aufträgen (im Streitfall entscheidet das Team).';
    const res = await db().execute("UPDATE `darknet_contract_takers` SET `status` = 'withdrawn' WHERE `contract_id` = ? AND `character_id` = ? AND `status` = 'active'", [id, c.characterId]);
    if (res.affectedRows === 0) return 'Du hast diesen Auftrag nicht angenommen.';
    return k;
  });
  if (typeof r === 'string') return r;
  const poster = onlineById(r.posterCharacterId);
  if (poster) notify(poster.player, 'orange', HEADER, `${aliasCache.get(c.characterId) ?? 'Ein Auftragnehmer'} hat deinen Auftrag #${id} „${r.title}“ zurückgegeben.`, 10);
  return null;
}

/* ---------- Abrechnung (genau einmal) ---------- */
export interface SettleOptions {
  mode: 'pay' | 'refund';
  status: ContractStatus;
  from: readonly ContractStatus[];
  /** nur dieser Auftraggeber darf (Spieleraktion) */
  posterCharacterId?: number;
  /** Erstattung nur ohne aktive Auftragnehmer (Zurückziehen, Ablauf) */
  requireNoTakers?: boolean;
  closedBy: number | null;
  reason: string | null;
}
export interface SettleResult {
  contract: ContractRow;
  paid: { characterId: number; amount: number }[];
  refunded: number;
  fee: number;
}

export async function settleContract(id: number, o: SettleOptions): Promise<SettleResult | string> {
  const r = await withContractLock(id, async () => {
    let credits: (BankCredit | null)[] = [];
    const out = await db().transaction(async (tx): Promise<SettleResult | string> => {
      const k = await loadContract(id, tx, true);
      if (!k) return 'Auftrag nicht gefunden.';
      if (!o.from.includes(k.status) || k.escrow <= 0) return `Der Auftrag ist bereits abgeschlossen (${CONTRACT_STATUS_LABEL[k.status]}).`;
      if (o.posterCharacterId !== undefined && k.posterCharacterId !== o.posterCharacterId) return 'Das ist nicht dein Auftrag.';
      const active = (await takersOf(id, tx, true)).filter((t) => t.status === 'active');
      if (o.requireNoTakers && active.length > 0) return 'Der Auftrag wurde bereits angenommen – bestätige die Erledigung oder melde einen Streitfall.';
      if (o.mode === 'pay' && active.length === 0) return 'Es gibt keinen aktiven Auftragnehmer, an den ausgezahlt werden kann.';
      const upd = await tx.execute(
        'UPDATE `darknet_contracts` SET `status` = ?, `escrow` = 0, `closed_at` = NOW(), `closed_by` = ?, `close_reason` = ? WHERE `id` = ? AND `escrow` = ?',
        [o.status, o.closedBy, o.reason, id, k.escrow],
      );
      if (upd.affectedRows !== 1) return 'Der Auftrag wurde inzwischen abgerechnet.';
      await tx.execute('UPDATE `darknet_contract_reports` SET `handled_at` = NOW(), `handled_by` = ? WHERE `contract_id` = ? AND `handled_at` IS NULL', [o.closedBy, id]);
      if (o.mode === 'refund') {
        credits = [await creditBankInTx(tx, k.posterCharacterId, k.escrow, `Auftragsbrett: Erstattung „${k.title}“`)];
        return { contract: k, paid: [], refunded: k.escrow, fee: 0 };
      }
      const split = splitPayout(k.escrow, k.feePercent, active.length);
      const paid: { characterId: number; amount: number }[] = [];
      for (const t of active) {
        await tx.execute("UPDATE `darknet_contract_takers` SET `status` = 'paid', `payout` = ? WHERE `contract_id` = ? AND `character_id` = ?", [split.each, id, t.characterId]);
        credits.push(await creditBankInTx(tx, t.characterId, split.each, `Auftragsbrett: Belohnung „${k.title}“`));
        paid.push({ characterId: t.characterId, amount: split.each });
      }
      return { contract: k, paid, refunded: 0, fee: split.fee + split.rest };
    });
    if (typeof out !== 'string') applyBankCredits(credits);
    return out;
  });
  if (typeof r === 'string') return r;
  const k = r.contract;
  log.info(`Auftrag #${id} → ${o.status}: ${r.refunded ? `Erstattung ${r.refunded}$ an #${k.posterCharacterId}` : `Auszahlung ${r.paid.map((x) => `${x.amount}$ an #${x.characterId}`).join(', ')}, Gebühr ${r.fee}$`}`);
  // Beteiligte (online) benachrichtigen
  const poster = onlineById(k.posterCharacterId);
  if (r.refunded && poster) notify(poster.player, 'green', HEADER, `Auftrag #${id} „${k.title}“: ${money(r.refunded)} wurden deinem Konto erstattet.`, 12);
  if (!r.refunded && poster) notify(poster.player, 'green', HEADER, `Auftrag #${id} „${k.title}“ ist abgeschlossen – die Belohnung wurde ausgezahlt.`, 12);
  for (const x of r.paid) {
    const t = onlineById(x.characterId);
    if (t) notify(t.player, 'green', HEADER, `Auftrag #${id} „${k.title}“: ${money(x.amount)} Belohnung wurden deinem Konto gutgeschrieben.`, 12);
    void trackAchievementById(x.characterId, 'contractsDone'); // Erfolge (ACH): nur nach erfolgreicher Auszahlung
  }
  if (r.refunded && o.mode === 'refund' && o.closedBy !== null) {
    for (const t of (await takersOf(id)).filter((x) => x.status === 'active')) {
      const oc = onlineById(t.characterId);
      if (oc) notify(oc.player, 'orange', HEADER, `Auftrag #${id} „${k.title}“ wurde vom Team beendet – die Belohnung ging an den Auftraggeber zurück.`, 12);
    }
  }
  return r;
}

export const cancelContract = (c: Character, id: number) =>
  settleContract(id, { mode: 'refund', status: 'cancelled', from: ['open'], posterCharacterId: c.characterId, requireNoTakers: true, closedBy: null, reason: null });
export const confirmContract = (c: Character, id: number) =>
  settleContract(id, { mode: 'pay', status: 'completed', from: ['open', 'disputed'], posterCharacterId: c.characterId, closedBy: null, reason: null });

/* ---------- Streitfall, Nachrichten, Meldungen ---------- */
function tellTeam(text: string): void {
  for (const o of characters.values()) if (o.loaded && can(o.player, CONTRACT_RIGHTS.manage)) notify(o.player, 'yellow', HEADER, text, 20);
}

/**
 * Streitfall melden. Gesamtprüfung 13.12.2026: Auftrag und Auftragnehmer werden unter withContractLock in einer
 * Transaktion mit FOR UPDATE gelesen und der Status dort gesetzt – vorher ohne Sperre, ein gleichzeitiges Zurückgeben
 * des letzten Auftragnehmers ergab einen Streitfall ohne Auftragnehmer. Ohne aktive Auftragnehmer bleibt der Auftrag offen.
 */
export async function disputeContract(c: Character, id: number): Promise<string | null> {
  const r = await withContractLock(id, () =>
    db().transaction(async (tx): Promise<string | { k: ContractRow; active: number[] }> => {
      const k = await loadContract(id, tx, true);
      if (!k) return 'Auftrag nicht gefunden.';
      const takers = await takersOf(id, tx, true);
      const active = takers.filter((t) => t.status === 'active').map((t) => t.characterId);
      if (k.posterCharacterId !== c.characterId && !active.includes(c.characterId)) return 'Du bist an diesem Auftrag nicht beteiligt.';
      if (active.length === 0) return 'Ohne Auftragnehmer gibt es keinen Streitfall – zieh den Auftrag einfach zurück.';
      const res = await tx.execute("UPDATE `darknet_contracts` SET `status` = 'disputed' WHERE `id` = ? AND `status` = 'open'", [id]);
      if (res.affectedRows === 0) return 'Der Auftrag ist nicht mehr offen (vielleicht schon ein Streitfall).';
      return { k, active };
    }),
  );
  if (typeof r === 'string') return r;
  const { k, active } = r;
  tellTeam(`Streitfall bei Auftrag #${id} „${k.title}“ – Entscheidung mit /auftrag ${id} auszahlen|erstatten <Grund>.`);
  for (const cid of [k.posterCharacterId, ...active]) {
    if (cid === c.characterId) continue;
    const o = onlineById(cid);
    if (o) notify(o.player, 'orange', HEADER, `Zu Auftrag #${id} „${k.title}“ wurde ein Streitfall gemeldet – das Team entscheidet.`, 12);
  }
  return null;
}

export async function postMessage(c: Character, id: number, raw: string): Promise<string | null> {
  const text = cleanText(raw, CONTRACT_TEXT.messageMax);
  if (text.length < 1) return 'Leere Nachricht.';
  const k = await loadContract(id);
  if (!k || (k.status !== 'open' && k.status !== 'disputed')) return 'Zu diesem Auftrag kann nicht mehr geschrieben werden.';
  const takers = (await takersOf(id)).filter((t) => t.status === 'active');
  const isPoster = k.posterCharacterId === c.characterId;
  if (!isPoster && !takers.some((t) => t.characterId === c.characterId)) return 'Nur Auftraggeber und Auftragnehmer können hier schreiben.';
  const [cnt] = await db().query('SELECT COUNT(*) AS `n` FROM `darknet_contract_messages` WHERE `contract_id` = ?', [id]);
  if (n(cnt?.n) >= MAX_MESSAGES) return `Maximal ${MAX_MESSAGES} Nachrichten je Auftrag.`;
  await ensureAlias(c.characterId);
  await db().execute('INSERT INTO `darknet_contract_messages` (`contract_id`, `character_id`, `text`) VALUES (?, ?, ?)', [id, c.characterId, text]);
  const others = isPoster ? takers.map((t) => t.characterId) : [k.posterCharacterId, ...takers.map((t) => t.characterId).filter((x) => x !== c.characterId)];
  for (const cid of others) {
    const o = onlineById(cid);
    if (o) notify(o.player, 'blue', HEADER, `Neue Nachricht von ${aliasCache.get(c.characterId) ?? 'Unbekannt'} zu Auftrag #${id}.`, 8);
  }
  return null;
}

export async function reportContract(c: Character, id: number, raw: string): Promise<string | null> {
  const reason = cleanText(raw, CONTRACT_TEXT.reasonMax);
  if (reason.length < CONTRACT_TEXT.reasonMin) return 'Bitte einen Grund angeben.';
  const k = await loadContract(id);
  if (!k) return 'Auftrag nicht gefunden.';
  const res = await db().execute('INSERT IGNORE INTO `darknet_contract_reports` (`contract_id`, `reporter_character_id`, `reporter_account_id`, `reason`) VALUES (?, ?, ?, ?)', [
    id,
    c.characterId,
    c.accountId,
    reason,
  ]);
  if (res.affectedRows === 0) return 'Du hast diesen Auftrag bereits gemeldet.';
  tellTeam(`Meldung zu Auftrag #${id} „${k.title}“: ${reason} – /auftrag ${id}`);
  return null;
}

/* ---------- Ablauf (Timer) ---------- */
export async function expireContracts(): Promise<number> {
  const rows = await db().query("SELECT `id` FROM `darknet_contracts` WHERE `status` = 'open' AND `expires_at` <= NOW() ORDER BY `id` LIMIT 50");
  let done = 0;
  for (const r of rows) {
    const id = n(r.id);
    // Gesamtprüfung 13.12.2026: Auftragnehmer unter withContractLock mit FOR UPDATE in derselben Transaktion zählen wie der
    // Statuswechsel – vorher ungesperrt gelesen, ein gleichzeitiges Zurückgeben ergab einen Streitfall ohne Auftragnehmer.
    // Ohne aktive Auftragnehmer = Ablauf mit Erstattung (settleContract prüft das erneut unter der Sperre).
    const step = await withContractLock(id, () =>
      db().transaction(async (tx): Promise<'refund' | 'skip' | { k: ContractRow; active: number[] }> => {
        const k = await loadContract(id, tx, true);
        if (!k || k.status !== 'open') return 'skip';
        const active = (await takersOf(id, tx, true)).filter((t) => t.status === 'active').map((t) => t.characterId);
        if (active.length === 0) return 'refund';
        // Mit Auftragnehmer: nicht automatisch erstatten (sonst ließe sich die Bestätigung aussitzen) → Streitfall
        const res = await tx.execute("UPDATE `darknet_contracts` SET `status` = 'disputed', `close_reason` = 'Laufzeit abgelaufen ohne Bestätigung' WHERE `id` = ? AND `status` = 'open'", [id]);
        return res.affectedRows === 0 ? 'skip' : { k, active };
      }),
    );
    if (typeof step === 'string' && step !== 'refund') continue; // gerade in Bearbeitung/abgeschlossen → nächster Takt
    if (step === 'refund') {
      const s = await settleContract(id, { mode: 'refund', status: 'expired', from: ['open'], requireNoTakers: true, closedBy: null, reason: 'Laufzeit abgelaufen' });
      if (typeof s !== 'string') done++;
      continue;
    }
    done++;
    const { k, active } = step;
    tellTeam(`Auftrag #${id} „${k.title}“ ist abgelaufen, ohne dass die Erledigung bestätigt wurde – Streitfall: /auftrag ${id}`);
    for (const cid of [k.posterCharacterId, ...active]) {
      const o = onlineById(cid);
      if (o) notify(o.player, 'orange', HEADER, `Auftrag #${id} ist abgelaufen, ohne dass die Erledigung bestätigt wurde. Das Team entscheidet über die Belohnung (der Auftraggeber kann noch bestätigen).`, 15);
    }
  }
  return done;
}

/* ---------- Team-Befehle ---------- */
async function realName(characterId: number): Promise<string> {
  const [r] = await db().query('SELECT `firstname`, `lastname`, `account_id` FROM `characters` WHERE `id` = ? LIMIT 1', [characterId]);
  return r ? `${String(r.firstname ?? '')} ${String(r.lastname ?? '')} (Char ${characterId}, Acc ${n(r.account_id)})` : `Char ${characterId}`;
}

export async function teamInfo(id: number): Promise<string> {
  const k = await loadContract(id);
  if (!k) return `Auftrag #${id} nicht gefunden.`;
  const takers = await takersOf(id);
  const aliases = await aliasesOf([k.posterCharacterId, ...takers.map((t) => t.characterId)]);
  const [reports] = await db().query('SELECT COUNT(*) AS `n` FROM `darknet_contract_reports` WHERE `contract_id` = ? AND `handled_at` IS NULL', [id]);
  const parts = [
    `#${id} „${k.title}“ – ${CONTRACT_STATUS_LABEL[k.status]}, Belohnung ${money(k.reward)}, Treuhand ${money(k.escrow)}, Gebühr ${k.feePercent} %`,
    `Auftraggeber: ${aliases.get(k.posterCharacterId) ?? '?'} = ${await realName(k.posterCharacterId)}`,
  ];
  for (const t of takers) parts.push(`Auftragnehmer (${t.status}): ${aliases.get(t.characterId) ?? '?'} = ${await realName(t.characterId)}`);
  parts.push(`Text: ${k.description}`);
  parts.push(`Offene Meldungen: ${n(reports?.n)}${k.closeReason ? ` · Vermerk: ${k.closeReason}` : ''}`);
  return parts.join(' | ');
}

async function teamDecide(p: IvPlayer, id: number, action: string, reason: string): Promise<string> {
  if (reason.length < CONTRACT_TEXT.reasonMin) return 'Bitte einen Grund angeben.';
  const accountId = p.accountId ?? -1;
  const opts: Record<string, SettleOptions> = {
    auszahlen: { mode: 'pay', status: 'paid', from: ['open', 'disputed'], closedBy: accountId, reason },
    erstatten: { mode: 'refund', status: 'refunded', from: ['open', 'disputed'], closedBy: accountId, reason },
    entfernen: { mode: 'refund', status: 'removed', from: ['open', 'disputed'], closedBy: accountId, reason },
  };
  const o = opts[action];
  if (!o) return 'Benutzung: /auftrag <ID> [auszahlen|erstatten|entfernen|geprüft] <Grund>';
  const r = await settleContract(id, o);
  if (typeof r === 'string') return r;
  const what = action === 'auszahlen' ? `ausgezahlt (${r.paid.map((x) => `${x.amount}$ an Char ${x.characterId}`).join(', ')})` : `${action === 'entfernen' ? 'entfernt und ' : ''}erstattet (${r.refunded}$ an Char ${r.contract.posterCharacterId})`;
  logAdmin(p, 'Auftragsbrett', `Auftrag #${id} „${r.contract.title}“ ${what}. Grund: ${reason}`, false, {
    targetAccount: r.contract.posterAccountId,
    before: { status: r.contract.status, escrow: r.contract.escrow },
    after: { status: o.status, escrow: 0 },
  });
  return `Auftrag #${id} ${what}.`;
}

async function openReports(): Promise<string> {
  const reps = await db().query(
    'SELECT r.`contract_id`, COUNT(*) AS `n`, MAX(r.`reason`) AS `reason` FROM `darknet_contract_reports` r WHERE r.`handled_at` IS NULL GROUP BY r.`contract_id` ORDER BY MIN(r.`id`) LIMIT 8',
  );
  const disputed = await db().query("SELECT `id`, `title` FROM `darknet_contracts` WHERE `status` = 'disputed' ORDER BY `id` LIMIT 8");
  const a = reps.map((r) => `#${n(r.contract_id)} (${n(r.n)}× gemeldet: ${String(r.reason ?? '')})`);
  const b = disputed.map((r) => `#${n(r.id)} „${String(r.title ?? '')}“`);
  if (!a.length && !b.length) return 'Keine offenen Meldungen oder Streitfälle.';
  return `${a.length ? `Meldungen: ${a.join(', ')}` : ''}${a.length && b.length ? ' | ' : ''}${b.length ? `Streitfälle: ${b.join(', ')}` : ''}`;
}

function registerCommands(): void {
  command('/auftrag', async ({ p, words, check }) => {
    if (!can(p, CONTRACT_RIGHTS.manage)) return;
    const id = tryInt(words[1]);
    if (id === null || id < 1) return notify(p, 'red', HEADER, 'Benutzung: /auftrag <ID> [auszahlen|erstatten|entfernen|geprüft] <Grund>');
    const action = check[2];
    try {
      if (!action) return notify(p, 'yellow', HEADER, await teamInfo(id), 40);
      if (action === 'geprüft' || action === 'geprueft') {
        const res = await db().execute('UPDATE `darknet_contract_reports` SET `handled_at` = NOW(), `handled_by` = ? WHERE `contract_id` = ? AND `handled_at` IS NULL', [p.accountId ?? -1, id]);
        logAdmin(p, 'Auftragsbrett', `Meldungen zu Auftrag #${id} als geprüft markiert (${res.affectedRows})`);
        return notify(p, 'green', HEADER, `${res.affectedRows} Meldung(en) zu Auftrag #${id} als geprüft markiert.`);
      }
      const text = await teamDecide(p, id, action, cleanText(joinFrom(words, 3), CONTRACT_TEXT.reasonMax));
      notify(p, text.startsWith('Auftrag #') ? 'green' : 'red', HEADER, text, 15);
    } catch (e) {
      log.error('/auftrag fehlgeschlagen', e);
      notify(p, 'red', HEADER, 'Aktion fehlgeschlagen – siehe Server-Log.');
    }
  });
  command('/auftragsmeldungen', async ({ p }) => {
    if (!can(p, CONTRACT_RIGHTS.manage)) return;
    notify(p, 'yellow', HEADER, await openReports(), 30);
  });
}

/* ---------- Registrierung ---------- */
export function registerCrimeContracts(): void {
  const withAccess =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => Promise<void>) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (!c) return;
      if (!hasTablet(c)) return notify(p, 'red', HEADER, 'Dafür brauchst du ein Tablet.');
      if (!contractAccess(c)) return notify(p, 'red', HEADER, DENIED);
      try {
        await fn(p, c, ...a);
      } catch (e) {
        log.error('Auftragsbrett-Aktion fehlgeschlagen', e);
        notify(p, 'red', HEADER, 'Das Auftragsbrett ist gerade nicht erreichbar.');
      }
    };
  const answer = async (p: IvPlayer, c: Character, error: string | null, success: string, detailId?: number) => {
    if (error) notify(p, 'red', HEADER, error);
    else notify(p, 'green', HEADER, success);
    await sendBoard(p, c);
    if (detailId) await sendDetail(p, c, detailId);
  };
  const sendDetail = async (p: IvPlayer, c: Character, id: number) => {
    const d = await contractDetail(c, id);
    if (typeof d === 'string') return notify(p, 'red', HEADER, d);
    p.triggerEvent('laptop_contracts_setData', 'detail', JSON.stringify(d));
  };
  const ID = arg.int(1, 2_147_483_647);
  const settleText = (r: SettleResult | string) => (typeof r === 'string' ? r : null);

  onClient('laptop_contracts_open', [], withAccess(async (p, c) => sendBoard(p, c)));
  onClient('laptop_contracts_detail', [ID] as const, withAccess(async (p, c, id) => sendDetail(p, c, id)));
  onClient(
    'laptop_contracts_create',
    [arg.str(CONTRACT_TEXT.titleMax * 2), arg.str(CONTRACT_TEXT.descMax * 2), arg.num(0, 1_000_000_000), arg.int(0, 10_000), arg.int(0, 100), arg.str(8)] as const,
    withAccess(async (p, c, title, description, reward, hours, maxTakers, source) => {
      const input = validateContract({ title, description, reward, hours, maxTakers, source }, limits());
      if (typeof input === 'string') return answer(p, c, input, '');
      const error = await createContract(p, c, input);
      if (error) notify(p, 'red', HEADER, error);
      await sendBoard(p, c);
    }),
    { cost: 3 },
  );
  onClient('laptop_contracts_accept', [ID] as const, withAccess(async (p, c, id) => answer(p, c, await acceptContract(c, id), `Du hast Auftrag #${id} angenommen.`, id)), { cost: 2 });
  onClient('laptop_contracts_withdraw', [ID] as const, withAccess(async (p, c, id) => answer(p, c, await withdrawContract(c, id), `Du hast Auftrag #${id} zurückgegeben.`)), { cost: 2 });
  onClient('laptop_contracts_cancel', [ID] as const, withAccess(async (p, c, id) => answer(p, c, settleText(await cancelContract(c, id)), `Auftrag #${id} zurückgezogen.`)), { cost: 2 });
  onClient('laptop_contracts_confirm', [ID] as const, withAccess(async (p, c, id) => answer(p, c, settleText(await confirmContract(c, id)), `Auftrag #${id} als erledigt bestätigt.`, id)), { cost: 2 });
  onClient('laptop_contracts_dispute', [ID] as const, withAccess(async (p, c, id) => answer(p, c, await disputeContract(c, id), `Streitfall zu Auftrag #${id} gemeldet – das Team entscheidet.`, id)), { cost: 2 });
  onClient(
    'laptop_contracts_message',
    [ID, arg.str(CONTRACT_TEXT.messageMax * 2, 1)] as const,
    withAccess(async (p, c, id, text) => {
      const error = await postMessage(c, id, text);
      if (error) notify(p, 'red', HEADER, error);
      await sendDetail(p, c, id);
    }),
    { cost: 2 },
  );
  onClient(
    'laptop_contracts_report',
    [ID, arg.str(CONTRACT_TEXT.reasonMax * 2)] as const,
    withAccess(async (p, c, id, reason) => {
      const error = await reportContract(c, id, reason);
      notify(p, error ? 'red' : 'green', HEADER, error ?? 'Danke – deine Meldung ging an das Team.');
    }),
    { cost: 3 },
  );
  registerCommands();
  every('crimeContractsExpiry', EXPIRY_TICK_MS, async () => {
    try {
      await expireContracts();
    } catch (e) {
      log.error('Ablauf der Aufträge fehlgeschlagen', e);
    }
  });
  hooks.playerLeaving.add('crime-contracts', (p) => {
    const c = characterOf(p);
    if (c) lastPost.delete(c.characterId);
  });
}
