import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * OPS 1 (13.12.2026): Fehlertelemetrie – gemeinsame Bereinigung/Zusammenfassung (shared/error-telemetry), Sammler der
 * Oberfläche (ui-bridge/error-report) und Client-Puffer (client/modules/ops). Ingame nicht geprüft.
 */
type Fn = (...a: unknown[]) => unknown;
const handlers = new Map<string, Fn[]>();
const remote: { name: string; args: unknown[] }[] = [];
Object.assign(globalThis, {
  onNet: (n: string, f: Fn) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  on: () => undefined,
  emit: (n: string, ...a: unknown[]) => (handlers.get(n) ?? []).forEach((f) => f(...a)),
  emitNet: (name: string, ...args: unknown[]) => remote.push({ name, args }),
  SendNuiMessage: () => undefined,
  setTick: () => 0,
  clearTick: () => undefined,
  GetResourceMetadata: () => '0.1.0',
  GetCurrentResourceName: () => 'islandv',
  PlayerPedId: () => 1,
  GetEntityCoords: () => [100, 200, 30],
  GetNameOfZone: () => 'SANDY',
  GetLabelText: () => 'Sandy Shores',
  GetStreetNameAtCoord: () => [11, 0],
  GetStreetNameFromHashKey: () => 'Algonquin Blvd',
});

let T: typeof import('../../src/shared/error-telemetry');
let UI: typeof import('../../src/ui-bridge/error-report');
let OPS: typeof import('../../src/client/modules/ops');
let EV: typeof import('../../src/client/core/events');
let W: typeof import('../../src/client/core/nui');

beforeAll(async () => {
  T = await import('../../src/shared/error-telemetry');
  UI = await import('../../src/ui-bridge/error-report');
  EV = await import('../../src/client/core/events');
  W = await import('../../src/client/core/nui');
  OPS = await import('../../src/client/modules/ops');
});

