import { actorOfPlayer, canActor, logActor, type AdminActor } from './actor';
import { defineSettingTool, type ToolAction } from './settings-tools';
import { rpLabel } from '../character/lookup';
import { command, joinFrom, tryInt } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { setBuiltinRankNames } from '../core/permissions';
import type { IvPlayer } from '../core/player';
import { can, defineRights, MAX_RANK } from '../core/rights';
import {
  compatLevel,
  isLadderRank,
  ladderName,
  ladderRanks,
  OWNER_ID,
  rankAtStage,
  rankIdFor,
  resetLadder,
  setLadder,
  stageOf,
  TEAM_THRESHOLD_ID,
  type LadderRank,
} from '../core/admin-ladder';
import { colorByKey, FRACTION_COLORS } from '../../shared/fraction-colors';
import { cleanFractionName as cleanName, nameFormatError } from '../../shared/fraction-manage-rules';

/**
 * ADMINRANG/ADMINLEITER 17.12.2026 (Betreiber: Adminränge per /settings bzw. ACP anlegen/bearbeiten, neuer Rang → Rolle in
 * Team- und Haupt-Discord; „neue Adminränge eigene Stufen bekommen und man auswählen kann wo sie zwischen gepackt werden …
 * die Ränge die hoch gehen verschieben sich um eine Stufe hoch und die Rechtkopplung soll das mitmachen“; Löschen darf
 * nicht funktionieren).
 *
 * Modell (ADR-047, core/admin-ladder.ts): Rangleiter aus festen Rang-IDs mit Stufen (Position). Ein neuer Rang wird
 * „über Rang X“ eingefügt; alle darüber rücken eine Stufe hoch. Rechte und Accounts zeigen auf Rang-IDs und wandern mit.
 * - Grundränge (ID 2–8): umbenennen und Farbe ja, archivieren nie. Projektleiter bleibt oben und einmalig.
 * - Eigene Ränge: einfügen, umbenennen, Farbe, archivieren nur ohne Träger und ohne Rechte, die auf ihn zeigen,
 *   wiederherstellen (mit Platz in der Leiter). Gelöscht wird nie etwas.
 * - Vergabe: /sa <Ziel> <Stufe> (gleiche Schutzregeln wie bisher, über die Stufe geprüft).
 * - Verwalten nur Projektleitung (`admin.ranks`).
 */
const log = createLogger('admin-ranks');
const HEADER = 'Adminränge';

export const ADMIN_RANK_RIGHTS = defineRights('Team', {
  ranks: { key: 'admin.ranks', label: '/adminrang – Adminränge einfügen, umbenennen, Farbe, archivieren', minRank: MAX_RANK },
});

export interface AdminRank {
  id: number;
  name: string;
  color: number | null;
  builtin: boolean;
  archived: boolean;
  position: number | null;
  /** Vergleichs-Level (für eigene Ränge ohne Position aus V120: Platz über diesem Grundrang) */
  level?: number;
}

const ranks = new Map<number, AdminRank>();
let tableReady = false;

export const adminRankById = (id: number): AdminRank | undefined => ranks.get(id);
export const archivedAdminRanks = (): AdminRank[] => [...ranks.values()].filter((r) => r.archived && r.id !== TEAM_THRESHOLD_ID);

function publish(): void {
  setBuiltinRankNames(new Map([...ranks.values()].filter((r) => r.builtin && r.id !== TEAM_THRESHOLD_ID).map((r) => [r.id, r.name])));
}

