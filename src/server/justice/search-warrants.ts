import { characterOf, characters, type Character } from '../character/character';
import { db, type Queryable, type Row } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import type { IvPlayer } from '../core/player';
import { every } from '../core/timers';
import { tune } from '../core/tuning';
import { hasMemberRight, memberRight } from '../fraction/member-rights';
import { houseById, setHouseWarrantHooks } from '../housing/houses';
import { setStorageWarrantHooks, storageById } from '../housing/storage';
import { itemDef } from '../inventory/catalog';
import { Inv } from '../inventory/slots';
import { executorName } from '../laptop/akte';
import { setTrunk } from '../vehicles/menu';
import { allVehicles, vehicleByEntity, vehicleById, type IvVehicle } from '../vehicles/vehicle';
import { toDbDateTime } from '../../shared/datetime';
import { S_SEARCH_PENDING_HOURS, S_SEARCH_VEHICLE_RELOCK_MINUTES, searchWarrantValidMs } from './settings';
import { APP_RIGHTS } from '../laptop/app-rights';
import { DENIED, dojMail, esc, fmtDate, isDojOnDuty, isPoliceOnDuty, notifyPlayer, onlineByCharacterId } from './common';
import { logService } from '../fraction/service-log';

/**
 * DOJ-Paket – Durchsuchungsbeschlüsse für Häuser, Fahrzeuge und Lagerhallen (V068, 13.12.2026, Betreiberwunsch).
 *
 * - Beantragen: SAPD/FIB im Dienst ab `doj.searchRequestMinRank` im Laptop (App „Justiz“): Ziel (Haus-Nr.,
 *   Kennzeichen, Lagerhallen-Nr.) und Begründung. Höchstens ein offener/gültiger Beschluss je Ziel.
 * - Entscheiden: DOJ im Dienst mit Einzelrecht `approveSearch` (automatisch ab `doj.searchApproveMinRank`). Ein Antrag
 *   verfällt ohne Entscheidung nach `doj.searchPendingHours`. Genehmigt gilt er `doj.searchWarrantMinutes` (Standard 2 h).
 * - Wirkung (nur SAPD/FIB im Dienst, nur solange gültig):
 *   · Haus: abgeschlossenes Haus/Keller betreten und verlassen, Hauslager (Keller) öffnen (housing/houses.ts Hooks).
 *   · Lagerhalle: abgeschlossene Halle betreten/verlassen; das Lager drinnen ist wie im Bestand offen (housing/storage.ts).
 *   · Fahrzeug: /beschluss am Fahrzeug (3,5 m, gleiche Dimension) entriegelt es und öffnet den Kofferraum; Handschuhfach
 *     über das vorhandene Einsteigen. Nach `doj.searchVehicleRelockMinutes` wird wieder verriegelt.
 *   Beschlagnahme über die vorhandene Mechanik: Gegenstände ins eigene Inventar nehmen und wie gewohnt in der
 *   Asservatenkammer/im Fraktionslager einlagern. Jede Entnahme aus dem durchsuchten Lager wird protokolliert
 *   (hooks.itemMoved). Ohne Beschluss bleibt alles wie bisher (FIB-Brechstange usw. unverändert).
 * - Protokoll: justice_search_log (wer, wann, Betreten/Öffnen/Entnahme mit Gegenstand und Menge), Einsicht für
 *   SAPD/FIB/DOJ im Dienst. Eigentümer: Mail beim ersten Zugriff und nach Ablauf eine Aufstellung der Entnahmen.
 */
const log = createLogger('justice-search');

export type TargetKind = 'house' | 'vehicle' | 'storage';
export const TARGET_KINDS: readonly TargetKind[] = ['house', 'vehicle', 'storage'];
export const KIND_LABEL: Readonly<Record<TargetKind, string>> = { house: 'Haus', vehicle: 'Fahrzeug', storage: 'Lagerhalle' };
export const REASON_MIN = 10;
export const REASON_MAX = 1000;
export const NOTE_MAX = 500;
const VEHICLE_RANGE = 3.5;
const LIST_LIMIT = 60;
const LOG_LIMIT = 200;

