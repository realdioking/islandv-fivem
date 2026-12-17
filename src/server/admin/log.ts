import { loadConfig } from '../core/config';
import { db, type SqlParam } from '../core/db';
import { sendWebhookEmbeds, type DiscordEmbed } from '../core/discord';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import type { IvPlayer } from '../core/player';
import { characters } from '../character/character';

/** Objects/Log.cs – logAdmin / logSupport (parametrisiert; Bestand: Stringverkettung). */
const log = createLogger('adminlog');

function fire(sql: string, params: SqlParam[]): void {
  db()
    .execute(sql, params)
    .catch((e) => log.error('Log-Eintrag fehlgeschlagen', e));
}

/**
 * Log.logAdmin(player, type, text, sendText).
 * Bestand: Für die Accounts "Rykon" (nur Typ Teleport), "MKI" und "IVToni" wurde nichts protokolliert.
 * SEC-19 behoben (Betreiber 12.12.2026: Admin-Abuse lückenlos nachvollziehbar) – jede Admin-Handlung wird geloggt.
 */
export interface AdminLogDetail {
  /** Account, auf den sich die Handlung bezieht */
  targetAccount?: number | null;
  /** Wert vorher/nachher (z. B. Geld, Rang, Aussehen) – Objekte werden als JSON gespeichert */
  before?: unknown;
  after?: unknown;
}

const MAX_VALUE_LENGTH = 8_000;
function valueText(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > MAX_VALUE_LENGTH ? s.slice(0, MAX_VALUE_LENGTH) : s;
}

/** Ort/Dimension des Admins; ohne Ped (z. B. gerade getrennt) bleibt es leer */
function placeOf(p: IvPlayer): { x: number | null; y: number | null; z: number | null; dimension: number | null } {
  try {
    const pos = p.position;
    return { x: Math.round(pos.x * 100) / 100, y: Math.round(pos.y * 100) / 100, z: Math.round(pos.z * 100) / 100, dimension: p.dimension };
  } catch {
    return { x: null, y: null, z: null, dimension: null };
  }
}

/* Discord-Webhook `admin` (islandv_webhook_admin): gesammelt alle 5 s, höchstens 10 Einträge je Nachricht (Ratenlimit). */
const WEBHOOK_FLUSH_MS = 5_000;
const webhookQueue: DiscordEmbed[] = [];
let webhookTimer: ReturnType<typeof setTimeout> | null = null;
let webhookUrl: string | null = null;
function queueWebhook(embed: DiscordEmbed): void {
  webhookUrl ??= loadConfig().webhooks.admin;
  if (!webhookUrl) return;
  webhookQueue.push(embed);
  if (webhookQueue.length > 200) webhookQueue.splice(0, webhookQueue.length - 200);
  webhookTimer ??= setTimeout(flushAdminWebhook, WEBHOOK_FLUSH_MS);
}
export function flushAdminWebhook(): void {
  webhookTimer = null;
  while (webhookQueue.length > 0 && webhookUrl) sendWebhookEmbeds(webhookUrl, 'Admin-Log', webhookQueue.splice(0, 10));
}

/**
 * Phase 1c: zusätzlich Rang, Ort/Dimension, Ziel-Account und Vorher/Nachher (V016) sowie Discord-Webhook `admin`.
 */
export function logAdmin(p: IvPlayer, type: string, text: string, sendText = false, detail: AdminLogDetail = {}): void {
  writeAdminLog({ accountId: p.accountId ?? -1, name: p.accountName ?? '?', rank: adminLevel(p), place: placeOf(p), self: p }, type, text, sendText, detail);
}

/** ACP 17.12.2026: Admin-Log für Aktionen ohne Spielfigur (Web-ACP); Ort bleibt leer, Herkunft steht im Text */
export function logAdminAccount(acc: { accountId: number; name: string; adminLevel: number }, type: string, text: string, sendText = false, detail: AdminLogDetail = {}): void {
  writeAdminLog({ accountId: acc.accountId, name: acc.name, rank: acc.adminLevel, place: { x: null, y: null, z: null, dimension: null }, self: null }, type, text, sendText, detail);
}

interface LogActor {
  accountId: number;
  name: string;
  rank: number;
  place: { x: number | null; y: number | null; z: number | null; dimension: number | null };
  self: IvPlayer | null;
}
function writeAdminLog(a: LogActor, type: string, text: string, sendText: boolean, detail: AdminLogDetail): void {
  const place = a.place;
  const rank = a.rank;
  const before = valueText(detail.before);
  const after = valueText(detail.after);
  fire(
    'INSERT INTO `log_admin` (`accID`, `type`, `text`, `admin_rank`, `target_account`, `x`, `y`, `z`, `dimension`, `before_value`, `after_value`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [a.accountId, type, text, rank, detail.targetAccount ?? null, place.x, place.y, place.z, place.dimension, before, after],
  );
  const lines = [text, `Admin: ${a.name} (Acc ${a.accountId}, Rang ${rank})`];
  if (detail.targetAccount) lines.push(`Ziel-Account: ${detail.targetAccount}`);
  if (place.x !== null) lines.push(`Ort: ${place.x}, ${place.y}, ${place.z} · Dimension ${place.dimension}`);
  if (before !== null) lines.push(`Vorher: ${before.slice(0, 300)}`);
  if (after !== null) lines.push(`Nachher: ${after.slice(0, 300)}`);
  queueWebhook({ title: type, description: lines.join('\n').slice(0, 4000), color: '15105570' });
  if (!sendText) return;
  for (const c of characters.values()) {
    if (adminLevel(c.player) >= 6 && c.player !== a.self && c.showAdminMSG) notify(c.player, 'yellow', 'Admin', text);
  }
}

/** Log.logSupport(player, charID, type, text) */
export function logSupport(p: IvPlayer, charId: number, type: string, text: string): void {
  fire('INSERT INTO `log_support` (`accID`, `charID`, `type`, `text`) VALUES (?, ?, ?, ?)', [p.accountId ?? -1, charId, type, text]);
}