/** Leiter aus den geladenen Rängen bauen: aktive (ohne ID 1) nach Position; Projektleiter immer oben */
export function buildLadder(list: readonly AdminRank[]): LadderRank[] {
  const active = list.filter((r) => !r.archived && r.id !== TEAM_THRESHOLD_ID && r.id !== OWNER_ID);
  // ohne Position (eigene Ränge aus V120): direkt über dem Grundrang ihres Levels
  const builtinPos = new Map(active.filter((r) => r.builtin && r.position !== null).map((r) => [r.id, r.position!]));
  const key = (r: AdminRank) => r.position ?? (builtinPos.get(r.level ?? 0) ?? 0) + 0.5;
  active.sort((a, b) => key(a) - key(b) || a.id - b.id);
  const owner = list.find((r) => r.id === OWNER_ID);
  return [...active, { id: OWNER_ID, name: owner?.name ?? 'Projektleiter', builtin: true } as AdminRank].map((r) => ({ id: r.id, name: r.name, builtin: r.builtin }));
}

export async function loadAdminRanks(q: Queryable): Promise<number> {
  let rows: Record<string, unknown>[];
  try {
    rows = await q.query<Record<string, unknown>>('SELECT `id`, `name`, `level`, `color`, `builtin`, `archived`, `position` FROM `admin_rank`');
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code !== 'ER_NO_SUCH_TABLE' && code !== 'ER_BAD_FIELD_ERROR') throw e;
    ranks.clear();
    tableReady = false;
    resetLadder();
    return 0;
  }
  ranks.clear();
  for (const r of rows) {
    const rank: AdminRank = {
      id: Number(r.id),
      name: String(r.name ?? ''),
      color: r.color == null ? null : Number(r.color),
      builtin: Number(r.builtin) === 1,
      archived: Number(r.archived) === 1,
      position: r.position == null ? null : Number(r.position),
      level: Number(r.level) || 0,
    };
    if (rank.name) ranks.set(rank.id, rank);
  }
  if (!setLadder(buildLadder([...ranks.values()]))) {
    log.error('Rangleiter ungültig – Grundränge gelten');
    resetLadder();
  } else await normalizePositions(q);
  tableReady = true;
  publish();
  return ladderRanks().length;
}

/** Positionen in der DB dicht 1…n wie die Leiter (selbstheilend, z. B. nach V120-Rängen ohne Position) */
async function normalizePositions(q: Queryable): Promise<void> {
  for (const [i, r] of ladderRanks().entries()) {
    const rank = ranks.get(r.id);
    if (!rank || rank.position === i + 1) continue;
    await q.execute('UPDATE `admin_rank` SET `position` = ? WHERE `id` = ?', [i + 1, r.id]);
    rank.position = i + 1;
  }
}

/** Rangname zur Anzeige (eigener Rang oder Grundrang des Levels) */
export function adminRankName(level: number, rankId: number | null | undefined): string {
  const id = rankIdFor(level, rankId);
  return (id && ladderName(id)) || 'Spieler';
}
export const playerRankId = (p: IvPlayer): number | null => Number(p.data.get('adminRankId')) || null;

/** Beim Login: eigener Rang des Accounts (ohne V120 → keiner) */
export async function loadPlayerRankId(q: Queryable, p: IvPlayer): Promise<void> {
  if (p.accountId === null) return;
  const rows = await q.query<{ adminRankId: number | null }>('SELECT `adminRankId` FROM `account` WHERE `id` = ?', [p.accountId]).catch(() => []);
  p.data.set('adminRankId', Number(rows[0]?.adminRankId) || null);
}

/** /sa: Stufe 0 = kein Rang, sonst Rang dieser Stufe. Ergebnis: Vergleichs-Level, Rang-ID (NULL bei Grundrang), Stufe */
export function resolveStageArg(stage: number): { level: number; rankId: number | null; stage: number } | { error: string } {
  if (stage === 0) return { level: 0, rankId: null, stage: 0 };
  const r = rankAtStage(stage);
  if (!r || stage < 0) return { error: `Ungültige Stufe (0–${ladderRanks().length}, siehe /adminrang liste).` };
  return { level: compatLevel(r.id), rankId: r.builtin ? null : r.id, stage };
}

type Result = { ok: true; text: string } | { ok: false; text: string };
const fail = (text: string): Result => ({ ok: false, text });
const needTable = (): Result | null => (tableReady ? null : fail('Die Rang-Tabelle fehlt noch (Server-Neustart mit V120/V121 nötig).'));

