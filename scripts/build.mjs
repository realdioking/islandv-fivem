import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';

const out = 'resources/[islandv]/islandv/dist';
mkdirSync(out, { recursive: true });
const common = { bundle: true, sourcemap: true, logLevel: 'info', legalComments: 'none' };

// Server: Node 22 in FXServer (fxmanifest: node_version '22'); mysql2 wird mitgebündelt.
await build({ ...common, entryPoints: ['src/server/main.ts'], outfile: `${out}/server.js`, platform: 'node', target: 'node22', format: 'cjs' });
// DISCORDBOT 17.12.2026: eigenständiger Discord-Bot (systemd-Dienst islandv-discord-bot auf dem VPS, Node 22+), nicht im FXServer geladen.
await build({ ...common, entryPoints: ['src/server/discord-bot/main.ts'], outfile: `${out}/discord-bot.js`, platform: 'node', target: 'node22', format: 'cjs' });
// WEBSITE 17.12.2026 (ADR-048): Website-Backend (Onepager/UCP), eigener Node-Prozess wie der Bot.
await build({ ...common, entryPoints: ['src/server/web/main.ts'], outfile: `${out}/web.js`, platform: 'node', target: 'node20', format: 'cjs' });
// Client: V8 im Spielclient, kein Node, kein DOM.
await build({ ...common, entryPoints: ['src/client/main.ts'], outfile: `${out}/client.js`, platform: 'neutral', target: 'es2020', format: 'iife', mainFields: ['module', 'main'] });
// UI-Brücke: wird von ui/src/main.js als erstes importiert.
await build({ ...common, sourcemap: false, entryPoints: ['src/ui-bridge/mp-shim.ts'], outfile: 'ui/src/externalJS/mp-shim.js', platform: 'browser', target: 'es2017', format: 'iife', banner: { js: '/* eslint-disable */\n/* Generiert aus src/ui-bridge/mp-shim.ts – nicht von Hand bearbeiten. */' } });
// Nur für lokale Node-Tests: das Repository nutzt "type": "module", die Bundles sind CommonJS.
import { writeFileSync } from 'node:fs';
writeFileSync(`${out}/package.json`, JSON.stringify({ type: 'commonjs' }) + '\n');
