import { characters, type Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { isConnected, players, type IvPlayer } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { weaponName } from '../inventory/ammo-evidence';
import { setSupportContextHook, setSupportContextLoader } from '../laptop/tickets';
import { vehicleByEntity } from '../vehicles/vehicle';
import { formatGermanDateTime } from '../../shared/datetime';
import { roundMoney } from '../../shared/math';
import { arg, cleanText } from '../../shared/validation';
import { clientErrorStore } from './client-errors';
import { lastDeathOf } from './last-death';

/**
 * OPS 3 – Support-Kontext (Betreiberwunsch 13.12.2026, docs/specs/OPS-betrieb.md).
 *
 * Beim Erstellen eines Tickets per /support (und bei jeder weiteren /support-Nachricht an ein offenes Ticket) hält der
 * Server den Zustand des Spielers fest und speichert ihn in `support_ticket_context` (V066, eine Zeile je Ticket, die
 * jeweils letzte Anfrage gewinnt). Das Team sieht ihn in der Ticketansicht des Support-Laptops (SUPPORT.vue):
 * Position, Dimension, Gebiet/Straße, Fahrzeug, Gesundheit/Weste, tot, Bargeld/Bank, letzte Todesursache, letzte
 * Client-/UI-Fehler (OPS 1), Uhrzeit und Spieler in der Nähe (Charaktername, Account, Abstand – nur gleiche Dimension).
 *
 * Alle Werte kommen vom Server. Einzige Ausnahme: Gebiets- und Straßenname fragt der Server einmalig beim Client ab
 * (ops_supportLocation, Antwort nur mit Erwartung innerhalb LOCATION_TIMEOUT_MS, bereinigt und gekürzt) – sie dienen
 * nur der Orientierung, die Koordinaten bleiben maßgeblich; die Oberfläche kennzeichnet sie „laut Client“.
 */
const log = createLogger('support-context');

export const LOCATION_TIMEOUT_MS = 10_000;
export const NEARBY_MAX = 15;
/** Länge der gespeicherten JSON-Zeile (Spalte TEXT; reicht für alle Felder samt 15 Spielern und 5 Fehlern) */
export const CONTEXT_MAX_LENGTH = 8_000;

const CATEGORY = 'Betrieb';
const S_ENABLED = defineSetting({ key: 'ops.supportContext', label: 'Support-Kontext an Tickets anhängen', category: CATEGORY, type: 'bool', default: true });
const S_RADIUS = defineSetting({ key: 'ops.supportNearbyRadius', label: 'Support-Kontext: Spieler in der Nähe im Umkreis (m)', category: CATEGORY, type: 'int', default: 35, min: 5, max: 300 });

export interface SupportContext {
  at: string;
  position: { x: number; y: number; z: number };
  dimension: number;
  location: { zone: string; street: string } | null;
  vehicle: { name: string; plate: string; id: number | null; driver: boolean } | null;
  health: number;
  armor: number;
  dead: boolean;
  moneyHand: number;
  moneyBank: number;
  lastDeath: { at: string; cause: string; killer: string } | null;
  errors: { at: string; source: string; message: string; window: string; count: number }[];
  nearby: { name: string; account: string; distance: number }[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const nameOf = (c: Character) => `${c.firstname} ${c.lastname}`;

function vehicleOf(p: IvPlayer): SupportContext['vehicle'] {
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (!ent) return null;
  const v = vehicleByEntity(ent);
  const driver = GetPedInVehicleSeat(ent, -1) === p.ped;
  if (v) return { name: v.displayName, plate: v.plate, id: v.id, driver };
  return { name: `Modell ${GetEntityModel(ent) >>> 0}`, plate: String(GetVehicleNumberPlateText(ent) ?? '').trim(), id: null, driver };
}

/** Zustand des Spielers zum jetzigen Zeitpunkt (ohne Gebiet/Straße – die kommen vom Client nach) */
export function buildSupportContext(p: IvPlayer, c: Character, now = new Date()): SupportContext {
  const pos = p.position;
  const dim = p.dimension;
  const radius = S_RADIUS.get();
  const nearby: SupportContext['nearby'] = [];
  for (const o of players.inRange(pos, radius, dim)) {
    if (o === p || o.accountId === null) continue;
    const oc = characters.get(o.accountId);
    nearby.push({ name: oc ? nameOf(oc) : o.displayName, account: o.accountName ?? '', distance: r2(o.distanceTo(pos)) });
  }
  nearby.sort((a, b) => a.distance - b.distance);
  const death = lastDeathOf(c.characterId);
  const errs = p.accountId !== null ? (clientErrorStore()?.recentOf(p.accountId) ?? []) : [];
  let vehicle: SupportContext['vehicle'] = null;
  try {
    vehicle = vehicleOf(p);
  } catch (e) {
    log.debug(`Fahrzeug nicht ermittelbar: ${e instanceof Error ? e.message : String(e)}`);
  }
  return {
    at: formatGermanDateTime(now),
    position: { x: r2(pos.x), y: r2(pos.y), z: r2(pos.z) },
    dimension: dim,
    location: null,
    vehicle,
    health: p.health,
    armor: p.armor,
    dead: c.dead,
    moneyHand: roundMoney(c.moneyHand),
    moneyBank: roundMoney(c.moneyBank),
    lastDeath: death ? { at: formatGermanDateTime(new Date(death.at)), cause: weaponName(death.reason), killer: death.killer } : null,
    errors: errs.map((e) => ({ at: formatGermanDateTime(new Date(e.at)), source: e.source === 'nui' ? 'UI' : 'Client', message: e.message.slice(0, 200), window: e.window, count: e.count })),
    nearby: nearby.slice(0, NEARBY_MAX),
  };
}

/** Auf CONTEXT_MAX_LENGTH begrenzen: erst Fehler, dann Spieler in der Nähe kürzen */
export function serializeContext(ctx: SupportContext): string {
  let json = JSON.stringify(ctx);
  const copy: SupportContext = { ...ctx, errors: [...ctx.errors], nearby: [...ctx.nearby] };
  while (json.length > CONTEXT_MAX_LENGTH && (copy.errors.length || copy.nearby.length)) {
    if (copy.errors.length) copy.errors.pop();
    else copy.nearby.pop();
    json = JSON.stringify(copy);
  }
  return json;
}

export async function saveContext(q: Queryable, ticketId: number, ctx: SupportContext): Promise<void> {
  await q.execute(
    'INSERT INTO `support_ticket_context` (`ticket_id`, `context`, `updated_at`) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE `context` = VALUES(`context`), `updated_at` = NOW()',
    [ticketId, serializeContext(ctx)],
  );
}

export async function loadContext(q: Queryable, ticketId: number): Promise<SupportContext | null> {
  const [r] = await q.query('SELECT `context` FROM `support_ticket_context` WHERE `ticket_id` = ? LIMIT 1', [ticketId]);
  if (!r) return null;
  try {
    const parsed = JSON.parse(String(r.context)) as SupportContext;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/* ---------- Gebiet/Straße vom Client ---------- */

interface PendingLocation {
  ticketId: number;
  ctx: SupportContext;
  until: number;
}
const pendingLocation = new Map<number, PendingLocation>();

/** Kontext sichern und Gebiet/Straße beim Client anfragen (Hook aus laptop/tickets.ts submitSupportRequest) */
export async function attachSupportContext(p: IvPlayer, c: Character, ticketId: number): Promise<void> {
  if (!S_ENABLED.get()) return;
  const ctx = buildSupportContext(p, c);
  await saveContext(db(), ticketId, ctx);
  if (!isConnected(p)) return;
  pendingLocation.set(p.id, { ticketId, ctx, until: Date.now() + LOCATION_TIMEOUT_MS });
  expectCallback(p, 'ops_supportLocationReply', LOCATION_TIMEOUT_MS);
  p.triggerEvent('ops_supportLocation');
}

export async function applyLocationReply(p: IvPlayer, zoneRaw: string, streetRaw: string): Promise<boolean> {
  const pending = pendingLocation.get(p.id);
  pendingLocation.delete(p.id);
  if (!pending || pending.until < Date.now()) return false;
  const zone = cleanText(zoneRaw, 60);
  const street = cleanText(streetRaw, 80);
  if (!zone && !street) return false;
  pending.ctx.location = { zone, street };
  await saveContext(db(), pending.ticketId, pending.ctx);
  return true;
}

export function registerSupportContext(): void {
  setSupportContextHook((p, c, ticketId) => {
    attachSupportContext(p, c, ticketId).catch((e) => log.warn(`Kontext für Ticket #${ticketId} nicht gespeichert: ${e instanceof Error ? e.message : String(e)}`));
  });
  setSupportContextLoader((ticketId) => loadContext(db(), ticketId));
  onClient(
    'ops_supportLocationReply',
    [arg.str(200), arg.str(200)] as const,
    async (p, zone, street) => {
      await applyLocationReply(p, zone, street);
    },
    { requireExpectation: true },
  );
  hooks.playerLeaving.add('ops-support-context', (p) => {
    pendingLocation.delete(p.id);
  });
}
