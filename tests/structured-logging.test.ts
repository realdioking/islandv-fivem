import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Gesamtprüfung 13.12.2026: strukturiertes Logging – Felder als letztes Argument, Format per Convar
 * islandv_log_format (text|json), Fehler mit Stack, Schwärzen von Geheimnissen, Event-Felder und langsame Handler.
 */
const handlers = new Map<string, (...a: unknown[]) => unknown>();
const g = globalThis as Record<string, unknown>;
const convars = new Map<string, string>();
Object.assign(g, {
  on: () => undefined,
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, f),
  emitNet: () => undefined,
  GetConvar: (n: string, fb: string) => convars.get(n) ?? fb,
  source: 0,
});

let L: typeof import('../src/server/core/logger');
let E: typeof import('../src/server/core/events');
let players: typeof import('../src/server/core/player').players;

function capture() {
  const out: string[] = [];
  const err: unknown[][] = [];
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void out.push(a.map(String).join(' ')));
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => {
    err.push(a);
    out.push(String(a[0]));
  });
  return { out, err };
}
function fire(src: number, name: string, ...args: unknown[]): Promise<void> | undefined {
  g.source = src;
  return handlers.get(name)!(...args) as Promise<void> | undefined;
}

beforeAll(async () => {
  L = await import('../src/server/core/logger');
  E = await import('../src/server/core/events');
  ({ players } = await import('../src/server/core/player'));
  const { arg } = await import('../src/shared/validation');
  players.get(7).accountId = 70;
  L.setCharacterIdResolver((acc) => (acc === 70 ? 700 : undefined));
  E.onClient('log_t_throw', [], () => {
    throw new Error('kaputt');
  });
  E.onClient('log_t_str', [arg.str(10)], () => undefined);
  E.onClient('log_t_wait', [arg.int(0, 10_000)], (_p, ms) => new Promise<void>((r) => setTimeout(r, ms)));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  convars.clear();
  L.setLogFormat(null);
  E.setSlowHandlerMs(null);
});

describe('Logger: Textformat (Standard)', () => {
  it('ohne Felder unverändert wie bisher', () => {
    const { out, err } = capture();
    const log = L.createLogger('test');
    log.info('Hallo');
    log.warn('Achtung');
    const e = new Error('x');
    log.error('Fehler', e);
    expect(out[0]).toBe('^7[IslandV:test] Hallo^7');
    expect(out[1]).toBe('^3[IslandV:test] Achtung^7');
    // Gesamtprüfung 13.12.2026: Fehler als (geschwärzter) Stack-Text statt rohes Objekt
    expect(err[0]).toEqual(['^1[IslandV:test] Fehler^7', e.stack]);
    expect(L.logFormat()).toBe('text');
  });
  it('Gesamtprüfung 13.12.2026: Fehler im Textformat geschwärzt (Meldung, Stack, Ursache) – kein Webhook-Token im Log', () => {
    const { err } = capture();
    const log = L.createLogger('discord');
    const inner = Object.assign(new TypeError('Invalid URL'), { code: 'ERR_INVALID_URL', input: 'https://discord.com/api/webhooks/123/geheimtoken' });
    const e = new TypeError('Failed to parse URL from https://discord.com/api/webhooks/123/geheimtoken', { cause: inner });
    log.error('Webhook fehlgeschlagen', e);
    log.error('Rohtext', 'mysql://root:pw123@host/db');
    log.error('Objekt', { url: 'https://discord.com/api/webhooks/9/tok9', token: 'tok9b' });
    log.error('ohne Fehler');
    const all = err.map((a) => a.map(String).join(' ')).join('\n');
    for (const secret of ['geheimtoken', 'pw123', 'tok9']) expect(all).not.toContain(secret);
    const text = String(err[0]![1]);
    expect(text).toContain('TypeError: Failed to parse URL from [webhook entfernt]');
    expect(text).toContain('structured-logging.test'); // Stack bleibt lesbar
    expect(text).toContain('Ursache: TypeError: Invalid URL');
    expect(err[1]![1]).toBe('mysql://***@host/db');
    expect(err[2]![1]).toBe('{"url":"[webhook entfernt]","token":"[geschwärzt]"}');
    expect(err[3]).toEqual(['^1[IslandV:discord] ohne Fehler^7', '']);
  });
  it('Gesamtprüfung 13.12.2026: Error-Objekte in Feldern von info/warn geschwärzt (Text und JSON)', () => {
    const { out } = capture();
    const e = new Error('GET https://discord.com/api/webhooks/5/feldtoken scheiterte');
    L.createLogger('m').warn('w', { err2: e });
    L.setLogFormat('json');
    L.createLogger('m').info('i', { e });
    expect(out.join('\n')).not.toContain('feldtoken');
    expect(out[0]).toContain('[webhook entfernt]');
  });
  it('Gesamtprüfung 13.12.2026: JSON-Zweig enthält die geschwärzte Ursache', () => {
    L.setLogFormat('json');
    const { err } = capture();
    const e = new Error('außen', { cause: new Error('innen https://discord.com/api/webhooks/1/cz') });
    L.createLogger('m').error('x', e);
    const j = JSON.parse(String(err[0]![0])) as { err: { cause: { message: string } } };
    expect(j.err.cause.message).toBe('innen [webhook entfernt]');
  });
  it('Felder werden lesbar angehängt, undefined weggelassen, Text mit Leerzeichen in Anführungszeichen', () => {
    const { out } = capture();
    L.createLogger('test').warn('Meldung', { event: 'foo_bar', player: 3, characterId: undefined, ms: 250, note: 'zwei Worte' });
    expect(out[0]).toBe('^3[IslandV:test] Meldung (event=foo_bar player=3 ms=250 note="zwei Worte")^7');
  });
  it('debug nur bei eingeschaltetem Debug', () => {
    const { out } = capture();
    const log = L.createLogger('test');
    log.debug('leise', { a: 1 });
    expect(out).toHaveLength(0);
    L.setDebug(true);
    log.debug('laut', { a: 1 });
    L.setDebug(false);
    expect(out[0]).toBe('^5[IslandV:test] laut (a=1)^7');
  });
});

