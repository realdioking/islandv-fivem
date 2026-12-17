import { NonceGuard, acpSecretValid, verifyAcp } from '../core/acp-sign';
import { db, type Queryable } from '../core/db';
import { registerHttpRoute, type HttpReply, type HttpRequest } from '../core/http';
import { createLogger } from '../core/logger';
import { canActor, loadAccountActor, type AdminActor } from '../admin/actor';
import { SETTINGS_RIGHT, changeSettingAs, panelData } from '../admin/settings-panel';

/**
 * ACP 17.12.2026 (ADR-049): Brücke Web-ACP → Spielserver.
 * Das Website-Backend (eigener Prozess) schickt signierte POST-Anfragen an /islandv/acp/… (FXServer-HTTP).
 * Der Spielserver prüft Signatur, Alter und Einmalwert, lädt den Account aus der DB und führt die Aktion mit
 * denselben Funktionen und Rechten aus wie /settings ingame. Dadurch wirken Änderungen sofort (Cache im Spielserver)
 * und landen im selben Admin-Log. Ohne Convar islandv_acp_secret (≥ 32 Zeichen) ist die Brücke aus.
 */
const log = createLogger('acp');

const reply = (status: number, data: unknown): HttpReply => ({ status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify(data) });

export interface AcpDeps {
  secret: string;
  q: () => Queryable;
  now: () => number;
  guard: NonceGuard;
}

type Handler = (a: AdminActor, body: Record<string, unknown>) => Promise<HttpReply> | HttpReply;

const HANDLERS: Record<string, Handler> = {
  /** Wer bin ich, was darf ich im ACP */
  '/acp/me': (a) => reply(200, { accountId: a.accountId, name: a.name, rights: { settings: canActor(a, SETTINGS_RIGHT) } }),
  /** Einstellungen wie /settings (ohne Werkzeuge/Rangbezeichnungen – die brauchen noch eine Spielfigur bzw. folgen) */
  '/acp/settings': (a) => {
    if (!canActor(a, SETTINGS_RIGHT)) return reply(403, { error: 'Dazu fehlt dir das Recht.' });
    const data = JSON.parse(panelData()) as { areas: unknown; categories: { name: string; area: string; settings: unknown[] }[] };
    return reply(200, { areas: data.areas, categories: data.categories.filter((c) => c.settings.length > 0).map((c) => ({ name: c.name, area: c.area, settings: c.settings })) });
  },
  '/acp/settings/set': async (a, b) => {
    const key = typeof b.key === 'string' ? b.key : '';
    const value = b.value === null ? null : typeof b.value === 'string' || typeof b.value === 'number' || typeof b.value === 'boolean' ? String(b.value) : undefined;
    if (!key || key.length > 64 || value === undefined || (value !== null && value.length > 64)) return reply(400, { error: 'Ungültige Eingabe.' });
    const error = await changeSettingAs(a, key, value);
    return error ? reply(400, { error }) : reply(200, { ok: true });
  },
};

export async function handleAcp(req: HttpRequest, d: AcpDeps): Promise<HttpReply> {
  const path = req.path.split('?')[0];
  const body = req.body ?? '';
  const why = verifyAcp(d.secret, req.headers, path, body, d.now(), d.guard);
  if (why) {
    log.warn(`ACP-Anfrage abgelehnt (${why}) von ${req.address ?? '?'}`);
    return reply(401, { error: 'unauthorized' });
  }
  const handler = HANDLERS[path];
  if (!handler) return reply(404, { error: 'Nicht gefunden' });
  let parsed: unknown;
  try {
    parsed = JSON.parse(body || '{}');
  } catch {
    return reply(400, { error: 'Ungültige Eingabe.' });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return reply(400, { error: 'Ungültige Eingabe.' });
  const b = parsed as Record<string, unknown>;
  const actor = await loadAccountActor(d.q(), Number(b.accountId));
  if (!actor) return reply(403, { error: 'Account nicht gefunden oder gesperrt.' });
  return handler(actor, b);
}

function convar(name: string): string {
  const g = globalThis as { GetConvar?: (n: string, fb: string) => string };
  return typeof g.GetConvar === 'function' ? g.GetConvar(name, '') : '';
}

export function registerAcpBridge(): void {
  const secret = convar('islandv_acp_secret');
  if (!acpSecretValid(secret)) {
    log.info('ACP-Brücke aus (islandv_acp_secret fehlt oder ist kürzer als 32 Zeichen)');
    return;
  }
  const deps: AcpDeps = { secret, q: db, now: Date.now, guard: new NonceGuard() };
  registerHttpRoute('/acp/', (req) => handleAcp(req, deps), { post: true });
  log.info('ACP-Brücke aktiv (/acp/)');
}
