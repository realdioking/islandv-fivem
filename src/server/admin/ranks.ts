import { logAdmin } from './log';
import { defineSettingTool, type ToolAction } from './settings-tools';
import { rpLabel } from '../character/lookup';
import { command, joinFrom, tryInt } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { setBuiltinRankNames } from '../core/permissions';
import type { IvPlayer } from '../core/player';
import { can, defineRights, MAX_RANK } from '../core/rights';
import { colorByKey, FRACTION_COLORS } from '../../shared/fraction-colors';
import { cleanFractionName as cleanName, nameFormatError } from '../../shared/fraction-manage-rules';

/**
 * ADMINRANG 17.12.2026 (Betreiber: Adminränge per /settings bzw. ACP anlegen/bearbeiten, neue Ränge → neue Rolle im
 * Team- und Haupt-Discord; „löschen von adminrängen … sollte doch nicht funktionieren … das gesamte System soll sicher
 * sein“).
 *
 * Modell (ADR-047): Die Rechte hängen weiter nur an der **Stufe** 0–8 (`account.adminLevel`, rund 280 Rechte mit
 * Mindestrang) – daran ändert sich nichts. Ein eigener Rang ist ein Name + Farbe auf einer Stufe 1–7 (z. B. „Senior
 * Supporter“ = Stufe 3, Rechte wie Supporter, eigene Discord-Rolle). Stufe 8 (Projektleitung) bleibt einmalig.
 * - Grundränge 1–8: umbenennen und Farbe ja, archivieren nie.
 * - Eigene Ränge: anlegen, umbenennen, Farbe, archivieren nur ohne Träger, wiederherstellen. Gelöscht wird nie etwas.
 * - Vergabe: /sa <Ziel> <Stufe 0–8 | Rang-ID ab 9> – dieselben Schutzregeln wie bisher (nur unter dem eigenen Rang).
 * - Verwalten nur Projektleitung (`admin.ranks`, fest Rang 8).
 * Der Discord-Bot liest `admin_rank` und `account.adminRankId` aus der Datenbank (discord-bot/sync-*.ts).
 */
const log = createLogger('admin-ranks');
const HEADER = 'Adminränge';

export const ADMIN_RANK_RIGHTS = defineRights('Team', {
  ranks: { key: 'admin.ranks', label: '/adminrang – Adminränge anlegen, umbenennen, Farbe, archivieren', minRank: MAX_RANK },
});

export interface AdminRank {
  id: number;
  name: string;
  level: number;
  color: number | null;
  builtin: boolean;
  archived: boolean;
}

/** Höchste Stufe eines eigenen Rangs (8 = Projektleitung bleibt einmalig) */
export const CUSTOM_LEVEL_MAX = MAX_RANK - 1;
const BUILTIN_DEFAULTS: readonly [number, string][] = [
  [1, 'Gamedesigner'],
  [2, 'Einreisebeamter'],
  [3, 'Supporter'],
  [4, 'Moderator'],
  [5, 'Administrator'],
  [6, 'Superadministrator'],
  [7, 'Manager'],
  [8, 'Projektleiter'],
];

const ranks = new Map<number, AdminRank>();
let tableReady = false;

export const allAdminRanks = (): AdminRank[] => [...ranks.values()].sort((a, b) => a.level - b.level || a.id - b.id);
export const adminRankById = (id: number): AdminRank | undefined => ranks.get(id);

function publishNames(): void {
  setBuiltinRankNames(new Map([...ranks.values()].filter((r) => r.builtin).map((r) => [r.level, r.name])));
}

function useDefaults(): void {
  ranks.clear();
  for (const [id, name] of BUILTIN_DEFAULTS) ranks.set(id, { id, name, level: id, color: null, builtin: true, archived: false });
  publishNames();
}

