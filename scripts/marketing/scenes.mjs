// SNEAKPEEK 18.12.2026: Szenen für scripts/marketing/shoot.mjs – je Woche der Release-Kampagne ein Bild.
// Alle Namen, Zahlen und Kennzeichen sind erfundene Beispielwerte (keine echten Spieler). `setup` läuft im Browser nach
// dem Laden (async), `before` vor dem Laden der Seite (z. B. Attrappen für die Website-API).
// UI-Vorschau mit Fensterregister und HUD, aber ohne Beispielfenster (w=Szene gibt es nicht: nur eine Vue-Warnung in der
// Konsole) – das Fenster öffnet `setup` mit eigenen Daten
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const OUT_DIR = resolve(import.meta.dirname, '..', '..', 'docs', 'marketing', 'kampagne', 'sneakpeeks');
// Design der Spiel-UI: Standard „alt“ (Standard-Design im Spiel); ISLANDV_PEEK_THEME=new für das neue Design
const THEME = process.env.ISLANDV_PEEK_THEME === 'new' ? 'new' : 'old';
const UI = `http://localhost:5173/?design=1&theme=${THEME}&w=Szene`;
const WEB = 'http://localhost:8090';

const wait = (ms) => `await new Promise((r) => setTimeout(r, ${ms}));`;
/** Vue-Komponente unterhalb des Fensterregisters nach Namen suchen */
const FIND = `const find = (vm, n) => { if ((vm.$options.name || '') === n) return vm; for (const c of vm.$children) { const r = find(c, n); if (r) return r } return null };`;
/** Fenster der Spiel-UI mit eigenen Daten öffnen */
const showWindow = (name, data) => `window.components.Windows.show(${JSON.stringify(name)}, ${JSON.stringify(data == null ? null : JSON.stringify(data))}); ${wait(900)}`;
/** HUD der Startseite ausblenden (für Fenster-Aufnahmen ohne HUD) */
const HIDE_HUD = `const hs = document.createElement('style'); hs.textContent = '.hud_container,.hud,#hud{display:none!important}'; document.head.appendChild(hs);`;

/** Dateinamen der Einzelbilder (für die Collage) */
const SHOTS = ['01-charakter-editor', '02-inventar', '03-wo-ist', '04-streifen', '05-absturz', '06-rennen', '07-ucp'];
const readPng = (n) => `data:image/png;base64,${readFileSync(join(OUT_DIR, n + '.png')).toString('base64')}`;

const item = (id, image, name, amount, weight = 0.5) => ({ id, image, name, weight, amount, usable: true });

const INVENTORY = (() => {
  const bag = [
    item(1, 'consumable/medicKit.svg', 'Verbandskasten', 2, 1),
    item(2, 'consumable/armor.svg', 'Schutzweste', 1, 3),
    item(3, 'consumable/repkit.svg', 'Reparaturkit', 1, 2),
    item(4, 'eat/burger.svg', 'Burger', 4),
    item(5, 'drink/water.svg', 'Wasser', 6),
    item(6, 'drink/coffee.svg', 'Kaffee', 2),
    item(7, 'eat/hotdog.svg', 'Hotdog', 3),
    item(8, 'consumable/gps.svg', 'GPS', 1, 0.3),
    item(9, 'consumable/portemonnaie.svg', 'Portemonnaie', 1, 0.2),
    item(10, 'consumable/cigpack.svg', 'Zigaretten', 1, 0.1),
  ];
  const trunk = [
    item(11, 'case/chest.svg', 'Werkzeugkiste', 1, 8),
    item(12, 'drink/beer.svg', 'Bier', 6, 0.5),
    item(13, 'drink/cola.svg', 'Cola', 12),
    item(14, 'eat/pizza.svg', 'Pizza', 3, 1),
    item(15, 'backpack/military.svg', 'Militärtasche', 1, 2),
  ];
  // Schnellplätze 1–3 (Slots 0–2): Verbandskasten, Weste, Reparaturkit; Rest ab Slot 4
  const slots = [0, 1, 2, 4, 5, 6, 8, 9, 10, 12];
  return {
    inventoryItems: bag, maxInventoryWeight: 25,
    trunk: true, trunkItems: trunk, trunkMaxWeight: 60,
    money: 2500, type: -1, ownInventory: true, accID: -1,
    slotLayouts: { inventory: { limit: 24, quick: 3, quickFrom: 0, columns: 4, stacks: bag.map((it, i) => [slots[i], it.id, it.amount]) } },
  };
})();