export interface ActiveWarrant {
  id: number;
  kind: TargetKind;
  targetId: number;
  label: string;
  ownerId: number | null;
  validUntil: number;
  ownerNotified: boolean;
}
export type WarrantState = 'pending' | 'approved' | 'rejected' | 'expired' | 'lapsed';
export interface SearchWarrantView {
  id: number;
  kind: TargetKind;
  kindLabel: string;
  target: string;
  reason: string;
  state: WarrantState;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  note: string | null;
  validUntil: string | null;
}

const isKind = (k: string): k is TargetKind => (TARGET_KINDS as readonly string[]).includes(k);
const key = (kind: TargetKind, targetId: number) => `${kind}:${targetId}`;
const cache = new Map<string, ActiveWarrant>();

/* ---------- Gültige Beschlüsse (Speicher-Abbild für synchrone Prüfungen) ---------- */
export async function loadSearchWarrants(q: Queryable = db()): Promise<number> {
  const rows = await q.query(
    "SELECT `id`, `target_kind`, `target_id`, `target_label`, `owner_character_id`, `valid_until`, `owner_notified` FROM `justice_search_warrants` WHERE `status` = 'approved' AND `valid_until` > NOW()",
  );
  cache.clear();
  for (const r of rows) {
    const kind = String(r.target_kind);
    if (!isKind(kind)) continue;
    const until = new Date(r.valid_until as string | Date).getTime();
    if (!Number.isFinite(until)) continue;
    remember({ id: Number(r.id), kind, targetId: Number(r.target_id), label: String(r.target_label ?? ''), ownerId: r.owner_character_id != null ? Number(r.owner_character_id) : null, validUntil: until, ownerNotified: Number(r.owner_notified ?? 0) === 1 });
  }
  return cache.size;
}
function remember(w: ActiveWarrant): void {
  cache.set(key(w.kind, w.targetId), w);
}
export function activeWarrant(kind: TargetKind, targetId: number, now = Date.now()): ActiveWarrant | undefined {
  const k = key(kind, targetId);
  const w = cache.get(k);
  if (!w) return undefined;
  if (w.validUntil <= now) {
    cache.delete(k);
    return undefined;
  }
  return w;
}
/** Darf dieser Charakter mit Beschluss auf das Ziel zugreifen? (SAPD/FIB im Dienst + gültiger Beschluss) */
export function warrantAccess(c: Character | undefined, kind: TargetKind, targetId: number): ActiveWarrant | undefined {
  return isPoliceOnDuty(c) ? activeWarrant(kind, targetId) : undefined;
}

/* ---------- Rechte ---------- */
export async function canApprove(c: Character | undefined): Promise<boolean> {
  return isDojOnDuty(c) && (await hasMemberRight(c, 'approveSearch'));
}
// FRAKRECHTE 16.12.2026: Mindestrang als Recht searchRequest (Vorgabe doj.searchRequestMinRank)
export const canRequest = (c: Character | undefined): c is Character => isPoliceOnDuty(c) && memberRight(c, APP_RIGHTS.searchRequest);
export const canViewWarrants = (c: Character | undefined): c is Character => isPoliceOnDuty(c) || isDojOnDuty(c);