export async function loadAdminRanks(q: Queryable): Promise<number> {
  try {
    const rows = await q.query<Record<string, unknown>>('SELECT `id`, `name`, `level`, `color`, `builtin`, `archived` FROM `admin_rank`');
    ranks.clear();
    for (const r of rows) {
      const rank: AdminRank = {
        id: Number(r.id),
        name: String(r.name ?? ''),
        level: Number(r.level),
        color: r.color == null ? null : Number(r.color),
        builtin: Number(r.builtin) === 1,
        archived: Number(r.archived) === 1,
      };
      if (rank.level >= 1 && rank.level <= MAX_RANK && rank.name) ranks.set(rank.id, rank);
    }
    for (const [id, name] of BUILTIN_DEFAULTS) if (!ranks.has(id)) ranks.set(id, { id, name, level: id, color: null, builtin: true, archived: false });
    tableReady = true;
    publishNames();
    return ranks.size;
  } catch (e) {
    if ((e as { code?: string }).code !== 'ER_NO_SUCH_TABLE') throw e;
    useDefaults();
    return 0;
  }
}

/** Rangname zur Anzeige: aktiver eigener Rang auf derselben Stufe vor Grundrang */
export function adminRankName(level: number, rankId: number | null | undefined): string {
  const own = rankId ? ranks.get(rankId) : undefined;
  if (own && !own.archived && own.level === level) return own.name;
  return [...ranks.values()].find((r) => r.builtin && r.level === level)?.name ?? (level > 0 ? `Stufe ${level}` : 'Spieler');
}
export const playerRankId = (p: IvPlayer): number | null => Number(p.data.get('adminRankId')) || null;

/** Beim Login: eigener Rang des Accounts (ohne V120 → keiner) */
export async function loadPlayerRankId(q: Queryable, p: IvPlayer): Promise<void> {
  if (p.accountId === null) return;
  const rows = await q.query<{ adminRankId: number | null }>('SELECT `adminRankId` FROM `account` WHERE `id` = ?', [p.accountId]).catch(() => []);
  p.data.set('adminRankId', Number(rows[0]?.adminRankId) || null);
}

/** /sa: Zahl 0–8 = Grundrang dieser Stufe, ab 9 = eigener Rang (aktiv). Fehlertext oder Stufe + Rang-ID */
export function resolveRankArg(n: number): { level: number; rankId: number | null } | { error: string } {
  if (n >= 0 && n <= MAX_RANK) return { level: n, rankId: null };
  const r = ranks.get(n);
  if (!r || r.builtin) return { error: `Ungültiger Rang (Stufe 0–${MAX_RANK} oder Rang-ID eines eigenen Rangs, siehe /adminrang liste).` };
  if (r.archived) return { error: `Rang „${r.name}“ ist archiviert.` };
  return { level: r.level, rankId: r.id };
}

type Result = { ok: true; text: string } | { ok: false; text: string };
const fail = (text: string): Result => ({ ok: false, text });
const needTable = (): Result | null => (tableReady ? null : fail('Die Rang-Tabelle fehlt noch (Server-Neustart mit V120 nötig).'));

function nameError(name: string, exceptId = 0): string | null {
  const f = nameFormatError(name);
  if (f) return f;
  const taken = [...ranks.values()].find((r) => r.id !== exceptId && r.name.toLowerCase() === name.toLowerCase());
  return taken ? `Den Namen hat schon Rang ${taken.id}${taken.archived ? ' (archiviert)' : ''}.` : null;
}