const WHEREIS = {
  people: [
    { id: 1, name: 'Lena Hoffmann', x: -1100, y: -700, online: true, signal: 3, accepted: true },
    { id: 2, name: 'Marco Rossi', x: 350, y: -180, online: true, signal: 2, accepted: true },
    { id: 3, name: 'Jay Carter', x: 1650, y: 2550, online: true, signal: 1, accepted: true },
  ],
  sharing: [{ id: 1, name: 'Lena Hoffmann', number: 5551234, accepted: true }, { id: 2, name: 'Marco Rossi', number: 5559876, accepted: true }],
  self: { x: -250, y: -620 }, maxShares: 20, interval: 5,
};

const STREIFEN_OVERVIEW = {
  defcon: 3, canSetDefcon: true,
  clearance: { active: true, by: 'DEFCON 3', since: '18.12.2026 21:42', canManage: true, locked: false, minRank: 8 },
  rows: [
    { id: 1, label: 'SAMD', duty: 6, leitstelle: true, number: '914' },
    { id: 2, label: 'SAPD', duty: 14, leitstelle: true, number: '911' },
    { id: 3, label: 'FIB', duty: 3, leitstelle: false, number: '912' },
    { id: 4, label: 'DMV', duty: 2, leitstelle: false, number: '915' },
    { id: 6, label: 'GOV', duty: 2, leitstelle: true, number: '910' },
    { id: 7, label: 'U.S.ARMY', duty: 9, leitstelle: true, number: '913' },
    { id: 99, label: 'Special Units', duty: 4, leitstelle: true, number: '999' },
  ],
};

/** UCP der Website mit Beispiel-Account (Attrappe für /api/me und /api/ucp/*; ändert nichts am Server) */
const UCP_ME = {
  discord: { name: 'lena.h', avatar: null },
  account: { id: 1, name: 'Lena', registered: '2026-12-01 18:00:00', rank: null, roles: [], warns: 0, maxCharacters: 2, ban: null, warnList: [] },
  characters: [{
    id: 7, name: 'Lena Hoffmann', level: 4, cash: 3250, bank: 48600, fraction: 'SAMD', fractionRank: 3,
    created: '2026-12-01 18:12:00', lastLogin: '2026-12-18 21:30:00',
    vehicles: [{ name: 'Asea', plate: 'LH 2026', inGarage: true, km: 1840 }, { name: 'Sultan', plate: 'IV 777', inGarage: false, km: 5230 }],
    houses: [{ id: 412, relation: 'Eigentümer' }],
    exp: 9, paydaySeconds: 1260, position: { x: 310, y: -590, z: 43 },
    phone: 5551234, job: null, business: null, partner: null, inPrison: false,
    status: { health: 100, food: 82, thirst: 74 }, licenses: ['Führerschein', 'Motorradführerschein', 'Erste Hilfe'],
  }],
};
const UCP_LIVE = { expPerLevel: 3, paydayInterval: 3600, online: [{ id: 7, level: 4, exp: 9, paydaySeconds: 1260, position: { x: 310, y: -590, z: 43 } }] };
const UCP_FETCH_MOCK = `(() => {
  const real = window.fetch.bind(window);
  const data = { '/api/me': ${JSON.stringify(UCP_ME)}, '/api/ucp/live': ${JSON.stringify(UCP_LIVE)} };
  window.fetch = (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    const body = data[url.pathname];
    if (body) return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    return real(input, init);
  };
})();`;