/* ---------- Ziel prüfen ---------- */
export interface ResolvedTarget {
  targetId: number;
  label: string;
  ownerId: number | null;
}
/** Ziel aus der Eingabe (Haus-/Lager-Nr. bzw. Kennzeichen); Fehlertext bei unbekanntem Ziel */
export async function resolveTarget(kind: TargetKind, raw: string): Promise<ResolvedTarget | string> {
  const text = raw.trim();
  if (kind === 'vehicle') {
    const plate = text.toUpperCase();
    if (!/^[A-Z0-9 -]{1,12}$/.test(plate)) return 'Bitte ein gültiges Kennzeichen angeben!';
    const [r] = await db().query('SELECT `id`, `ownerCharacterID`, `numberPlate` FROM `character_vehicles` WHERE `numberPlate` = ? LIMIT 1', [plate]);
    if (!r) return `Kein Fahrzeug mit dem Kennzeichen ${plate} gefunden!`;
    const owner = Number(r.ownerCharacterID ?? 0);
    return { targetId: Number(r.id), label: `Fahrzeug ${String(r.numberPlate ?? plate)}`, ownerId: owner > 0 ? owner : null };
  }
  if (!/^\d{1,9}$/.test(text)) return `Bitte die Nummer ${kind === 'house' ? 'des Hauses' : 'der Lagerhalle'} angeben!`;
  const id = Number(text);
  if (kind === 'house') {
    const h = houseById(id);
    if (!h) return `Haus ${id} gibt es nicht!`;
    return { targetId: id, label: `Haus ${id}`, ownerId: h.ownerCharacterId > 0 ? h.ownerCharacterId : null };
  }
  const s = storageById(id);
  if (!s) return `Lagerhalle ${id} gibt es nicht!`;
  return { targetId: id, label: `Lagerhalle ${id}`, ownerId: s.ownerCharacterId > 0 ? s.ownerCharacterId : null };
}

function fail(p: IvPlayer, text: string): string {
  notifyPlayer(p, 'red', text);
  return text;
}

/* ---------- Ansicht ---------- */
export function stateOf(r: Row, now = new Date(), pendingHours = S_SEARCH_PENDING_HOURS.get()): WarrantState {
  const status = String(r.status ?? 'pending');
  if (status === 'rejected') return 'rejected';
  if (status === 'approved') {
    const until = r.valid_until != null ? new Date(r.valid_until as string | Date) : null;
    return until && until > now ? 'approved' : 'expired';
  }
  const at = new Date(r.requested_at as string | Date);
  return at.getTime() + pendingHours * 3_600_000 > now.getTime() ? 'pending' : 'lapsed';
}
export function toWarrantView(r: Row, now = new Date()): SearchWarrantView {
  const kind = (isKind(String(r.target_kind)) ? String(r.target_kind) : 'house') as TargetKind;
  return {
    id: Number(r.id),
    kind,
    kindLabel: KIND_LABEL[kind],
    target: String(r.target_label ?? ''),
    reason: String(r.reason ?? ''),
    state: stateOf(r, now),
    requestedBy: String(r.requested_by_name ?? ''),
    requestedAt: fmtDate(r.requested_at),
    decidedBy: r.decided_by_name != null ? String(r.decided_by_name) : null,
    decidedAt: r.decided_at != null ? fmtDate(r.decided_at) : null,
    note: r.decision_note != null ? String(r.decision_note) : null,
    validUntil: r.valid_until != null ? fmtDate(r.valid_until) : null,
  };
}
export async function listWarrants(): Promise<SearchWarrantView[]> {
  const rows = await db().query(`SELECT * FROM \`justice_search_warrants\` ORDER BY \`id\` DESC LIMIT ${LIST_LIMIT}`);
  const now = new Date();
  return rows.map((r) => toWarrantView(r, now));
}
export async function warrantLog(p: IvPlayer, id: number): Promise<{ id: number; entries: Record<string, unknown>[] } | null> {
  if (!canViewWarrants(characterOf(p))) return null;
  const rows = await db().query(`SELECT * FROM \`justice_search_log\` WHERE \`warrant_id\` = ? ORDER BY \`id\` LIMIT ${LOG_LIMIT}`, [id]);
  return {
    id,
    entries: rows.map((r) => ({
      by: String(r.character_name ?? ''),
      action: String(r.action ?? ''),
      item: r.item_name != null ? String(r.item_name) : null,
      amount: r.amount != null ? Number(r.amount) : null,
      source: r.source != null ? String(r.source) : null,
      at: fmtDate(r.created_at),
    })),
  };
}