describe('Bereinigung und Fingerabdruck', () => {
  it('entfernt Webhooks, Passwörter, Tokens, DB-Zugangsdaten und Farbcodes; kürzt', () => {
    const raw =
      '^1Fehler https://discord.com/api/webhooks/123/abcDEF password=geheim123 token: "xyz" Bearer abc.def mysql://user:pw@127.0.0.1/db ' +
      'license:0123456789abcdef0123456789abcdef01234567';
    const s = T.sanitizeErrorText(raw, 300);
    expect(s).not.toMatch(/geheim123|abcDEF|xyz|abc\.def|:pw@|0123456789abcdef0123456789abcdef/);
    expect(s).toContain('[webhook]');
    expect(s).toContain('password=[entfernt]');
    expect(s).toContain('Bearer [entfernt]');
    expect(s.startsWith('Fehler')).toBe(true);
    expect(T.sanitizeErrorText('wort '.repeat(100), 50)).toHaveLength(50);
    expect(T.sanitizeErrorText('y'.repeat(500), 50)).toBe('[entfernt]');
    expect(T.sanitizeErrorText(undefined, 10)).toBe('');
  });

  it('gleicher Fehler mit anderen Zahlen/Zeilen = gleicher Fingerabdruck; anderer Text/Quelle = anders', () => {
    const a = T.errorFingerprint('nui', 'Cannot read properties of undefined (reading "x") at 12', 'TypeError\n    at foo (app.js:10:5)');
    const b = T.errorFingerprint('nui', 'Cannot read properties of undefined (reading "y") at 99', 'TypeError\n    at foo (app.js:11:7)');
    const c = T.errorFingerprint('client', 'Cannot read properties of undefined (reading "x") at 12', 'TypeError\n    at foo (app.js:10:5)');
    const d = T.errorFingerprint('nui', 'ganz anderer Fehler', '');
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).not.toBe(d);
  });

  it('describeError: Error, Text, Objekt', () => {
    expect(T.describeError(new TypeError('kaputt')).message).toBe('TypeError: kaputt');
    expect(T.describeError(new Error('x')).stack).toContain('Error: x');
    expect(T.describeError('Text').message).toBe('Text');
    expect(T.describeError({ a: 1 }).message).toBe('{"a":1}');
  });

  it('parseErrorReport: Größe, Quelle, leere Meldungen, Zähler- und Eintragsgrenzen', () => {
    expect(T.parseErrorReport('kein json')).toBeNull();
    expect(T.parseErrorReport('x'.repeat(T.ERROR_LIMITS.payload + 1))).toBeNull();
    expect(T.parseErrorReport({ entries: 'nein' })).toBeNull();
    const entries = [
      { source: 'nui', message: 'A', count: 3 },
      { source: 'server', message: 'falsche Quelle' },
      { source: 'client', message: '' },
      { source: 'client', message: 'B', count: 1e9 },
      ...Array.from({ length: 30 }, (_, i) => ({ source: 'client', message: `C${i}`, count: -4 })),
    ];
    const r = T.parseErrorReport(JSON.stringify({ version: '0.1.0', entries, dropped: 5 }))!;
    expect(r.version).toBe('0.1.0');
    expect(r.dropped).toBe(5);
    expect(r.entries.length).toBeLessThanOrEqual(T.ERROR_LIMITS.entries);
    expect(r.entries[0]).toMatchObject({ source: 'nui', message: 'A', count: 3 });
    expect(r.entries.find((e) => e.message === 'B')!.count).toBe(T.ERROR_LIMITS.count);
    expect(r.entries.every((e) => e.count >= 1)).toBe(true);
    expect(r.entries.some((e) => e.message === 'falsche Quelle')).toBe(false);
  });

  it('ErrorBuffer fasst Duplikate zusammen, zählt Überlauf und leert sich beim Entnehmen', () => {
    const b = new T.ErrorBuffer(2);
    b.add({ source: 'client', origin: 'event a', message: 'Fehler 1', stack: '', window: '' });
    b.add({ source: 'client', origin: 'event a', message: 'Fehler 2', stack: '', window: '' }); // Zahl anders → gleich
    b.add({ source: 'client', origin: 'x', message: 'anderer', stack: '', window: '' });
    b.add({ source: 'client', origin: 'x', message: 'dritter', stack: '', window: '' });
    const r = b.drain('v1')!;
    expect(r.entries).toHaveLength(2);
    expect(r.entries[0]!.count).toBe(2);
    expect(r.dropped).toBe(1);
    expect(b.drain('v1')).toBeNull();
  });
});

