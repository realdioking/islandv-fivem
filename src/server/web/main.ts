import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { Database } from '../core/db';
import { createLogger, setLogColors } from '../core/logger';
import { readCfg } from '../discord-bot/cfg';
import { discordLoginConfigured, loadWebConfig, SessionStore } from './core';
import { createWebHandler, SESSION_TTL_MS } from './server';

/**
 * WEBSITE 17.12.2026 (ADR-048): eigenständiger Website-Prozess (Onepager, UCP; ACP und GOV folgen).
 * Start (lokal, aus dem Repository):  node "resources/[islandv]/islandv/dist/web.js" --cfg <server.cfg oder secrets.cfg>
 * (alternativ Umgebungsvariable ISLANDV_CFG). Frontend vorher bauen: npm --prefix web run build
 * Liest dieselbe cfg wie der Discord-Bot. Convars (alle optional): islandv_mysql, islandv_web_port (8090), islandv_web_host
 * (127.0.0.1), islandv_web_public_url, islandv_web_root (Standard: Ordner web neben dist/web.js), islandv_web_fivem_url, islandv_web_connect,
 * islandv_web_discord_invite, islandv_discord_client_id + islandv_discord_client_secret (Discord-Login; Secret NUR in
 * secrets.cfg). Werte werden nie geloggt.
 */
const log = createLogger('web');
setLogColors(process.stdout.isTTY === true);

// --cfg <Datei> oder ISLANDV_CFG (lokal unter Windows einfacher als Umgebungsvariablen)
const argIdx = process.argv.indexOf('--cfg');
const cfgArg = argIdx > 0 ? process.argv[argIdx + 1] : process.env.ISLANDV_CFG;
const cfgPath = cfgArg ? resolve(cfgArg) : null;
const vars = new Map<string, string>();
if (cfgPath) {
  const r = readCfg(cfgPath, (p) => readFileSync(p, 'utf8'));
  if (r.missing.includes(cfgPath)) {
    log.error(`Konfiguration nicht gefunden: ${cfgPath}`);
    process.exit(78);
  }
  for (const m of r.missing) log.warn(`cfg per exec eingebunden, aber nicht lesbar: ${m}`);
  for (const [k, v] of r.vars) vars.set(k, v);
} else log.warn('ISLANDV_CFG nicht gesetzt – ohne Datenbank und Discord-Login (nur Regelwerk und Seite)');

// WEBHOST 18.12.2026: das Frontend liegt neben dist/web.js im Resource-Ordner (…/islandv/web), unabhängig vom Arbeitsordner
const builtWeb = join(__dirname, '..', 'web');
const config = loadWebConfig((k, d) => vars.get(k) ?? d, existsSync(join(builtWeb, 'index.html')) ? builtWeb : resolve('web/dist'));
const dbUrl = (vars.get('islandv_mysql') ?? '').trim();
const db = dbUrl ? Database.connect(dbUrl, 'web') : null;
if (!db) log.warn('islandv_mysql fehlt – Team und UCP aus');
if (!discordLoginConfigured(config)) log.warn('Discord-Login aus: islandv_discord_client_id/_secret fehlen oder ungültig');

const sessions = new SessionStore(SESSION_TTL_MS, Date.now, db, log);
setInterval(() => void sessions.prune(), 10 * 60_000).unref();

const server = createServer(createWebHandler({ config, db, sessions, fetch, log }));
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
server.listen(config.port, config.host, () => log.info(`Website läuft auf http://${config.host}:${config.port} (öffentlich: ${config.publicUrl})`));

const shutdown = () => {
  server.close();
  void (db?.close() ?? Promise.resolve()).finally(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
