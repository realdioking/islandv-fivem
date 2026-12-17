// WEBSITE: gemeinsame, einmal geladene Daten (Seiteneinstellungen, Serverstatus)
import { reactive } from 'vue';
import { getJson } from './api';

const site = reactive({ connectUrl: '', discordInvite: '', loginAvailable: false, loaded: false });
const server = reactive({ online: false, players: 0, maxPlayers: 0, loaded: false });
let started = false;

function start() {
  if (started) return;
  started = true;
  getJson('/api/site')
    .then((d) => Object.assign(site, d))
    .catch(() => undefined)
    .finally(() => (site.loaded = true));
  getJson('/api/server')
    .then((d) => Object.assign(server, d))
    .catch(() => undefined)
    .finally(() => (server.loaded = true));
}

export function useSite() {
  start();
  return site;
}
export function useServer() {
  start();
  return server;
}

const stats = reactive({ accounts: 0, characters: 0, factions: 0, team: 0, loaded: false, ok: false });
let statsStarted = false;
export function useStats() {
  if (!statsStarted) {
    statsStarted = true;
    getJson('/api/stats')
      .then((d) => Object.assign(stats, d, { ok: true }))
      .catch(() => undefined)
      .finally(() => (stats.loaded = true));
  }
  return stats;
}
