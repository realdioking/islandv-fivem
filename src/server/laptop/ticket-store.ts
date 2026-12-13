import { db, type Queryable, type Row, type SqlParam } from '../core/db';
import { escapeLike } from '../../shared/validation';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';

/**
 * Support-Ticketsystem (Betreiberwunsch 12.12.2026) – Datenbankzugriff.
 * Tabellen `support_tickets` und `support_ticket_messages` (Migration liefert der Betreiber, CREATE TABLE im Bericht).
 * Bewusst ohne Abhängigkeit zu laptop/support.ts: die Live-Ticketliste dort (acceptTicket/removeTicket) schreibt
 * über diese Funktionen mit, und laptop/tickets.ts (App, Rechte, Benachrichtigungen) baut darauf auf.
 *
 * Statuswechsel und Zuweisung laufen atomar über die WHERE-Bedingung (kein Lesen-dann-Schreiben): zwei Teammitglieder,
 * die gleichzeitig „Übernehmen“ klicken, bekommen nicht beide das Ticket. Seit 12.12.2026 gilt das auch für
 * Statuswechsel (Bearbeiter-Bedingung in setTicketStatus).
 */
export const TICKET_STATUSES = ['open', 'in_progress', 'done'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = { open: 'offen', in_progress: 'in Bearbeitung', done: 'erledigt' };
export const isTicketStatus = (v: string): v is TicketStatus => (TICKET_STATUSES as readonly string[]).includes(v);

/** player = Spieler, support = Antwort an den Spieler, internal = interne Notiz (nur Team), system = Protokoll */
export type TicketMessageKind = 'player' | 'support' | 'internal' | 'system';

/** Längen entsprechen den Spalten (VARCHAR) */
export const TICKET_LIMITS = { text: 500, nearby: 1000, name: 128, account: 64 } as const;

export interface Ticket {
  id: number;
  accountId: number;
  characterId: number;
  accountName: string;
  characterName: string;
  text: string;
  nearby: string;
  x: number;
  y: number;
  z: number;
  status: TicketStatus;
  assigneeAccountId: number | null;
  assigneeName: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string;
}

export interface TicketMessage {
  id: number;
  kind: TicketMessageKind;
  authorName: string;
  text: string;
  createdAt: string;
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const when = (v: unknown) => {
  const d = parseDbDate(v);
  return d ? formatGermanDateTime(d) : '';
};

export function toTicket(r: Row): Ticket {
  const status = str(r.status);
  const assignee = r.assignee_account_id;
  return {
    id: num(r.id),
    accountId: num(r.account_id),
    characterId: num(r.character_id),
    accountName: str(r.account_name),
    characterName: str(r.character_name),
    text: str(r.text),
    nearby: str(r.nearby),
    x: num(r.pos_x),
    y: num(r.pos_y),
    z: num(r.pos_z),
    status: isTicketStatus(status) ? status : 'open',
    assigneeAccountId: assignee === null || assignee === undefined ? null : num(assignee),
    assigneeName: str(r.assignee_name),
    createdAt: when(r.created_at),
    updatedAt: when(r.updated_at),
    closedAt: when(r.closed_at),
  };
}

const KINDS: readonly TicketMessageKind[] = ['player', 'support', 'internal', 'system'];
function toMessage(r: Row): TicketMessage {
  const kind = str(r.kind) as TicketMessageKind;
  return { id: num(r.id), kind: KINDS.includes(kind) ? kind : 'system', authorName: str(r.author_name), text: str(r.text), createdAt: when(r.created_at) };
}

const TICKET_COLUMNS =
  '`id`, `account_id`, `character_id`, `account_name`, `character_name`, `text`, `nearby`, `pos_x`, `pos_y`, `pos_z`, `status`, `assignee_account_id`, `assignee_name`, `created_at`, `updated_at`, `closed_at`';

export interface NewTicket {
  accountId: number;
  characterId: number;
  accountName: string;
  characterName: string;
  text: string;
  nearby: string;
  x: number;
  y: number;
  z: number;
}

/** Legt Ticket und erste Spielernachricht in einer Transaktion an; liefert die Ticket-ID */
export async function insertTicket(t: NewTicket): Promise<number> {
  const run = async (q: Queryable) => {
    const res = await q.execute(
      'INSERT INTO `support_tickets` (`account_id`, `character_id`, `account_name`, `character_name`, `text`, `nearby`, `pos_x`, `pos_y`, `pos_z`, `status`, `created_at`, `updated_at`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())',
      [
        t.accountId,
        t.characterId,
        t.accountName.slice(0, TICKET_LIMITS.account),
        t.characterName.slice(0, TICKET_LIMITS.name),
        t.text.slice(0, TICKET_LIMITS.text),
        t.nearby.slice(0, TICKET_LIMITS.nearby),
        t.x,
        t.y,
        t.z,
        'open',
      ],
    );
    await q.execute('INSERT INTO `support_ticket_messages` (`ticket_id`, `kind`, `author_account_id`, `author_name`, `text`, `created_at`) VALUES (?, ?, ?, ?, ?, NOW())', [
      res.insertId,
      'player',
      t.accountId,
      t.characterName.slice(0, TICKET_LIMITS.name),
      t.text.slice(0, TICKET_LIMITS.text),
    ]);
    return res.insertId;
  };
  return db().transaction(run);
}

export async function getTicket(id: number): Promise<Ticket | null> {
  const [r] = await db().query(`SELECT ${TICKET_COLUMNS} FROM \`support_tickets\` WHERE \`id\` = ? LIMIT 1`, [id]);
  return r ? toTicket(r) : null;
}

/** Noch nicht erledigtes Ticket eines Accounts (das jüngste) */
export async function openTicketOf(accountId: number): Promise<Ticket | null> {
  const [r] = await db().query(`SELECT ${TICKET_COLUMNS} FROM \`support_tickets\` WHERE \`account_id\` = ? AND \`status\` <> 'done' ORDER BY \`id\` DESC LIMIT 1`, [
    accountId,
  ]);
  return r ? toTicket(r) : null;
}

/** Eigene Tickets eines Spielers (für /ticket ohne Argumente) */
export async function ticketsOf(accountId: number, limit = 5): Promise<Ticket[]> {
  const rows = await db().query(`SELECT ${TICKET_COLUMNS} FROM \`support_tickets\` WHERE \`account_id\` = ? ORDER BY \`id\` DESC LIMIT ?`, [accountId, limit]);
  return rows.map(toTicket);
}

/** Listenfilter der App: active = offen + in Bearbeitung */
export type TicketFilter = 'active' | TicketStatus | 'all';
export const TICKET_FILTERS: readonly TicketFilter[] = ['active', 'open', 'in_progress', 'done', 'all'];
export const LIST_LIMIT = 100;

export async function listTickets(filter: TicketFilter, search: string): Promise<Ticket[]> {
  const where: string[] = [];
  const params: SqlParam[] = [];
  if (filter === 'active') where.push("`status` IN ('open', 'in_progress')");
  else if (filter !== 'all') {
    where.push('`status` = ?');
    params.push(filter);
  }
  if (search) {
    const like = `%${escapeLike(search)}%`;
    const id = /^#?\d{1,9}$/.test(search) ? Number(search.replace('#', '')) : -1;
    where.push('(`id` = ? OR `character_name` LIKE ? OR `account_name` LIKE ? OR `text` LIKE ? OR `assignee_name` LIKE ?)');
    params.push(id, like, like, like, like);
  }
  params.push(LIST_LIMIT);
  const rows = await db().query(
    `SELECT ${TICKET_COLUMNS} FROM \`support_tickets\`${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY FIELD(\`status\`, 'open', 'in_progress', 'done'), \`updated_at\` DESC LIMIT ?`,
    params,
  );
  return rows.map(toTicket);
}

/** Verlauf; interne Notizen nur mit `withInternal` */
export async function ticketMessages(ticketId: number, withInternal: boolean, limit = 200): Promise<TicketMessage[]> {
  const rows = await db().query(
    `SELECT \`id\`, \`kind\`, \`author_name\`, \`text\`, \`created_at\` FROM \`support_ticket_messages\` WHERE \`ticket_id\` = ?${withInternal ? '' : " AND `kind` <> 'internal'"} ORDER BY \`id\` DESC LIMIT ?`,
    [ticketId, limit],
  );
  return rows.map(toMessage).reverse();
}

/** Liefert die ID der neuen Nachricht (13.12.2026: für den Push in offene Ticket-Ansichten, laptop/support-chat.ts) */
export async function addTicketMessage(ticketId: number, kind: TicketMessageKind, authorAccountId: number, authorName: string, text: string): Promise<number> {
  const res = await db().execute('INSERT INTO `support_ticket_messages` (`ticket_id`, `kind`, `author_account_id`, `author_name`, `text`, `created_at`) VALUES (?, ?, ?, ?, ?, NOW())', [
    ticketId,
    kind,
    authorAccountId,
    authorName.slice(0, TICKET_LIMITS.name),
    text.slice(0, TICKET_LIMITS.text),
  ]);
  // interne Notizen ändern die Reihenfolge der Liste nicht für den Spieler, aber für das Team (zuletzt bearbeitet)
  await db().execute('UPDATE `support_tickets` SET `updated_at` = NOW() WHERE `id` = ?', [ticketId]);
  return res.insertId;
}

/**
 * Ticket übernehmen. Ohne `force` nur, wenn es niemandem oder schon dem Übernehmenden gehört.
 * Offene Tickets gehen dabei auf „in Bearbeitung“; erledigte bleiben unberührt. Liefert true bei Erfolg.
 */
export async function assignTicket(id: number, accountId: number, name: string, force: boolean): Promise<boolean> {
  const res = await db().execute(
    `UPDATE \`support_tickets\` SET \`assignee_account_id\` = ?, \`assignee_name\` = ?, \`status\` = IF(\`status\` = 'open', 'in_progress', \`status\`), \`updated_at\` = NOW()
     WHERE \`id\` = ? AND \`status\` <> 'done'${force ? '' : ' AND (`assignee_account_id` IS NULL OR `assignee_account_id` = ?)'}`,
    force ? [accountId, name.slice(0, TICKET_LIMITS.name), id] : [accountId, name.slice(0, TICKET_LIMITS.name), id, accountId],
  );
  return res.affectedRows > 0;
}

/** Ticket abgeben: Zuweisung lösen, „in Bearbeitung“ wird wieder „offen“. `expectedAssignee` = null → beliebig (Recht). */
export async function releaseTicket(id: number, expectedAssignee: number | null): Promise<boolean> {
  const res = await db().execute(
    `UPDATE \`support_tickets\` SET \`assignee_account_id\` = NULL, \`assignee_name\` = NULL, \`status\` = IF(\`status\` = 'in_progress', 'open', \`status\`), \`updated_at\` = NOW()
     WHERE \`id\` = ? AND \`status\` <> 'done' AND \`assignee_account_id\` IS NOT NULL${expectedAssignee === null ? '' : ' AND `assignee_account_id` = ?'}`,
    expectedAssignee === null ? [id] : [id, expectedAssignee],
  );
  return res.affectedRows > 0;
}

/**
 * Status setzen (nur bei tatsächlicher Änderung); `closed_at` folgt dem Status „erledigt“.
 * `actorAccountId`: Bearbeiter-Bedingung im UPDATE (Ticket frei oder diesem Account zugewiesen) – atomar gegen
 * gleichzeitige Übernahme durch jemand anderen; null = ohne Bedingung (Recht support.ticketOverride).
 * 12.12.2026: „offen“ löst die Zuweisung – sonst blieb ein offenes Ticket einem Bearbeiter zugeordnet und war für
 * alle anderen ohne Override blockiert.
 */
export async function setTicketStatus(id: number, status: TicketStatus, actorAccountId: number | null): Promise<boolean> {
  const unassign = status === 'open' ? ', `assignee_account_id` = NULL, `assignee_name` = NULL' : '';
  const guard = actorAccountId === null ? '' : ' AND (`assignee_account_id` IS NULL OR `assignee_account_id` = ?)';
  const params: SqlParam[] = [status, status, id, status];
  if (actorAccountId !== null) params.push(actorAccountId);
  const res = await db().execute(
    `UPDATE \`support_tickets\` SET \`status\` = ?, \`closed_at\` = IF(? = 'done', NOW(), NULL)${unassign}, \`updated_at\` = NOW() WHERE \`id\` = ? AND \`status\` <> ?${guard}`,
    params,
  );
  return res.affectedRows > 0;
}