describe('Logger: JSON-Format (islandv_log_format=json)', () => {
  it('eine Zeile JSON mit time, level, module, msg und Feldern', () => {
    convars.set('islandv_log_format', 'json');
    const { out } = capture();
    L.createLogger('events').warn('Ratenlimit', { event: 'x', player: 5, ms: 12 });
    expect(L.logFormat()).toBe('json');
    expect(out).toHaveLength(1);
    expect(out[0]).not.toContain('\n');
    const j = JSON.parse(out[0]!) as Record<string, unknown>;
    expect(j).toMatchObject({ level: 'warn', module: 'events', msg: 'Ratenlimit', event: 'x', player: 5, ms: 12 });
    expect(new Date(String(j.time)).toISOString()).toBe(j.time);
  });
  it('Fehler mit Name, Meldung und Stack; über console.error', () => {
    convars.set('islandv_log_format', 'JSON ');
    const { err } = capture();
    const e = new Error('Verbindung weg');
    L.createLogger('db').error('Abfrage fehlgeschlagen', e, { event: 'bank_x', player: 1 });
    expect(err).toHaveLength(1);
    expect(err[0]).toHaveLength(1);
    const j = JSON.parse(String(err[0]![0])) as { level: string; event: string; err: { name: string; message: string; stack: string } };
    expect(j.level).toBe('error');
    expect(j.event).toBe('bank_x');
    expect(j.err.name).toBe('Error');
    expect(j.err.message).toBe('Verbindung weg');
    expect(j.err.stack).toContain('structured-logging.test');
  });
  it('feste Schlüssel werden nicht überschrieben; BigInt/Date/zirkulär sicher', () => {
    convars.set('islandv_log_format', 'json');
    const { out } = capture();
    const circ: Record<string, unknown> = { a: 1 };
    circ.self = circ;
    L.createLogger('m').info('t', { level: 'fake', msg: 'fake', big: 10n, at: new Date('2026-12-14T10:00:00Z'), circ });
    const j = JSON.parse(out[0]!) as Record<string, unknown>;
    expect(j.level).toBe('info');
    expect(j.msg).toBe('t');
    expect(j.field_level).toBe('fake');
    expect(j.field_msg).toBe('fake');
    expect(j.big).toBe('10');
    expect(j.at).toBe('2026-12-14T10:00:00.000Z');
    expect(j.circ).toBeDefined();
  });
  it('unbekannter Wert → Textformat', () => {
    convars.set('islandv_log_format', 'xml');
    expect(L.logFormat()).toBe('text');
  });
});