/* ---------- Beantragen / Entscheiden ---------- */
const requesting = new Set<string>();

export async function requestWarrant(p: IvPlayer, kindRaw: string, targetRaw: string, reasonRaw: string): Promise<string | null> {
  const c = characterOf(p);
  if (!canRequest(c)) return fail(p, DENIED);
  if (!isKind(kindRaw)) return fail(p, 'Bitte die Art des Ziels wählen (Haus, Fahrzeug, Lagerhalle)!');
  const kind = kindRaw;
  const reason = reasonRaw.trim();
  if (reason.length < REASON_MIN) return fail(p, `Bitte eine Begründung angeben (mindestens ${REASON_MIN} Zeichen)!`);
  if (reason.length > REASON_MAX) return fail(p, `Die Begründung darf höchstens ${REASON_MAX} Zeichen lang sein!`);
  const target = await resolveTarget(kind, targetRaw);
  if (typeof target === 'string') return fail(p, target);
  const k = key(kind, target.targetId);
  if (requesting.has(k)) return fail(p, 'Für dieses Ziel wird gerade ein Antrag gestellt!');
  requesting.add(k);
  try {
    const open = await db().query(
      "SELECT `id`, `status` FROM `justice_search_warrants` WHERE `target_kind` = ? AND `target_id` = ? AND ((`status` = 'pending' AND `requested_at` > NOW() - INTERVAL ? HOUR) OR (`status` = 'approved' AND `valid_until` > NOW())) LIMIT 1",
      [kind, target.targetId, S_SEARCH_PENDING_HOURS.get()],
    );
    if (open.length > 0) {
      const o = open[0]!;
      return fail(p, `Für ${target.label} gibt es bereits ${String(o.status) === 'approved' ? 'einen gültigen Beschluss' : 'einen offenen Antrag'} (#${Number(o.id)})!`);
    }
    const by = executorName(c);
    const ins = await db().execute(
      "INSERT INTO `justice_search_warrants` (`target_kind`, `target_id`, `target_label`, `owner_character_id`, `reason`, `status`, `requested_by_character_id`, `requested_by_name`, `requested_fraction_id`) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)",
      [kind, target.targetId, target.label, target.ownerId, reason, c.characterId, by, c.fractionId],
    );
    const id = ins.insertId;
    log.info(`Durchsuchungsbeschluss #${id} beantragt: ${target.label} von ${c.fullName} (${c.characterId}): ${reason}`);
    logService(c, 'search_warrant_request', `#${id}`, target.label); // LAPSTAFF 14.12.2026: Dienstprotokoll (ohne Begründung)
    notifyPlayer(p, 'green', `Antrag #${id} (${target.label}) gestellt – das GOV entscheidet.`);
    for (const o of characters.values()) {
      if (o === c || !isDojOnDuty(o) || !memberRight(o, 'approveSearch')) continue;
      notifyPlayer(o.player, 'darkred', `Neuer Antrag auf Durchsuchungsbeschluss #${id} (${target.label}). Entscheidung im Laptop unter „Justiz“.`, 20);
    }
    return null;
  } finally {
    requesting.delete(k);
  }
}

const deciding = new Set<number>();

