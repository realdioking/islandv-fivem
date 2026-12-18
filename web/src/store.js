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

/** WEBHEAD 18.12.2026: Anmeldung (/api/me) einmal für Kopfzeile und UCP; state: idle | loading | guest | user */
const session = reactive({ state: 'idle', me: null });
let sessionLoad = null;
export function loadSession(force = false) {
  if (sessionLoad && !force) return sessionLoad;
  if (!session.me) session.state = 'loading';
  sessionLoad = getJson('/api/me')
    .then((d) => {
      session.me = d;
      session.state = 'user';
    })
    .catch(() => {
      session.me = null;
      session.state = 'guest';
    });
  return sessionLoad;
}
export function useSession() {
  if (session.state === 'idle') void loadSession();
  return session;
}
export function clearSession() {
  session.me = null;
  session.state = 'guest';
  sessionLoad = Promise.resolve();
}
/** Anzeigename: erster Charakter (Vor- und Nachname), sonst Accountname */
export function displayName(me) {
  return me?.characters?.[0]?.name || me?.account?.name || '';
}
/** Profilbild: Anfangsbuchstaben von Vor- und Nachname (z. B. „Lena Hoffmann“ → „LH“) */
export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const a = parts[0][0], b = parts.length > 1 ? parts[parts.length - 1][0] : parts[0][1] ?? '';
  return (a + b).toUpperCase();
}
/** ACP sichtbar, wenn der Account einen Adminrang oder eine Zusatzrolle hat (wie bisher „Zum ACP“ im UCP) */
export const canAcp = (me) => !!(me?.account?.rank || me?.account?.roles?.length);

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