function nameError(name: string, exceptId = 0): string | null {
  const f = nameFormatError(name);
  if (f) return f;
  const taken = [...ranks.values()].find((r) => r.id !== exceptId && r.name.toLowerCase() === name.toLowerCase());
  return taken ? `Den Namen hat schon ${taken.archived ? 'ein archivierter Rang' : `Rang „${taken.name}“`}.` : null;
}

/** Platz „über Rang X“ prüfen: X muss in der Leiter stehen und darf nicht der Projektleiter sein. Neue Stufe = Stufe(X)+1 */
function slotAbove(aboveId: number): number | string {
  if (!isLadderRank(aboveId)) return 'Unbekannter Rang für den Platz (siehe /adminrang liste).';
  if (aboveId === OWNER_ID) return 'Über dem Projektleiter kann kein Rang stehen.';
  return stageOf(aboveId) + 1;
}

/** Positionen ab `stage` um eins hoch (Platz schaffen) und Rang dort einsetzen – in einer Transaktion */
async function placeAt(tx: Queryable, stage: number): Promise<void> {
  await tx.execute('UPDATE `admin_rank` SET `position` = `position` + 1 WHERE `archived` = 0 AND `position` >= ?', [stage]);
}

export async function createAdminRank(rawName: string, aboveId: number, colorKey: string): Promise<Result> {
  const missing = needTable();
  if (missing) return missing;
  const stage = slotAbove(aboveId);
  if (typeof stage === 'string') return fail(stage);
  const color = colorByKey(colorKey);
  if (!color) return fail(`Farbe: ${FRACTION_COLORS.map((c) => c.key).join(', ')}.`);
  const name = cleanName(rawName);
  const err = nameError(name);
  if (err) return fail(err);
  const level = compatLevel(aboveId);
  await db().transaction(async (tx) => {
    await placeAt(tx, stage);
    await tx.execute('INSERT INTO `admin_rank` (`name`, `level`, `color`, `builtin`, `archived`, `position`) VALUES (?, ?, ?, 0, 0, ?)', [name, level, color.rgb, stage]);
  });
  await loadAdminRanks(db());
  return { ok: true, text: `Rang „${name}“ auf Stufe ${stage} eingefügt (über ${ladderName(aboveId)}); alle darüber eine Stufe höher, Rechte wandern mit. Vergabe: /sa <Name> ${stage}.` };
}

export async function renameAdminRank(id: number, rawName: string): Promise<Result> {
  const missing = needTable();
  if (missing) return missing;
  const r = ranks.get(id);
  if (!r || id === TEAM_THRESHOLD_ID) return fail(`Rang ${id} gibt es nicht.`);
  const name = cleanName(rawName);
  const err = nameError(name, id);
  if (err) return fail(err);
  await db().execute('UPDATE `admin_rank` SET `name` = ? WHERE `id` = ?', [name, id]);
  const old = r.name;
  await loadAdminRanks(db());
  return { ok: true, text: `Rang „${old}“ heißt jetzt „${name}“.` };
}