export async function decideWarrant(p: IvPlayer, id: number, approve: boolean, noteRaw: string, now = new Date()): Promise<string | null> {
  const c = characterOf(p);
  if (!c || !(await canApprove(c))) return fail(p, DENIED);
  const note = noteRaw.trim().slice(0, NOTE_MAX);
  if (!approve && note.length < 3) return fail(p, 'Bitte die Ablehnung kurz begründen!');
  if (deciding.has(id)) return null;
  deciding.add(id);
  try {
    const [row] = await db().query('SELECT * FROM `justice_search_warrants` WHERE `id` = ? LIMIT 1', [id]);
    if (!row || stateOf(row, now) !== 'pending') return fail(p, 'Dieser Antrag ist nicht mehr offen!');
    const by = executorName(c);
    const until = approve ? new Date(now.getTime() + searchWarrantValidMs()) : null;
    const res = await db().execute(
      "UPDATE `justice_search_warrants` SET `status` = ?, `decided_by_character_id` = ?, `decided_by_name` = ?, `decided_at` = ?, `decision_note` = ?, `valid_until` = ? WHERE `id` = ? AND `status` = 'pending'",
      [approve ? 'approved' : 'rejected', c.characterId, by, toDbDateTime(now), note || null, until ? toDbDateTime(until) : null, id],
    );
    if (res.affectedRows === 0) return fail(p, 'Dieser Antrag ist nicht mehr offen!');
    const kind = String(row.target_kind) as TargetKind;
    const label = String(row.target_label ?? '');
    if (approve && until && isKind(kind)) {
      remember({ id, kind, targetId: Number(row.target_id), label, ownerId: row.owner_character_id != null ? Number(row.owner_character_id) : null, validUntil: until.getTime(), ownerNotified: false });
    }
    log.info(`Durchsuchungsbeschluss #${id} (${label}) ${approve ? `genehmigt bis ${toDbDateTime(until!)}` : 'abgelehnt'} von ${c.fullName} (${c.characterId})${note ? `: ${note}` : ''}`);
    logService(c, 'search_warrant_decide', `#${id} ${approve ? 'genehmigt' : 'abgelehnt'}`, label); // LAPSTAFF 14.12.2026: Dienstprotokoll
    notifyPlayer(p, 'green', `Antrag #${id} (${label}) ${approve ? `genehmigt – gültig bis ${fmtDate(until)}` : 'abgelehnt'}.`);
    const requester = onlineByCharacterId(Number(row.requested_by_character_id));
    if (requester) {
      notifyPlayer(
        requester.player,
        approve ? 'green' : 'red',
        approve
          ? `Durchsuchungsbeschluss #${id} (${label}) genehmigt – gültig bis ${fmtDate(until)}.${kind === 'vehicle' ? ' Am Fahrzeug: /beschluss' : ''}`
          : `Antrag #${id} (${label}) abgelehnt${note ? `: ${note}` : ''}.`,
        20,
      );
    }
    return null;
  } finally {
    deciding.delete(id);
  }
}

/* ---------- Protokoll und Eigentümer-Mails ---------- */
async function logAction(w: ActiveWarrant, c: Character, action: 'enter' | 'open' | 'seize', source: string, itemId?: number, amount?: number): Promise<void> {
  const itemName = itemId !== undefined ? (itemDef(itemId)?.name ?? `Item ${itemId}`) : null;
  await db().execute(
    'INSERT INTO `justice_search_log` (`warrant_id`, `character_id`, `character_name`, `action`, `item_id`, `item_name`, `amount`, `source`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [w.id, c.characterId, executorName(c), action, itemId ?? null, itemName, amount ?? null, source],
  );
  log.info(`Beschluss #${w.id} (${w.label}): ${c.fullName} (${c.characterId}) ${action}${itemName ? ` ${amount}x ${itemName}` : ''} [${source}]`);
}

/** Eigentümer beim ersten Zugriff informieren (einmal je Beschluss, atomar über owner_notified) */
async function notifyOwnerOnce(w: ActiveWarrant, c: Character): Promise<void> {
  if (w.ownerNotified || w.ownerId === null) return;
  w.ownerNotified = true;
  const res = await db().execute('UPDATE `justice_search_warrants` SET `owner_notified` = 1 WHERE `id` = ? AND `owner_notified` = 0', [w.id]);
  if (res.affectedRows === 0) return;
  const authority = c.fractionId === 3 ? 'Federal Investigation Bureau' : 'San Andreas Police Department';
  await dojMail(w.ownerId, `Durchsuchung – ${w.label}`, [
    `aufgrund des richterlichen Durchsuchungsbeschlusses #${w.id} wird ${esc(w.label)} durch das ${authority} durchsucht.`,
    `<strong>Gültig bis:</strong> ${fmtDate(new Date(w.validUntil))}`,
    'Nach Ablauf des Beschlusses erhalten Sie eine Aufstellung aller beschlagnahmten Gegenstände.',
  ]);
  const owner = onlineByCharacterId(w.ownerId);
  if (owner) notifyPlayer(owner.player, 'darkred', `${w.label} wird gerade mit richterlichem Beschluss durchsucht.`, 20);
}

