import { describeError, ErrorBuffer, parseErrorReport, type ErrorReport } from '../../shared/error-telemetry';
import { callRemote, onEvent, setClientErrorSink } from '../core/events';
import { windows } from '../core/nui';

/**
 * OPS – Betriebswerkzeuge, Client-Teil (Betreiberwunsch 13.12.2026, docs/specs/OPS-betrieb.md).
 *
 * 1. Fehlertelemetrie: Fehler aus Client-Events (core/events onEvent, reportClientError in Modulen) und aus der
 *    Oberfläche (ui_errorReport der NUI-Brücke) landen in einem Puffer; gleiche Fehler werden gezählt statt wiederholt.
 *    Gesendet wird gebündelt höchstens alle FLUSH_MS an den Server (ops_clientErrors) – der Zeitgeber läuft nur, solange
 *    etwas im Puffer liegt. Mitgeschickt werden nur Fehlertext, gekürzter Stack, Herkunft, offenes Fenster und die
 *    Ressourcen-Version; Account und Charakter ergänzt der Server selbst (nie vom Client übernommen).
 * 2. Support-Kontext: Auf Anfrage des Servers (ops_supportLocation, nur nach /support) werden Gebiets- und Straßenname
 *    der eigenen Position zurückgemeldet – reine Anzeige im Ticket, der Server prüft und kennzeichnet sie.
 */
export const FLUSH_MS = 10_000;

export class ClientErrorQueue {
  private readonly buffer = new ErrorBuffer();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly send: (report: ErrorReport) => void,
    private readonly currentWindow: () => string,
    private readonly version: () => string,
  ) {}

  add(origin: string, err: unknown): void {
    const { message, stack } = describeError(err);
    this.buffer.add({ source: 'client', origin, message, stack, window: this.currentWindow() });
    this.schedule();
  }

  /** Bündel aus der Oberfläche übernehmen (bereits bereinigt; wird hier erneut geprüft) */
  addUiReport(raw: unknown): void {
    const report = parseErrorReport(raw);
    if (!report) return;
    const window = this.currentWindow();
    for (const e of report.entries) if (e.source === 'nui') this.buffer.add({ ...e, window: e.window || window });
    if (report.dropped > 0) this.buffer.add({ source: 'nui', origin: 'ui', message: `${report.dropped} weitere Oberflächen-Fehler (Puffer voll)`, stack: '', window, count: report.dropped });
    this.schedule();
  }

  private schedule(): void {
    if (this.timer || this.buffer.size === 0) return;
    this.timer = setTimeout(() => this.flush(), FLUSH_MS);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const report = this.buffer.drain(this.version());
    if (report) this.send(report);
  }
}

let queue: ClientErrorQueue | null = null;

function resourceVersion(): string {
  try {
    return String(GetResourceMetadata(GetCurrentResourceName(), 'version', 0) ?? '');
  } catch {
    return '';
  }
}

/** Gebiet (GTA-Zonenname, lokalisiert) und Straße an der eigenen Position (auch für den Ort-Tag in IslaPic, laptop.ts) */
export function locationNames(): [string, string] {
  const [x, y, z] = GetEntityCoords(PlayerPedId(), false) as [number, number, number];
  const zoneCode = GetNameOfZone(x, y, z);
  const zone = zoneCode ? GetLabelText(zoneCode) : '';
  const [streetHash, crossingHash] = GetStreetNameAtCoord(x, y, z) as unknown as [number, number];
  const street = streetHash ? GetStreetNameFromHashKey(streetHash) : '';
  const crossing = crossingHash ? GetStreetNameFromHashKey(crossingHash) : '';
  return [zone && zone !== 'NULL' ? zone : zoneCode || '', crossing ? `${street} / ${crossing}` : street];
}

export function initOps(): void {
  const version = resourceVersion();
  queue = new ClientErrorQueue(
    (report) => callRemote('ops_clientErrors', JSON.stringify(report)),
    () => windows.window,
    () => version,
  );
  const q = queue;
  setClientErrorSink((origin, err) => q.add(origin, err));
  onEvent('ui_errorReport', (json: unknown) => q.addUiReport(json));
  onEvent('ops_supportLocation', () => {
    const [zone, street] = locationNames();
    callRemote('ops_supportLocationReply', zone.slice(0, 60), street.slice(0, 80));
  });
}