export async function createAdminRank(rawName: string, level: number, colorKey: string): Promise<Result> {
  const missing = needTable();
  if (missing) return missing;
  if (!Number.isInteger(level) || level < 1 || level > CUSTOM_LEVEL_MAX) return fail(`Stufe 1–${CUSTOM_LEVEL_MAX} (die Projektleitung bleibt einmalig).`);
  const color = colorByKey(colorKey);
  if (!color) return fail(`Farbe: ${FRACTION_COLORS.map((c) => c.key).join(', ')}.`);
  const name = cleanName(rawName);
  const err = nameError(name);
  if (err) return fail(err);
  const res = await db().execute('INSERT INTO `admin_rank` (`name`, `level`, `color`, `builtin`, `archived`) VALUES (?, ?, ?, 0, 0)', [name, level, color.rgb]);
  const id = Number(res.insertId);
  ranks.set(id, { id, name, level, color: color.rgb, builtin: false, archived: false });
  return { ok: true, text: `Rang ${id} „${name}“ angelegt (Rechte wie ${adminRankName(level, null)}, ${color.label}). Vergeben mit /sa <Name> ${id}.` };
}

export async function renameAdminRank(id: number, rawName: string): Promise<Result> {
  const missing = needTable();
  if (missing) return missing;
  const r = ranks.get(id);
  if (!r) return fail(`Rang ${id} gibt es nicht.`);
  const name = cleanName(rawName);
  const err = nameError(name, id);
  if (err) return fail(err);
  await db().execute('UPDATE `admin_rank` SET `name` = ? WHERE `id` = ?', [name, id]);
  const old = r.name;
  r.name = name;
  publishNames();
  return { ok: true, text: `Rang ${id}: „${old}“ → „${name}“.` };
}

export async function setAdminRankColor(id: number, colorKey: string): Promise<Result> {
  const missing = needTable();
  if (missing) return missing;
  const r = ranks.get(id);
  if (!r) return fail(`Rang ${id} gibt es nicht.`);
  const color = colorByKey(colorKey);
  if (!color) return fail(`Farbe: ${FRACTION_COLORS.map((c) => c.key).join(', ')}.`);
  await db().execute('UPDATE `admin_rank` SET `color` = ? WHERE `id` = ?', [color.rgb, id]);
  r.color = color.rgb;
  return { ok: true, text: `Rang „${r.name}“: Farbe ${color.label}.` };
}

export async function archiveAdminRank(id: number): Promise<Result> {
  const missing = needTable();
  if (missing) return missing;
  const r = ranks.get(id);
  if (!r) return fail(`Rang ${id} gibt es nicht.`);
  if (r.builtin) return fail(`„${r.name}“ ist ein Grundrang und kann nicht archiviert werden.`);
  if (r.archived) return fail(`„${r.name}“ ist schon archiviert.`);
  // Nur ohne Träger – niemand verliert so unbemerkt seinen Rang (erst per /sa umstufen)
  const [row] = await db().query<{ n: number }>('SELECT COUNT(*) AS `n` FROM `account` WHERE `adminRankId` = ? AND `adminLevel` > 0', [id]);
  const holders = Number(row?.n ?? 0);
  if (holders > 0) return fail(`„${r.name}“ tragen noch ${holders} Account(s) – erst per /sa umstufen.`);
  await db().execute('UPDATE `admin_rank` SET `archived` = 1 WHERE `id` = ? AND `builtin` = 0', [id]);
  r.archived = true;
  return { ok: true, text: `Rang „${r.name}“ archiviert (Discord-Rolle bleibt bestehen, wird niemandem mehr gegeben).` };
}

export async function restoreAdminRank(id: number): Promise<Result> {
  const missing = needTable();
  if (missing) return missing;
  const r = ranks.get(id);
  if (!r || !r.archived) return fail(r ? `„${r.name}“ ist nicht archiviert.` : `Rang ${id} gibt es nicht.`);
  await db().execute('UPDATE `admin_rank` SET `archived` = 0 WHERE `id` = ?', [id]);
  r.archived = false;
  return { ok: true, text: `Rang „${r.name}“ wiederhergestellt.` };
}