function recordAccess(w: ActiveWarrant | undefined, c: Character, action: 'enter' | 'open' | 'seize', source: string, itemId?: number, amount?: number): void {
  if (!w) return;
  void logAction(w, c, action, source, itemId, amount).catch((e) => log.error(`Protokoll Beschluss #${w.id}`, e));
  // LAPSTAFF 14.12.2026: Beschlagnahmen ins Dienstprotokoll (Betreten/Öffnen nur im Beschluss-Protokoll)
  if (action === 'seize') logService(c, 'seize_item', `${amount ?? ''}x ${itemId !== undefined ? (itemDef(itemId)?.name ?? `Item ${itemId}`) : ''} (${source})`, `Beschluss #${w.id} ${w.label}`);
  void notifyOwnerOnce(w, c).catch((e) => log.error(`Eigentümer-Mail Beschluss #${w.id}`, e));
}

/** hooks.itemMoved: Entnahme aus einem durchsuchten Lager protokollieren */
export function onItemMoved(p: IvPlayer, oldInv: number, _newInv: number, itemId: number, amount: number, typeId: number): void {
  const c = characterOf(p);
  if (!isPoliceOnDuty(c)) return;
  let w: ActiveWarrant | undefined;
  let source = '';
  if (oldInv === Inv.House) {
    w = warrantAccess(c, 'house', c.inHouseId);
    source = 'Hauslager';
  } else if (oldInv === Inv.Storage) {
    w = warrantAccess(c, 'storage', c.inStorageId);
    source = 'Lagerhalle';
  } else if (oldInv === Inv.Trunk) {
    w = warrantAccess(c, 'vehicle', typeId);
    source = 'Kofferraum';
  } else if (oldInv === Inv.GloveBox) {
    const ent = GetVehiclePedIsIn(p.ped, false);
    const v = ent ? vehicleByEntity(ent) : undefined;
    if (v) w = warrantAccess(c, 'vehicle', v.id);
    source = 'Handschuhfach';
  }
  recordAccess(w, c, 'seize', source, itemId, amount);
}

/** Nach Ablauf: Aufstellung an den Eigentümer (nur wenn tatsächlich durchsucht wurde) */
export async function sendDueSummaries(): Promise<number> {
  const rows = await db().query(
    "SELECT `id`, `target_label`, `owner_character_id`, `owner_notified` FROM `justice_search_warrants` WHERE `status` = 'approved' AND `summary_sent` = 0 AND `valid_until` <= NOW() ORDER BY `id` LIMIT 50",
  );
  let sent = 0;
  for (const r of rows) {
    const id = Number(r.id);
    const res = await db().execute('UPDATE `justice_search_warrants` SET `summary_sent` = 1 WHERE `id` = ? AND `summary_sent` = 0', [id]);
    if (res.affectedRows === 0) continue;
    for (const [k, w] of cache) if (w.id === id) cache.delete(k);
    const ownerId = r.owner_character_id != null ? Number(r.owner_character_id) : 0;
    if (ownerId <= 0 || Number(r.owner_notified ?? 0) !== 1) continue;
    const items = await db().query("SELECT `item_name`, SUM(`amount`) AS `total` FROM `justice_search_log` WHERE `warrant_id` = ? AND `action` = 'seize' GROUP BY `item_name` ORDER BY `item_name`", [id]);
    const label = String(r.target_label ?? '');
    const list = items.length ? `<ul>${items.map((x) => `<li>${Number(x.total)}x ${esc(String(x.item_name ?? ''))}</li>`).join('')}</ul>` : '<p>Es wurden keine Gegenstände beschlagnahmt.</p>';
    await dojMail(ownerId, `Durchsuchung abgeschlossen – ${label}`, [`der Durchsuchungsbeschluss #${id} für ${esc(label)} ist abgelaufen. Beschlagnahmt wurden:`, list]).catch((e) =>
      log.error(`Abschlussmail Beschluss #${id}`, e),
    );
    sent++;
  }
  return sent;
}