export const SCENES = [
  {
    no: 1, name: 'charakter-editor', title: 'Der neue Charakter-Editor', subtitle: 'Große Farbfelder für Haare, Bart und Makeup – mit Erst- und Zweitfarbe',
    url: UI.replace("w=Szene", "w=CreateChar"),
    setup: `${FIND} const all = []; const walk = (v) => { all.push(v); v.$children.forEach(walk) }; walk(window.components.Windows);
      const cc = all.find((v) => v.$options.methods && v.$options.methods.tab && 'beautifyCharakter' in v); if (cc) cc.tab('hairy'); ${wait(700)}`,
  },
  {
    no: 2, name: 'inventar', title: 'Ordnung im Rucksack', subtitle: 'Slot-Inventar mit Schnellplätzen, Gewicht und Kofferraum daneben',
    url: UI,
    setup: `${HIDE_HUD} ${showWindow('Inventory', INVENTORY)}`,
  },
  {
    no: 3, name: 'wo-ist', title: '„Wo ist?“', subtitle: 'Freunde teilen ihren Standort – nur, wenn beide zustimmen',
    url: UI,
    setup: `${HIDE_HUD} ${showWindow('Smartphone', null)} ${FIND}
      const p = find(window.components.Windows, 'Smartphone'); p.show('whereis'); ${wait(700)}
      const w = find(p, 'whereis'); w.setWhereis(${JSON.stringify(WHEREIS)}); w.style = 'sat'; ${wait(500)}
      const st = document.createElement('style');
      st.textContent = '.sp_pos{position:fixed!important;left:50%!important;top:50%!important;right:auto!important;bottom:auto!important;transform:translate(-50%,-50%) scale(1.75)!important}';
      document.head.appendChild(st);
      for (const el of document.querySelectorAll('*')) if (el.children.length === 0 && el.textContent.trim() === 'Raster ohne Kartenbild') el.style.display = 'none';`,
  },
  {
    no: 4, name: 'streifen', title: 'Streifen-Übersicht', subtitle: 'Alle Behörden auf einen Blick: Dienststärke, Leitstellen, DEFCON und Freigaben',
    url: UI,
    setup: `${HIDE_HUD} ${showWindow('Laptop', [{ id: 3, appName: 'Streifen', page: 'STREIFENAPP', icon: 'streifen.svg' }])} ${FIND}
      const l = find(window.components.Windows, 'Laptop'); l.openApp('STREIFENAPP'); ${wait(900)}
      const s = find(window.components.Windows, 'STREIFENAPP');
      s.setContexts({ ownFraction: 2, current: 2, contexts: [{ id: 2, label: 'SAPD' }, { id: 7, label: 'U.S.ARMY' }, { id: 99, label: 'Special Units' }] });
      s.setOverview(${JSON.stringify(STREIFEN_OVERVIEW)}); s.showOverview = true; ${wait(500)}`,
  },
  {
    no: 5, name: 'absturz', title: 'Abgestürzt.', subtitle: 'Militärflugzeug oder Helikopter – wer zuerst da ist, sichert die Ladung',
    url: UI,
    setup: `window.components.Announce.addNotification(JSON.stringify({ sender: 'Militärflugzeug-Absturz', text: 'Ein Militärflugzeug ist abgestürzt!', time: 600000, color: '#b5651d' })); ${wait(800)}
      const st = document.createElement('style'); st.textContent = '.announce_list{zoom:1.9}'; document.head.appendChild(st); ${wait(300)}`,
  },
  {
    no: 6, name: 'rennen', title: 'Rundenzeit läuft', subtitle: 'Zeitfahren mit Checkpoints, Saison-Wertung und Bestenliste',
    url: UI,
    setup: `const rh = window.components.RaceHud;
      rh.setData(JSON.stringify({ state: 'running', name: 'Vinewood Hills Sprint', total: 18, cp: 11, lap: 2, laps: 3, elapsed: 83420, note: 'Bestzeit: 2:04.310' })); ${wait(400)}
      rh.clearTimers(); rh.now = rh.startedAt + 83420; ${wait(200)}
      const st = document.createElement('style'); st.textContent = '.rh_box{position:fixed!important;left:50%!important;top:46%!important;right:auto!important;transform:translate(-50%,-50%) scale(2.6)!important}'; document.head.appendChild(st); ${wait(300)}`,
  },
  {
    no: 7, name: 'ucp', title: 'Dein Account im Browser', subtitle: 'Charaktere, Visum, Payday-Countdown, Fahrzeuge und Häuser – auch ohne einzuloggen',
    url: `${WEB}/ucp`, ui: false, before: UCP_FETCH_MOCK, loadMs: 3500,
  },
  {
    // Collage aus den Bildern 1–7 (entstehen im selben Lauf davor; ohne Titelbalken der Einzelbilder)
    no: 8, name: 'willkommen', title: 'Willkommen zurück auf IslandV', subtitle: 'Alles neu, alles drin – bald geht es los. Alle Infos im Discord',
    url: 'about:blank', ui: false, loadMs: 300,
    setup: () => {
      const tiles = SHOTS.map((n) => `<div style="overflow:hidden;border-radius:8px;min-height:0;box-shadow:0 8px 28px rgba(0,0,0,.6);border:1px solid rgba(255,255,255,.08)"><img src="${readPng(n)}" style="width:100%;display:block;aspect-ratio:1920/896;object-fit:cover;object-position:50% 0"></div>`).join('')
        // 8. Kachel: Logo statt eines Bildes
        + `<div style="grid-column:span 2;display:flex;align-items:center;justify-content:center;border-radius:8px;background:rgba(14,19,24,.82);border:1px solid #4f6c82"><img src="data:image/webp;base64,${readFileSync(resolve(OUT_DIR, '..', '..', '..', '..', 'web', 'public', 'logo-islandv.webp')).toString('base64')}" style="height:72%"></div>`;
      return `const app = document.createElement('div'); app.id = 'app';
        app.innerHTML = ${JSON.stringify(`<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:22px;padding:30px 46px;height:100%;align-content:center;box-sizing:border-box">${tiles}</div>`)};
        document.body.style.margin = '0'; document.body.appendChild(app);
        const st = document.createElement('style'); st.textContent = '#app{box-shadow:none!important;background:transparent!important}'; document.head.appendChild(st); ${wait(600)}`;
    },
  },
];