export async function setAdminRankColor(id: number, colorKey: string): Promise<Result> {
  const missing = needTable();
  if (missing) return missing;
  const r = ranks.get(id);
  if (!r || id === TEAM_THRESHOLD_ID) return fail(`Rang ${id} gibt es nicht.`);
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
  if (!r || id === TEAM_THRESHOLD_ID) return fail(`Rang ${id} gibt es nicht.`);
  if (r.builtin) return fail(`„${r.name}“ ist ein Grundrang und kann nicht archiviert werden.`);
  if (r.archived) return fail(`„${r.name}“ ist schon archiviert.`);
  // Nur ohne Träger und ohne Rechte, die auf ihn zeigen – niemand verliert unbemerkt Rang oder Rechte
  const [holders] = await db().query<{ n: number }>('SELECT COUNT(*) AS `n` FROM `account` WHERE `adminRankId` = ? AND `adminLevel` > 0', [id]);
  if (Number(holders?.n ?? 0) > 0) return fail(`„${r.name}“ tragen noch ${Number(holders!.n)} Account(s) – erst per /sa umstufen.`);
  const [rights] = await db().query<{ n: number }>('SELECT COUNT(*) AS `n` FROM `admin_right_min_rank` WHERE `min_rank` = ?', [id]);
  if (Number(rights?.n ?? 0) > 0) return fail(`An „${r.name}“ hängen noch ${Number(rights!.n)} Recht(e) – im Rechte-Panel (/rechte) erst umstellen.`);
  const stage = stageOf(id);
  await db().transaction(async (tx) => {
    await tx.execute('UPDATE `admin_rank` SET `archived` = 1, `position` = NULL WHERE `id` = ? AND `builtin` = 0', [id]);
    await tx.execute('UPDATE `admin_rank` SET `position` = `position` - 1 WHERE `archived` = 0 AND `position` > ?', [stage]);
  });
  await loadAdminRanks(db());
  return { ok: true, text: `Rang „${r.name}“ archiviert; die Ränge darüber rücken eine Stufe herunter. Die Discord-Rolle bleibt bestehen.` };
}

export async function restoreAdminRank(id: number, aboveId: number): Promise<Result> {
  const missing = needTable();
  if (missing) return missing;
  const r = ranks.get(id);
  if (!r || !r.archived || id === TEAM_THRESHOLD_ID) return fail(r && !r.archived ? `„${r.name}“ ist nicht archiviert.` : `Rang ${id} gibt es nicht.`);
  const stage = slotAbove(aboveId);
  if (typeof stage === 'string') return fail(stage);
  const err = nameError(r.name, id);
  if (err) return fail(`${err} Bitte zuerst umbenennen.`);
  await db().transaction(async (tx) => {
    await placeAt(tx, stage);
    await tx.execute('UPDATE `admin_rank` SET `archived` = 0, `position` = ?, `level` = ? WHERE `id` = ?', [stage, compatLevel(aboveId), id]);
  });
  await loadAdminRanks(db());
  return { ok: true, text: `Rang „${r.name}“ wiederhergestellt auf Stufe ${stage}.` };
}

const colorChoices = FRACTION_COLORS.map((c) => [c.key, c.label] as const);
/** Plätze für „einfügen über“: alle Ränge außer dem Projektleiter */
const slotChoices = () =>
  ladderRanks()
    .filter((r) => r.id !== OWNER_ID)
    .map((r) => [String(r.id), `über ${r.name} (Stufe ${stageOf(r.id)})`] as const);
const USAGE = '/adminrang liste | einfuegen <über Rang-ID> <Farbe> <Name> | umbenennen <ID> <Name> | farbe <ID> <Farbe> | archivieren <ID> | wiederherstellen <ID> <über Rang-ID>';

function rowActions(r: LadderRank | AdminRank, archived: boolean): ToolAction[] {
  if (archived)
    return [
      {
        id: `restore:${r.id}`,
        label: 'Wiederherstellen',
        command: `/adminrang wiederherstellen ${r.id} {platz}`,
        fields: [{ name: 'platz', label: 'Einfügen', type: 'choice', choices: slotChoices() }],
      },
    ];
  const out: ToolAction[] = [
    { id: `rename:${r.id}`, label: 'Umbenennen', command: `/adminrang umbenennen ${r.id} {name}`, fields: [{ name: 'name', label: 'Neuer Name', type: 'text' }] },
    { id: `color:${r.id}`, label: 'Farbe', command: `/adminrang farbe ${r.id} {farbe}`, fields: [{ name: 'farbe', label: 'Farbe', type: 'choice', choices: colorChoices }] },
  ];
  if (!r.builtin)
    out.push({
      id: `archive:${r.id}`,
      label: 'Archivieren',
      command: `/adminrang archivieren ${r.id}`,
      confirm: `Rang „${r.name}“ archivieren? Nur möglich, wenn ihn niemand trägt und kein Recht an ihm hängt. Die Ränge darüber rücken eine Stufe herunter.`,
      danger: true,
    });
  return out;
}

