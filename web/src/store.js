// WEBSITE: gemeinsame, einmal geladene Daten (Seiteneinstellungen, Serverstatus)
import { reactive } from 'vue';
import { getJson } from './api';

const site = reactive({ connectUrl: '', discordInvite: '', loginAvailable: false, season: null, loaded: false });
const SEASONS = ['halloween', 'weihnachten', 'ostern'];

/** Feiertags-Design: vom Backend nach Datum; ?saison=… zeigt eines zur Vorschau (nur Optik), ?saison=aus schaltet ab */
function applySeason() {
  const q = new URLSearchParams(location.search).get('saison');
  if (q === 'aus') site.season = null;
  else if (SEASONS.includes(q)) site.season = q;
  else if (!SEASONS.includes(site.season)) site.season = null;
  if (site.season) document.documentElement.dataset.season = site.season;
  else delete document.documentElement.dataset.season;
}
const server = reactive({ online: false, players: 0, maxPlayers: 0, loaded: false });
let started = false;

function start() {
  if (started) return;
  started = true;
  getJson('/api/site')
    .then((d) => Object.assign(site, d))
    .catch(() => undefined)
    .finally(() => {
      applySeason();
      site.loaded = true;
    });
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
