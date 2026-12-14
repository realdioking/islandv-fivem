import { createLogger } from './logger';

/**
 * HTTP-Endpunkt der Ressource (UPLOAD 14.12.2026, docs/specs/UPLOAD-bilder.md).
 *
 * FiveM erlaubt genau EINEN SetHttpHandler je Ressource; er beantwortet Anfragen an
 * http(s)://<server>/<ressource>/<pfad>. Damit nicht jedes System eigene Handler setzt (der zweite würde den ersten
 * still ersetzen), verteilt diese Datei die Anfragen an registrierte Pfad-Präfixe. Alles andere: 404.
 * Bisher bewusst ohne Endpunkt (core/monitoring.ts, ops/heartbeat.ts) – erster Nutzer ist die Bildauslieferung.
 *
 * Sicherheit: nur GET/HEAD, feste Antwort-Header (nosniff, keine Einbettung fremder Inhalte), Fehler werden geloggt und
 * nie mit Details an den Aufrufer gegeben.
 */
const log = createLogger('http');

export interface HttpRequest {
  method: string;
  /** Pfad relativ zur Ressource, z. B. „/img/abc.jpg“ */
  path: string;
  headers?: Record<string, string>;
  address?: string;
}
export interface HttpResponse {
  writeHead(status: number, headers?: Record<string, string>): void;
  send(data?: string | Buffer): void;
}
export interface HttpReply {
  status: number;
  headers?: Record<string, string>;
  body?: string | Buffer;
}
export type HttpRoute = (req: HttpRequest) => Promise<HttpReply> | HttpReply;

/** Header jeder Antwort */
export const BASE_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Referrer-Policy': 'no-referrer',
};

const routes = new Map<string, HttpRoute>();
let installed = false;

/** Route für ein Pfad-Präfix (z. B. „/img/“). Doppelt = Programmierfehler. */
export function registerHttpRoute(prefix: string, route: HttpRoute): void {
  if (!/^\/[a-z0-9_-]+\/$/.test(prefix)) throw new Error(`Ungültiges HTTP-Präfix: ${prefix}`);
  if (routes.has(prefix)) throw new Error(`HTTP-Präfix ${prefix} ist bereits registriert`);
  routes.set(prefix, route);
  if (!installed) {
    installed = true;
    const g = globalThis as { SetHttpHandler?: (h: (req: HttpRequest, res: HttpResponse) => void) => void };
    if (typeof g.SetHttpHandler === 'function') g.SetHttpHandler((req, res) => void handleHttp(req, res));
    else log.warn('SetHttpHandler nicht verfügbar – HTTP-Endpunkt inaktiv');
  }
}

const text = (status: number, body: string): HttpReply => ({ status, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body });

/** Anfrage an die passende Route geben (exportiert für Tests) */
export async function dispatchHttp(req: HttpRequest): Promise<HttpReply> {
  const method = String(req?.method ?? '').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return text(405, 'Method Not Allowed');
  const path = typeof req.path === 'string' ? req.path : '';
  for (const [prefix, route] of routes) {
    if (!path.startsWith(prefix)) continue;
    try {
      return await route({ ...req, method, path });
    } catch (e) {
      log.error(`HTTP-Anfrage ${prefix} fehlgeschlagen`, e);
      return text(500, 'Internal Server Error');
    }
  }
  return text(404, 'Not Found');
}

async function handleHttp(req: HttpRequest, res: HttpResponse): Promise<void> {
  const reply = await dispatchHttp(req);
  try {
    const headers: Record<string, string> = { ...(reply.headers ?? {}), ...BASE_HEADERS };
    res.writeHead(reply.status, headers);
    res.send(req.method?.toUpperCase() === 'HEAD' ? '' : (reply.body ?? ''));
  } catch (e) {
    log.error('HTTP-Antwort konnte nicht gesendet werden', e);
  }
}

/** Nur für Tests */
export function resetHttpRoutes(): void {
  routes.clear();
  installed = false;
}