const ladderLabel = (r: LadderRank) => `Stufe ${stageOf(r.id)}: ${r.name}${r.builtin ? '' : ' (eigener Rang)'}`;
const listText = () =>
  [...ladderRanks()].reverse().map((r) => `${stageOf(r.id)} ${r.name} [ID ${r.id}]`).join(' · ') +
  (archivedAdminRanks().length ? ` · archiviert: ${archivedAdminRanks().map((r) => `${r.name} [ID ${r.id}]`).join(', ')}` : '');

export function registerAdminRanks(): void {
  defineSettingTool({
    key: 'admin.ranks',
    category: 'Adminränge',
    run: (a, words) => adminRankCommand(a, words, `${a.name} (ACP)`),
    label: 'Adminränge verwalten',
    hint: 'Neuer Rang wird „über“ einem Rang eingefügt; alle darüber rücken eine Stufe hoch, Rechte wandern mit. Vergabe: /sa <Name> <Stufe>. Löschen gibt es nicht. Gamedesigner ist ein Zusatzrang (/rechte). Discord folgt automatisch.',
    actions: () => [
      {
        id: 'create',
        label: 'Rang einfügen',
        command: '/adminrang einfuegen {platz} {farbe} {name}',
        fields: [
          { name: 'platz', label: 'Einfügen', type: 'choice', choices: slotChoices() },
          { name: 'farbe', label: 'Farbe', type: 'choice', choices: colorChoices },
          { name: 'name', label: 'Name', type: 'text' },
        ],
      },
    ],
    rows: () => [
      ...[...ladderRanks()].reverse().map((r) => ({ label: ladderLabel(r), actions: rowActions(r, false) })),
      ...archivedAdminRanks().map((r) => ({ label: `${r.name} (archiviert)`, actions: rowActions(r, true) })),
    ],
  });

  command('/adminrang', async ({ p, c, words }) => {
    if (!can(p, ADMIN_RANK_RIGHTS.ranks)) return;
    const r = await adminRankCommand(actorOfPlayer(p), words, c ? rpLabel(c) : (p.accountName ?? ''));
    notify(p, r.ok ? 'green' : 'red', HEADER, r.text, 15);
  });
}

/** /adminrang für Spieler und Web-ACP: gleiche Prüfung, gleiche Logik, gleiches Admin-Log */
export async function adminRankCommand(a: AdminActor, words: string[], label: string): Promise<{ ok: boolean; text: string }> {
  if (!canActor(a, ADMIN_RANK_RIGHTS.ranks)) return { ok: false, text: 'Dazu fehlt dir das Recht.' };
  const check = words.map((w) => w.toLowerCase());
  const [, action = ''] = check;
  const id = tryInt(check[2]);
  try {
    let r: Result;
    if (action === 'liste') return { ok: true, text: listText() };
    if ((action === 'einfuegen' || action === 'einfügen') && id !== null) r = await createAdminRank(joinFrom(words, 4), id, check[3] ?? '');
    else if (action === 'umbenennen' && id !== null) r = await renameAdminRank(id, joinFrom(words, 3));
    else if (action === 'farbe' && id !== null) r = await setAdminRankColor(id, check[3] ?? '');
    else if (action === 'archivieren' && id !== null) r = await archiveAdminRank(id);
    else if (action === 'wiederherstellen' && id !== null) r = await restoreAdminRank(id, tryInt(check[3]) ?? -1);
    else return { ok: false, text: USAGE };
    if (r.ok) logActor(a, 'Adminrang', `${label}: ${r.text}`);
    return { ok: r.ok, text: r.text };
  } catch (e) {
    log.error('/adminrang', e);
    return { ok: false, text: 'Speichern fehlgeschlagen – bitte Log prüfen.' };
  }
}

/** Für Tests */
export function resetAdminRanks(): void {
  ranks.clear();
  tableReady = false;
  resetLadder();
}