/* ---------- Fahrzeug: /beschluss ---------- */
function nearestVehicle(p: IvPlayer): IvVehicle | undefined {
  let best: IvVehicle | undefined;
  let bestDist = Infinity;
  for (const v of allVehicles()) {
    if (!v.exists() || GetEntityRoutingBucket(v.entity) !== p.dimension) continue;
    const d = p.distanceTo(v.position());
    if (d <= VEHICLE_RANGE && d < bestDist) {
      best = v;
      bestDist = d;
    }
  }
  return best;
}
const relockTimers = new Map<number, ReturnType<typeof setTimeout>>();

export function openVehicleWithWarrant(p: IvPlayer): string | null {
  const c = characterOf(p);
  if (!isPoliceOnDuty(c)) return fail(p, DENIED);
  if (GetVehiclePedIsIn(p.ped, false) !== 0) return fail(p, 'Steig zuerst aus!');
  const v = nearestVehicle(p);
  if (!v) return fail(p, 'Kein Fahrzeug in der Nähe!');
  const w = warrantAccess(c, 'vehicle', v.id);
  if (!w) return fail(p, `Für ${v.plate || 'dieses Fahrzeug'} liegt kein gültiger Durchsuchungsbeschluss vor.`);
  v.setLocked(false, false);
  setTrunk(v, true);
  recordAccess(w, c, 'open', 'Fahrzeug');
  notifyPlayer(p, 'green', `Beschluss #${w.id}: ${w.label} entriegelt, Kofferraum offen. Entnahmen werden protokolliert.`);
  const minutes = S_SEARCH_VEHICLE_RELOCK_MINUTES.get();
  const old = relockTimers.get(v.id);
  if (old) clearTimeout(old);
  if (minutes > 0) {
    relockTimers.set(
      v.id,
      setTimeout(() => {
        relockTimers.delete(v.id);
        const cur = vehicleById(v.id);
        if (!cur?.exists()) return;
        setTrunk(cur, false);
        cur.setLocked(true, false);
      }, minutes * 60_000),
    );
  }
  return null;
}

/* ---------- Anmeldung ---------- */
export function registerSearchWarrantHooks(): void {
  setHouseWarrantHooks({
    can: (c, houseId) => !!warrantAccess(c, 'house', houseId),
    entered: (c, houseId, basement) => recordAccess(warrantAccess(c, 'house', houseId), c, 'enter', basement ? 'Keller' : 'Haus'),
  });
  setStorageWarrantHooks({
    can: (c, storageId) => !!warrantAccess(c, 'storage', storageId),
    entered: (c, storageId) => recordAccess(warrantAccess(c, 'storage', storageId), c, 'enter', 'Lagerhalle'),
  });
  hooks.itemMoved.add('justice-search', onItemMoved);
  every('justice-search-summaries', tune('Durchsuchungsbeschlüsse: Ablaufprüfung (ms)', 60_000, 15_000), async () => {
    await sendDueSummaries();
  });
}

/** Für Tests */
export function resetSearchWarrants(): void {
  cache.clear();
  requesting.clear();
  deciding.clear();
  for (const t of relockTimers.values()) clearTimeout(t);
  relockTimers.clear();
}