describe('Oberfläche (NUI-Brücke)', () => {
  it('sammelt, plant einmal und sendet gebündelt per ui_errorReport', () => {
    const sent: unknown[][] = [];
    const scheduled: (() => void)[] = [];
    const r = UI.createUiErrorReporter((...a) => sent.push(a), (fn) => scheduled.push(fn));
    r.report('vue render in Phone', new Error('x 1'));
    r.report('vue render in Phone', new Error('x 2'));
    r.report('unhandledrejection', 'abgelehnt token=abc');
    expect(scheduled).toHaveLength(1);
    expect(sent).toHaveLength(0);
    scheduled[0]!();
    expect(sent).toHaveLength(1);
    expect(sent[0]![0]).toBe('ui_errorReport');
    const rep = JSON.parse(String(sent[0]![1])) as { entries: { message: string; count: number; source: string }[] };
    expect(rep.entries).toHaveLength(2);
    expect(rep.entries[0]).toMatchObject({ source: 'nui', count: 2 });
    expect(rep.entries[1]!.message).toBe('abgelehnt token=[entfernt]');
    r.report('x', 'neu');
    expect(scheduled).toHaveLength(2);
  });

  it('installiert window-Handler und window.ivReportError; Ladefehler von Bildern zählen nicht', () => {
    vi.useFakeTimers();
    try {
      const listeners = new Map<string, (e: unknown) => void>();
      const w: { addEventListener(t: string, f: (e: unknown) => void): void; ivReportError?: (o: string, e: unknown) => void } = {
        addEventListener: (t, f) => listeners.set(t, f),
      };
      const sent: unknown[][] = [];
      UI.installUiErrorReporter(w, (...a) => sent.push(a));
      listeners.get('error')!({ error: new Error('onerror'), message: 'onerror', filename: 'https://cfx-nui-islandv/js/app.js' });
      listeners.get('error')!({ target: { tagName: 'IMG' } });
      listeners.get('unhandledrejection')!({ reason: new Error('promise') });
      w.ivReportError!('vue render', new Error('vue'));
      vi.advanceTimersByTime(UI.UI_FLUSH_MS);
      const rep = JSON.parse(String(sent[0]![1])) as { entries: { origin: string; message: string }[] };
      expect(rep.entries.map((e) => e.message)).toEqual(['onerror', 'promise', 'vue']);
      expect(rep.entries[0]!.origin).toBe('window.onerror app.js');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Client-Puffer (modules/ops)', () => {
  beforeEach(() => {
    remote.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  it('bündelt Client- und UI-Fehler, ergänzt Fenster und Version, sendet höchstens alle FLUSH_MS', () => {
    vi.useFakeTimers();
    const sent: import('../../src/shared/error-telemetry').ErrorReport[] = [];
    const q = new OPS.ClientErrorQueue((r) => sent.push(r), () => 'Phone', () => '0.1.0');
    q.add('event phone_open', new Error('kaputt 1'));
    q.add('event phone_open', new Error('kaputt 2'));
    q.addUiReport(JSON.stringify({ version: '', entries: [{ source: 'nui', origin: 'vue', message: 'UI', count: 4, window: '' }, { source: 'client', message: 'gefälscht' }], dropped: 2 }));
    q.addUiReport('kein json');
    vi.advanceTimersByTime(OPS.FLUSH_MS - 1);
    expect(sent).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(sent).toHaveLength(1);
    const r = sent[0]!;
    expect(r.version).toBe('0.1.0');
    const msgs = r.entries.map((e) => `${e.source}:${e.message}:${e.count}:${e.window}`);
    expect(msgs).toContain('client:kaputt 1:2:Phone');
    expect(msgs).toContain('nui:UI:4:Phone');
    expect(msgs.some((m) => m.includes('gefälscht'))).toBe(false);
    expect(msgs.some((m) => m.startsWith('nui:# weitere Oberflächen-Fehler') || m.includes('weitere Oberflächen-Fehler'))).toBe(true);
    vi.advanceTimersByTime(OPS.FLUSH_MS * 3);
    expect(sent).toHaveLength(1);
  });

  it('initOps: Fehler in Client-Events gehen über den Sink an ops_clientErrors; Ortsanfrage antwortet mit Gebiet/Straße', async () => {
    vi.useFakeTimers();
    OPS.initOps();
    W.windows.window = 'Laptop';
    EV.onEvent('test_kaputt', () => {
      throw new Error('Handler kaputt');
    });
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    for (const f of handlers.get('test_kaputt') ?? []) f();
    await vi.advanceTimersByTimeAsync(0);
    EV.reportClientError('skin', new Error('Skin kaputt'));
    await vi.advanceTimersByTimeAsync(OPS.FLUSH_MS);
    log.mockRestore();
    const call = remote.find((x) => x.name === 'ops_clientErrors')!;
    const rep = JSON.parse(String(call.args[0])) as { entries: { origin: string; message: string; window: string }[] };
    expect(rep.entries.map((e) => e.origin)).toEqual(['event test_kaputt', 'skin']);
    expect(rep.entries[0]!.window).toBe('Laptop');
    for (const f of handlers.get('ops_supportLocation') ?? []) f();
    await vi.advanceTimersByTimeAsync(0);
    expect(remote.find((x) => x.name === 'ops_supportLocationReply')!.args).toEqual(['Sandy Shores', 'Algonquin Blvd']);
    EV.setClientErrorSink(null);
  });
});