const colorChoices = FRACTION_COLORS.map((c) => [c.key, c.label] as const);
const levelChoices = Array.from({ length: CUSTOM_LEVEL_MAX }, (_, i) => [String(i + 1), `Stufe ${i + 1} – Rechte wie ${BUILTIN_DEFAULTS[i]![1]}`] as const);
const USAGE = '/adminrang liste | anlegen <Stufe 1–7> <Farbe> <Name> | umbenennen <ID> <Name> | farbe <ID> <Farbe> | archivieren <ID> | wiederherstellen <ID>';

function rowActions(r: AdminRank): ToolAction[] {
  if (r.archived) return [{ id: `restore:${r.id}`, label: 'Wiederherstellen', command: `/adminrang wiederherstellen ${r.id}` }];
  const out: ToolAction[] = [
    { id: `rename:${r.id}`, label: 'Umbenennen', command: `/adminrang umbenennen ${r.id} {name}`, fields: [{ name: 'name', label: 'Neuer Name', type: 'text' }] },
    { id: `color:${r.id}`, label: 'Farbe', command: `/adminrang farbe ${r.id} {farbe}`, fields: [{ name: 'farbe', label: 'Farbe', type: 'choice', choices: colorChoices }] },
  ];
  if (!r.builtin)
    out.push({ id: `archive:${r.id}`, label: 'Archivieren', command: `/adminrang archivieren ${r.id}`, confirm: `Rang „${r.name}“ archivieren? Nur möglich, wenn ihn niemand trägt.`, danger: true });
  return out;
}

const label = (r: AdminRank) => `${r.id}: ${r.name} (Stufe ${r.level}${r.builtin ? ', Grundrang' : ''}${r.archived ? ', archiviert' : ''})`;

export function registerAdminRanks(): void {
  defineSettingTool({
    key: 'admin.ranks',
    category: 'Adminränge',
    label: 'Adminränge verwalten',
    hint: 'Eigener Rang = Name + Farbe auf einer Stufe 1–7 (Rechte dieser Stufe). Vergabe: /sa <Name> <Rang-ID>. Löschen gibt es nicht. Discord folgt automatisch.',
    actions: () => [
      {
        id: 'create',
        label: 'Rang anlegen',
        command: '/adminrang anlegen {stufe} {farbe} {name}',
        fields: [
          { name: 'stufe', label: 'Rechte-Stufe', type: 'choice', choices: levelChoices },
          { name: 'farbe', label: 'Farbe', type: 'choice', choices: colorChoices },
          { name: 'name', label: 'Name', type: 'text' },
        ],
      },
    ],
    rows: () => allAdminRanks().map((r) => ({ label: label(r), actions: rowActions(r) })),
  });

  command('/adminrang', async ({ p, c, check, words }) => {
    if (!can(p, ADMIN_RANK_RIGHTS.ranks)) return;
    const say = (ok: boolean, t: string) => notify(p, ok ? 'green' : 'red', HEADER, t, 15);
    const [, action = ''] = check;
    const id = tryInt(check[2]);
    try {
      let r: Result;
      if (action === 'liste') return say(true, allAdminRanks().map(label).join(' · '));
      if (action === 'anlegen') r = await createAdminRank(joinFrom(words, 4), id ?? -1, check[3] ?? '');
      else if (action === 'umbenennen' && id !== null) r = await renameAdminRank(id, joinFrom(words, 3));
      else if (action === 'farbe' && id !== null) r = await setAdminRankColor(id, check[3] ?? '');
      else if (action === 'archivieren' && id !== null) r = await archiveAdminRank(id);
      else if (action === 'wiederherstellen' && id !== null) r = await restoreAdminRank(id);
      else return say(false, USAGE);
      if (r.ok) logAdmin(p, 'Adminrang', `${c ? rpLabel(c) : (p.accountName ?? '')}: ${r.text}`);
      say(r.ok, r.text);
    } catch (e) {
      log.error('/adminrang', e);
      say(false, 'Speichern fehlgeschlagen – bitte Log prüfen.');
    }
  });
}

/** Für Tests */
export function resetAdminRanks(): void {
  tableReady = false;
  useDefaults();
}