describe('Logger: keine Geheimnisse', () => {
  it('geheime Feldnamen geschwärzt, Zugangsdaten in URLs und Webhooks ersetzt (Text und JSON)', () => {
    convars.set('islandv_log_format', 'json');
    const { out } = capture();
    L.createLogger('m').warn('Verbindung mysql://root:geheim@127.0.0.1:3306/db fehlgeschlagen', {
      token: 'abc',
      webhookUrl: 'https://discord.com/api/webhooks/1/xyz',
      nested: { password: 'pw', ok: 1 },
      url: 'mysql://u:p@host/db',
      hook: 'siehe https://discord.com/api/webhooks/123/abc',
      passengers: 3,
    });
    const line = out[0]!;
    for (const secret of ['geheim', 'abc', 'xyz', '"pw"', 'u:p@']) expect(line).not.toContain(secret);
    const j = JSON.parse(line) as Record<string, unknown>;
    expect(j.msg).toBe('Verbindung mysql://***@127.0.0.1:3306/db fehlgeschlagen');
    expect(j.token).toBe('[geschwärzt]');
    expect(j.webhookUrl).toBe('[geschwärzt]');
    expect(j.nested).toEqual({ password: '[geschwärzt]', ok: 1 });
    expect(j.url).toBe('mysql://***@host/db');
    expect(j.passengers).toBe(3);
    L.setLogFormat('text');
    L.createLogger('m').info('x', { apiKey: 'k1' });
    expect(out[1]).toBe('^7[IslandV:m] x (apiKey=[geschwärzt])^7');
  });
});

describe('core/events: Felder bei Ablehnung/Fehler, langsame Handler', () => {
  it('Fehler im Handler: event, player, accountId, characterId als Felder', async () => {
    L.setLogFormat('json');
    const { err } = capture();
    await fire(7, 'log_t_throw');
    const j = JSON.parse(String(err[0]![0])) as Record<string, unknown> & { err: { stack: string } };
    expect(j).toMatchObject({ level: 'error', module: 'events', event: 'log_t_throw', player: 7, accountId: 70, characterId: 700 });
    expect(j.err.stack).toContain('kaputt');
  });
  it('ungültige Daten: Warnung mit Feldern, ohne die Rohdaten des Clients', async () => {
    L.setLogFormat('json');
    const { out } = capture();
    await fire(7, 'log_t_str', { geheim: 'clientdaten' });
    const j = JSON.parse(out[0]!) as Record<string, unknown>;
    expect(j).toMatchObject({ level: 'warn', event: 'log_t_str', player: 7, characterId: 700 });
    expect(out[0]).not.toContain('clientdaten');
  });
  it('langsamer Handler (> Schwelle) wird mit ms gewarnt, schneller nicht; Ergebnis unverändert', async () => {
    vi.useFakeTimers();
    L.setLogFormat('json');
    const { out } = capture();
    expect(E.slowHandlerMs()).toBe(E.SLOW_HANDLER_MS);
    const fast = fire(7, 'log_t_wait', 50);
    await vi.advanceTimersByTimeAsync(50);
    await expect(fast).resolves.toBeUndefined();
    expect(out).toHaveLength(0);
    const slow = fire(7, 'log_t_wait', 250);
    await vi.advanceTimersByTimeAsync(250);
    await expect(slow).resolves.toBeUndefined();
    expect(out).toHaveLength(1);
    const j = JSON.parse(out[0]!) as Record<string, unknown>;
    expect(j).toMatchObject({ level: 'warn', event: 'log_t_wait', player: 7, characterId: 700, ms: 250 });
  });
  it('Schwelle per Convar islandv_log_slow_ms, 0 = aus', async () => {
    convars.set('islandv_log_slow_ms', '0');
    expect(E.slowHandlerMs()).toBe(0);
    vi.useFakeTimers();
    const { out } = capture();
    const p = fire(7, 'log_t_wait', 5000);
    await vi.advanceTimersByTimeAsync(5000);
    await p;
    expect(out).toHaveLength(0);
    E.setSlowHandlerMs(null);
    convars.set('islandv_log_slow_ms', 'abc');
    expect(E.slowHandlerMs()).toBe(E.SLOW_HANDLER_MS);
  });
});
