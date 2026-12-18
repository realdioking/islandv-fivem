// SNEAKPEEK 18.12.2026: Szenen für scripts/marketing/shoot.mjs – je Woche der Release-Kampagne drei Bilder (week 1–8,
// part 1–3; Betreiber: „pro changelog 3 sneak peeks … hauptsache es gehört zum changelog“). Datei: woche-WW-P-name.png.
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
/** Bild 1 der Wochen 1–7 (für die Collage in Woche 8) */
const SHOTS = ['woche-01-1-charakter-editor', 'woche-02-1-inventar', 'woche-03-1-wo-ist', 'woche-04-1-streifen', 'woche-05-1-absturz', 'woche-06-1-rennen', 'woche-07-1-ucp'];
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
  // Schnellplätze wie im Spiel in der zweiten Reihe (Plätze 5–7 = Slots 4–6): Verbandskasten, Weste, Reparaturkit
  const slots = [4, 5, 6, 0, 1, 2, 8, 9, 10, 12];
  return {
    inventoryItems: bag, maxInventoryWeight: 25,
    trunk: true, trunkItems: trunk, trunkMaxWeight: 60,
    money: 2500, type: -1, ownInventory: true, accID: -1,
    slotLayouts: {
      inventory: { limit: 24, quick: 3, quickFrom: 4, columns: 4, stacks: bag.map((it, i) => [slots[i], it.id, it.amount]) },
      // 18.12.2026 (Betreiber: „das fahrzeug inventory keine slots?“): Kofferraum ebenfalls als Slot-Raster
      trunk: { limit: 24, quick: 0, quickFrom: 0, columns: 4, stacks: trunk.map((it, i) => [[0, 1, 2, 4, 5][i], it.id, it.amount]) },
    },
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

/** Handy mit geöffneter App (Komponente = App-Name), in der Bildmitte vergrößert wie bei „Wo ist?“ */
const PHONE_BIG = `const st = document.createElement('style');
  st.textContent = '.sp_pos{position:fixed!important;left:50%!important;top:50%!important;right:auto!important;bottom:auto!important;transform:translate(-50%,-50%) scale(1.75)!important}';
  document.head.appendChild(st);`;
const phoneApp = (app, js) => `${HIDE_HUD} ${showWindow('Smartphone', null)} ${FIND}
  const p = find(window.components.Windows, 'Smartphone'); p.show(${JSON.stringify(app)}); ${wait(700)}
  const a = find(p, ${JSON.stringify(app)}); ${js} ${wait(500)} ${PHONE_BIG}`;
/** Laptop mit genau einer App öffnen; `s` ist danach die App-Komponente */
const laptopApp = (entry, js) => `${HIDE_HUD} ${showWindow('Laptop', [entry])} ${FIND}
  const l = find(window.components.Windows, 'Laptop'); l.openApp(${JSON.stringify(entry.page)}); ${wait(900)}
  // einige Apps (SUPPORT, DARKNET, LSMC …) haben ein eigenes id="app" – das Rahmen-CSS von shoot.mjs (#app) träfe sonst auch sie
  for (const el of document.querySelectorAll('.lap_pos #app')) el.removeAttribute('id');
  const s = find(window.components.Windows, ${JSON.stringify(entry.page)}); ${js} ${wait(600)}`;

/** Woche 1: Charakterauswahl (Serverform { characters, maxCharacters, canCreate }) */
const CHARSELECT = {
  characters: [
    { id: 7, name: 'Lena Hoffmann', money: 3250, moneyBank: 48600, level: 4, exp: 9, cloth: [], gender: false, skin: { mother: 21, father: 3, shape: 0.5, skin: 0.25, hairPrimary: 2, hairSecondary: 3, eyeColor: 4 } },
    { id: 12, name: 'Marco Rossi', money: 870, moneyBank: 12400, level: 2, exp: 3, cloth: [], gender: true, skin: { mother: 4, father: 12, shape: 0.6, skin: 0.4, hairPrimary: 1, hairSecondary: 1, eyeColor: 2 } },
  ],
  maxCharacters: 3, canCreate: true,
};

/** Woche 1: Funk-HUD (voice_radio: Sprecher im eigenen Kanal, Farbe = Fraktionsfarbe) */
const FUNK_SPEAKERS = {
  speakers: [
    { id: 1, name: 'Lena Hoffmann', leader: true, talking: true, color: '#e5533b' },
    { id: 2, name: 'Marco Rossi', talking: true, stay: true, color: '#e5533b' },
    { id: 3, name: 'Jay Carter', talking: false, color: '#e5533b' },
  ],
  hud: { hold: 600000, fade: 600 },
};

/** Woche 2: Tausch Zug um Zug (economy/trade.ts → trade_update) */
const TRADE = {
  me: { name: 'Lena Hoffmann', items: [{ id: 2, name: 'Schutzweste', amount: 1 }, { id: 3, name: 'Reparaturkit', amount: 2 }, { id: 6, name: 'Kaffee', amount: 4 }], cash: 1500, ready: true, confirmed: false },
  other: { name: 'Marco Rossi', items: [{ id: 21, name: 'Angel', amount: 1 }, { id: 22, name: 'Forelle', amount: 6 }, { id: 23, name: 'Hecht', amount: 2 }, { id: 24, name: 'Bier', amount: 6 }], cash: 2500, ready: true, confirmed: false },
  inventory: [
    { id: 1, name: 'Verbandskasten', amount: 2, offered: 0 },
    { id: 2, name: 'Schutzweste', amount: 0, offered: 1 },
    { id: 3, name: 'Reparaturkit', amount: 1, offered: 2 },
    { id: 4, name: 'Burger', amount: 4, offered: 0 },
    { id: 5, name: 'Wasser', amount: 6, offered: 0 },
    { id: 6, name: 'Kaffee', amount: 0, offered: 4 },
    { id: 7, name: 'Hotdog', amount: 3, offered: 0 },
    { id: 8, name: 'GPS', amount: 1, offered: 0 },
  ],
  cashHand: 3250, bothReady: true,
};

/** Woche 2: Laden mit vielen Item-Icons */
const SHOP = {
  shopID: 5, shopName: '24/7 Vinewood',
  shopItems: [
    ['drink/water.svg', 'Wasser', 5, 0.5], ['drink/cola.svg', 'Cola', 6, 0.5], ['drink/coffee.svg', 'Kaffee', 8, 0.3], ['drink/Sprite.svg', 'Sprite', 6, 0.5],
    ['eat/burger.svg', 'Burger', 12, 0.5], ['eat/hotdog.svg', 'Hotdog', 9, 0.4], ['eat/doener.svg', 'Döner', 14, 0.6], ['eat/chips.svg', 'Chips', 4, 0.2],
    ['eat/donat.svg', 'Donut', 5, 0.2], ['eat/brezel.svg', 'Brezel', 4, 0.2], ['consumable/medicKit.svg', 'Verbandskasten', 250, 1], ['consumable/repkit.svg', 'Reparaturkit', 400, 2],
    ['consumable/gps.svg', 'GPS', 300, 0.3], ['consumable/cigpack.svg', 'Zigaretten', 15, 0.1], ['tools/lighter.svg', 'Feuerzeug', 3, 0.05], ['other/smartphone.svg', 'Smartphone', 450, 0.1],
  ].map(([image, name, price, weight], i) => ({ id: 100 + i, amount: 0, image, name, price, weight })),
};

/** Woche 3: IslaPic (Laptop-App SOCIAL) */
const ISLAPIC_ME = {
  profile: { handle: 'lena.h', displayName: 'Lena Hoffmann', bio: 'Vinewood · Kaffee · schnelle Autos', avatar: 3, notify: true, showAchievements: true },
  banned: '', limits: { postMax: 280, commentMax: 200, bioMax: 160, nameMin: 2, nameMax: 32, handleMin: 3, handleMax: 20, reasonMax: 255, banMaxDays: 365 },
  canModerate: false, canBan: false, upload: { enabled: true, maxKb: 1024, maxEdge: 1280, base: '' }, canDeletePhotos: false, accounts: [], acting: null,
};
const ISLAPIC_FEED = {
  mode: 'following', pageSize: 20,
  posts: [
    { id: 1, handle: 'marco.rossi', displayName: 'Marco Rossi', avatar: 5, image: 4, text: 'Sonnenuntergang am Pier – bester Feierabend der Woche 🌅', location: 'Del Perro Pier', likes: 48, liked: true, comments: 3, createdAt: 'vor 12 Min.', own: false },
    { id: 2, handle: 'beanmachine', displayName: 'Bean Machine', avatar: 7, image: 2, text: 'Neue Wintersorte ab heute: Zimt-Latte. Kommt vorbei!', location: 'Vinewood Blvd', likes: 31, liked: false, comments: 5, createdAt: 'vor 40 Min.', own: false, org: 'business' },
    { id: 3, handle: 'jay.carter', displayName: 'Jay Carter', avatar: 2, image: 6, text: 'Neue Bestzeit am Vinewood Hills Sprint 🏁', location: 'Vinewood Hills', likes: 22, liked: false, comments: 2, createdAt: 'vor 2 Std.', own: false },
  ],
};
const ISLAPIC_COMMENTS = {
  postId: 1,
  comments: [
    { id: 1, handle: 'lena.h', displayName: 'Lena Hoffmann', avatar: 3, text: 'Traumhaft! Nächstes Mal komme ich mit 😍', createdAt: 'vor 10 Min.', own: true, canDelete: true },
    { id: 2, handle: 'jay.carter', displayName: 'Jay Carter', avatar: 2, text: 'Wo genau warst du da?', createdAt: 'vor 8 Min.', own: false, canDelete: false },
    { id: 3, handle: 'marco.rossi', displayName: 'Marco Rossi', avatar: 5, text: 'Ganz vorne am Ende vom Pier 👍', createdAt: 'vor 6 Min.', own: false, canDelete: false },
  ],
};

/** Woche 3: Kalender (events/calendar.ts calendarData; Freitag, 18.12.2026) */
const CALENDAR = {
  season: { name: 'Winter', start: '2026-12-01', end: '2026-12-31', daysLeft: 13 },
  previewDays: 7, reminder: { on: true, minutes: 15, max: 120 }, canManage: false,
  items: [
    { id: 0, key: 'advent@1', title: 'Adventskalender', description: 'Jeden Tag ein Geschenk am Adventskalender.', category: 'event', categoryLabel: 'Event', range: 'Fr 18.12. – Do 24.12.', running: true, location: '', hasPos: false, effect: '', recurrence: '' },
    { id: 0, key: 'lottery@1', title: 'Lotto-Ziehung', description: 'Staatslotterie – Lose am Lotto-Stand am Würfelpark.', category: 'info', categoryLabel: 'Info', range: 'Fr 18.12. 20:00', running: false, location: 'Würfelpark', hasPos: false, effect: '', recurrence: '' },
    { id: 4, key: 'e4@1', title: 'Team-Event: Autokorso durch Vinewood', description: 'Treffpunkt am Würfelpark, danach gemeinsame Fahrt durch Vinewood.', category: 'party', categoryLabel: 'Party', range: 'Sa 19.12. 20:00–22:00', running: false, location: 'Würfelpark', hasPos: true, effect: 'Doppel-Payday ×2', recurrence: 'einmalig' },
    { id: 5, key: 'e5@1', title: 'Angel-Wettbewerb am Alamo-See', description: 'Wer fängt den größten Fisch?', category: 'contest', categoryLabel: 'Wettbewerb', range: 'So 20.12. 18:00–20:00', running: false, location: 'Alamo-See', hasPos: true, effect: '', recurrence: 'einmalig' },
    { id: 0, key: 'xmas@1', title: 'Weihnachten', description: 'Schnee in der ganzen Stadt.', category: 'event', categoryLabel: 'Event', range: 'Do 24.12. ganztägig', running: false, location: '', hasPos: false, effect: '', recurrence: '' },
  ],
};

/** Woche 4: Justiz-App – Durchsuchungsbeschlüsse aus Sicht der Justiz (GOV) */
const JUSTICE_BASE = {
  me: { canSetBail: true, canLicense: true, canApprove: true, canRequest: false, canViewWarrants: true },
  license: null, lawyers: [], myLawyers: [], clients: [],
  limits: { bailMax: 250000, bailMinRemaining: 10, bailReasonMax: 500, lawyerMaxDays: 90, mandateDays: 7, searchMinutes: 120, searchReasonMin: 10, searchReasonMax: 1000, noteMax: 500, revokeReasonMax: 255 },
};
const JUSTICE_WARRANTS = [
  { id: 14, kind: 'house', target: 'Haus 412', state: 'pending', requestedBy: 'Marco Rossi (SAPD)', requestedAt: '18.12.2026 21:05', reason: 'Zeugenaussage und Observation: Verdacht auf Lagerung gestohlener Schmuckstücke aus dem Einbruch vom 17.12. in Rockford Hills.', decidedBy: '', decidedAt: '', validUntil: '', note: '' },
  { id: 13, kind: 'vehicle', target: 'Fahrzeug IV 777', state: 'approved', requestedBy: 'Jay Carter (FIB)', requestedAt: '18.12.2026 19:40', reason: 'Fahrzeug wurde beim Überfall auf den 24/7 in Sandy Shores als Fluchtwagen genutzt.', decidedBy: 'Lena Hoffmann', decidedAt: '18.12.2026 19:52', validUntil: '18.12.2026 21:52', note: '' },
  { id: 12, kind: 'storage', target: 'Lagerhalle 3', state: 'rejected', requestedBy: 'Marco Rossi (SAPD)', requestedAt: '17.12.2026 22:10', reason: 'Anonymer Hinweis auf Schwarzgeld in der Lagerhalle.', decidedBy: 'Lena Hoffmann', decidedAt: '17.12.2026 22:31', validUntil: '', note: 'Ein anonymer Hinweis allein reicht nicht – bitte weitere Ermittlungsergebnisse nachreichen.' },
];

/** Woche 4: Dienstzeiten (Leitungsansicht, server/laptop/duty-time.ts; Minuten) */
const DUTYTIME = {
  fractionLabel: 'SAPD', isLeader: true, minHours: 5, weekStart: '14.12.2026',
  own: { week: 742, lastWeek: 1105, month: 2390 },
  ownSessions: [
    { start: '18.12.2026 19:02', end: '', running: true, special: false, active: 96, afk: 0 },
    { start: '17.12.2026 18:30', end: '17.12.2026 22:41', special: false, active: 238, afk: 13 },
  ],
  members: [
    { id: 1, name: 'Lena Hoffmann', rank: 10, week: 742, lastWeek: 1105, month: 2390, lastSeen: '18.12.2026 21:40', onDuty: true, online: true },
    { id: 2, name: 'Marco Rossi', rank: 7, week: 615, lastWeek: 880, month: 1960, lastSeen: '18.12.2026 21:38', onDuty: true, online: true },
    { id: 3, name: 'Jay Carter', rank: 5, week: 488, lastWeek: 702, month: 1544, lastSeen: '18.12.2026 21:12', onDuty: false, online: true },
    { id: 4, name: 'Sofia Wagner', rank: 4, week: 361, lastWeek: 455, month: 1210, lastSeen: '18.12.2026 17:05', onDuty: false, online: false },
    { id: 5, name: 'Tom Becker', rank: 2, week: 214, lastWeek: 330, month: 640, lastSeen: '16.12.2026 23:48', onDuty: false, online: false },
    { id: 6, name: 'Nina Kaya', rank: 1, week: 95, lastWeek: 180, month: 275, lastSeen: '15.12.2026 20:10', onDuty: false, online: false },
  ],
};

/** Woche 5: Auftragsbrett (crime/contracts) */
const CONTRACTS = {
  info: { alias: 'Nachtfalke', feePercent: 10, minReward: 500, maxReward: 1000000, minHours: 1, maxHours: 72, maxTakers: 3, maxOpen: 3, maxAccepted: 3, bank: 48600, cash: 3250, text: { titleMin: 3, titleMax: 60, descMin: 10, descMax: 600, messageMax: 300, reasonMin: 3, reasonMax: 255 } },
  board: [
    { id: 31, title: 'Fahrer für eine nächtliche Tour', description: 'Suche erfahrenen Fahrer mit schnellem Wagen. Treffpunkt und Ziel per Nachricht. Keine Fragen.', reward: 15000, netEach: 13500, takers: 0, maxTakers: 1, poster: 'Schattenwolf', expiresAt: '19.12.2026 23:00', status: 'open' },
    { id: 30, title: 'Ware von Paleto nach Los Santos', description: 'Drei Kisten, diskreter Transport. Bezahlung nach Übergabe.', reward: 24000, netEach: 10800, takers: 1, maxTakers: 2, poster: 'Grauer Fuchs', expiresAt: '20.12.2026 18:00', status: 'open' },
    { id: 29, title: 'Informationen über einen Geschäftsmann', description: 'Wann verlässt er sein Büro in Rockford Hills? Fotos und Uhrzeiten genügen.', reward: 6000, netEach: 5400, takers: 0, maxTakers: 1, poster: 'Kobra', expiresAt: '19.12.2026 12:00', status: 'open' },
    { id: 28, title: 'Ersatzteile für eine Werkstatt', description: 'Brauche Teile von drei bestimmten Fahrzeugen. Liste per Nachricht.', reward: 9000, netEach: 4050, takers: 1, maxTakers: 2, poster: 'Nachteule', expiresAt: '21.12.2026 20:00', status: 'open' },
    { id: 27, title: 'Begleitschutz für eine Übergabe', description: 'Zwei Leute, die ruhig bleiben, wenn es laut wird. Dauer ca. eine Stunde.', reward: 12000, netEach: 5400, takers: 0, maxTakers: 2, poster: 'Schattenwolf', expiresAt: '19.12.2026 22:00', status: 'open' },
    { id: 26, title: 'Schlüssel nachmachen lassen', description: 'Ich habe einen Abdruck, brauche jemanden mit Kontakten zum Schlüsseldienst.', reward: 3500, netEach: 3150, takers: 0, maxTakers: 1, poster: 'Kobra', expiresAt: '20.12.2026 12:00', status: 'open' },
  ],
  posted: [], taken: [],
};

/** Woche 5: Hehler-Menü (crime/fence.ts fenceMenu mit Standardpreisen und -Tageslimit) – 18.12.2026 statt zweitem Inventar-Bild */
const FENCE_MENU = {
  windowTitle: 'Hehler',
  options: [
    { id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' },
    { id: 1, title: 'Halskette verkaufen', description: '800 $ je Stück · du hast 4', function: 'x' },
    { id: 2, title: 'Ring verkaufen', description: '550 $ je Stück · du hast 7', function: 'x' },
    { id: 3, title: 'Armbanduhr verkaufen', description: '650 $ je Stück · du hast 5', function: 'x' },
    { id: 4, title: 'Luxusuhr verkaufen', description: '2.500 $ je Stück · du hast 2', function: 'x' },
    { id: 5, title: 'Goldbarren verkaufen', description: '6.000 $ je Stück · du hast 0', function: 'x' },
    { id: 6, title: 'Wertpapiere verkaufen', description: '6.800 $ je Stück · du hast 0', function: 'x' },
    { id: 7, title: 'Tageslimit', description: 'Heute nehme ich dir noch Ware für 25.000 $ ab.', function: 'x' },
  ],
};

/** Woche 6: Staatslotterie (economy/lottery.ts lotteryInfo, Standardwerte) */
const LOTTERY = {
  available: true, jackpot: 1250000, nextDraw: '18.12.2026 20:00', schedule: 'täglich um 20:00 Uhr', own: 1, maxTickets: 1, price: 50000, winChance: 25,
  salesOpen: true, sales: 'Lose gibt es täglich von 19:00 bis 20:00 Uhr am Lotto-Stand am Würfelpark. Bezahlt wird bar oder mit Karte.',
  lastResult: 'Ziehung vom 17.12.2026 20:00: kein Gewinner, 1.075.000 $ übertragen.',
};

/** Woche 6: Wettbewerbe Angeln & Jagd (economy/competitions.ts) */
const COMPETITIONS = {
  enabled: true, prizes: [5000, 2500, 1000], minParticipants: 3,
  week: {
    label: '14.12.–20.12.2026', ends: 'So 20.12. 23:59',
    boards: [
      { category: 'fishBiggest', label: 'Größter Fisch', own: { place: 2, value: '7,40 kg' }, participants: 23, top: [
        { place: 1, name: 'Marco Rossi', value: '9,85 kg', own: false }, { place: 2, name: 'Lena Hoffmann', value: '7,40 kg', own: true },
        { place: 3, name: 'Jay Carter', value: '6,95 kg', own: false }, { place: 4, name: 'Sofia Wagner', value: '5,20 kg', own: false },
        { place: 5, name: 'Tom Becker', value: '4,75 kg', own: false },
      ] },
      { category: 'fishCount', label: 'Meiste Fische', own: null, participants: 23, top: [] },
      { category: 'huntPoints', label: 'Jagdpunkte', own: null, participants: 11, top: [] },
    ],
  },
  tournament: null, season: null, seasonPrizes: [], lastSeason: null,
  allTime: { boards: [] },
};

/** Woche 7: Support-Ticket mit Kontext und Verlauf (laptop/support-tickets.ts) */
const SUPPORT_TICKETS = {
  me: 1, canNotes: true, canOverride: true, filter: 'active', search: '',
  tickets: [
    { id: 128, characterName: 'Marco Rossi', online: true, status: 'in_progress', statusLabel: 'In Bearbeitung', text: 'Mein Auto ist nach dem Unfall verschwunden und nicht in der Garage.', assigneeName: 'Lena Hoffmann', assigneeAccountId: 1, updatedAt: '18.12.2026 21:44' },
    { id: 127, characterName: 'Jay Carter', online: true, status: 'open', statusLabel: 'Offen', text: 'Frage zum Regelwerk: Darf ich als Zivilist eine Waffe offen tragen?', assigneeName: '', assigneeAccountId: null, updatedAt: '18.12.2026 21:31' },
    { id: 126, characterName: 'Sofia Wagner', online: false, status: 'open', statusLabel: 'Offen', text: 'Ich hänge nach dem Einloggen unter der Map fest.', assigneeName: '', assigneeAccountId: null, updatedAt: '18.12.2026 20:58' },
    { id: 125, characterName: 'Tom Becker', online: true, status: 'in_progress', statusLabel: 'In Bearbeitung', text: 'Item aus dem Kofferraum ist weg, nachdem der Server neu gestartet hat.', assigneeName: 'Max Brandt', assigneeAccountId: 2, updatedAt: '18.12.2026 20:12' },
  ],
};
const SUPPORT_DETAIL = {
  me: 1, canNotes: true, canOverride: true, online: true,
  ticket: { id: 128, characterName: 'Marco Rossi', accountName: 'marco_r', status: 'in_progress', statusLabel: 'In Bearbeitung', createdAt: '18.12.2026 21:30', assigneeName: 'Lena Hoffmann', assigneeAccountId: 1, nearby: 'Jay Carter (12 m)' },
  context: {
    at: '18.12.2026 21:30', position: { x: -1036.4, y: -2731.2, z: 20.1 }, dimension: 0, location: { zone: 'Los Santos International Airport', street: 'New Empire Way' },
    health: 64, armor: 0, dead: false, moneyHand: 870, moneyBank: 12400,
    vehicle: null, lastDeath: null, nearby: [{ name: 'Jay Carter', account: 'jayc', distance: 12 }], errors: [],
  },
  messages: [
    { id: 1, kind: 'player', authorName: 'Marco Rossi', createdAt: '18.12.2026 21:30', text: 'Mein Auto ist nach dem Unfall verschwunden und nicht in der Garage.' },
    { id: 2, kind: 'system', authorName: 'System', createdAt: '18.12.2026 21:33', text: 'Lena Hoffmann hat das Ticket übernommen.' },
    { id: 3, kind: 'support', authorName: 'Lena Hoffmann', createdAt: '18.12.2026 21:35', text: 'Hi Marco, ich schaue mir das an. Weißt du noch, wo der Unfall war?' },
    { id: 4, kind: 'player', authorName: 'Marco Rossi', createdAt: '18.12.2026 21:37', text: 'Am Flughafen, Kreuzung New Empire Way.' },
    { id: 5, kind: 'internal', authorName: 'Lena Hoffmann', createdAt: '18.12.2026 21:41', text: 'Fahrzeug wurde abgeschleppt – steht im Abschlepphof.' },
    { id: 6, kind: 'support', authorName: 'Lena Hoffmann', createdAt: '18.12.2026 21:44', text: 'Dein Wagen steht im Abschlepphof, ich habe dir einen Wegpunkt gesetzt.' },
  ],
};

/** Woche 8: Tutorial, Schritt 1 (character/tutorial.ts TUTORIAL_STEPS/TUTORIAL_KEYS, 7 Schritte, Belohnung 500 $) */
const TUTORIAL = {
  step: 1, total: 7, title: 'Willkommen auf IslandV', last: false, reward: 500, place: '',
  text: [
    'Dieses kurze Tutorial zeigt dir die wichtigsten Orte. Jeder Ort bekommt einen Wegpunkt auf der Karte – sobald du dort bist, geht es automatisch weiter. Du kannst auch jederzeit „Weiter“ wählen.',
    'Zum Anklicken der Knöpfe schaltest du mit F6 den Mauszeiger ein. Alternativ: /tutorial weiter, /tutorial skip (überspringen) und /tutorial (erneut anzeigen oder wiederholen).',
    'Die wichtigsten Tasten (änderbar unter Einstellungen → Tastenbelegung → FiveM):',
  ],
  keys: [
    ['E', 'Interagieren (Automat, Schalter, Tür, Menü)'], ['X', 'Interaktionsmenü (Person: Ausweis zeigen, Geld geben …)'], ['I', 'Inventar'],
    ['F2', 'Smartphone (Handy aus dem 24/7)'], ['F3', 'Laptop'], ['F4', 'Funkgerät'], ['F5 / N', 'Animationen'], ['F6', 'Mauszeiger ein/aus'],
    ['T', 'Chat'], ['Y', 'Sprachreichweite'], ['L / O', 'Fahrzeug auf-/abschließen / Motor'],
  ],
};

export const SCENES = [
  {
    week: 1, part: 1, name: 'charakter-editor', title: 'Der neue Charakter-Editor', subtitle: 'Große Farbfelder für Haare, Bart und Makeup – mit Erst- und Zweitfarbe',
    url: UI.replace("w=Szene", "w=CreateChar"),
    setup: `${FIND} const all = []; const walk = (v) => { all.push(v); v.$children.forEach(walk) }; walk(window.components.Windows);
      const cc = all.find((v) => v.$options.methods && v.$options.methods.tab && 'beautifyCharakter' in v); if (cc) cc.tab('hairy'); ${wait(700)}`,
  },
  {
    week: 1, part: 2, name: 'charselect', title: 'Deine Charaktere', subtitle: 'Alle Charaktere mit Geld und Spielzeit – und „Neuer Charakter“ direkt im Spiel',
    url: UI,
    setup: `${HIDE_HUD} ${showWindow('CharSelect', CHARSELECT)} ${FIND}
      const cs = find(window.components.Windows, 'CharSelect'); if (cs) cs.select(7); ${wait(500)}
      const st = document.createElement('style'); st.textContent = '.charselect_bg{left:50%!important;top:50%!important;transform:translate(-50%,-50%) scale(1.5)!important}'; document.head.appendChild(st);`,
  },
  {
    week: 1, part: 3, name: 'funk', title: 'Funk direkt im Spiel', subtitle: 'Kanäle, Push-to-Talk und Namen in Fraktionsfarbe – kein TeamSpeak mehr',
    url: UI,
    setup: `${showWindow('Funk', null)} ${FIND}
      const f = find(window.components.Windows, 'Funk'); f.setData(4711, true); ${wait(300)}
      window.components.FunkHud.setSpeakers(${JSON.stringify(JSON.stringify(FUNK_SPEAKERS))}); ${wait(400)}
      const st = document.createElement('style');
      st.textContent = '.radio_pos{position:fixed!important;left:34%!important;top:50%!important;right:auto!important;bottom:auto!important;transform:translate(-50%,-50%) scale(1.8)!important}.fh_box{right:auto!important;left:56%!important;top:38%!important;transform:scale(2.2);transform-origin:0 0}';
      document.head.appendChild(st);`,
  },
  {
    week: 2, part: 1, name: 'inventar', title: 'Ordnung im Rucksack', subtitle: 'Slot-Inventar mit Schnellplätzen, Gewicht und Kofferraum daneben',
    url: UI,
    setup: `${HIDE_HUD} ${showWindow('Inventory', INVENTORY)}`,
  },
  {
    week: 2, part: 2, name: 'tausch', title: 'Sicher tauschen', subtitle: 'Zug um Zug, alles oder nichts – angebotene Items sind gesperrt',
    url: UI,
    setup: `${HIDE_HUD} ${showWindow('Trade', TRADE)}
      const st = document.createElement('style'); st.textContent = '.trd_bg{zoom:1.25}'; document.head.appendChild(st); ${wait(300)}`,
  },
  {
    week: 2, part: 3, name: 'shop', title: '366 neue Item-Icons', subtitle: 'Jedes Item mit eigenem Icon – im Inventar, im Shop und in der Warenübersicht',
    url: UI,
    setup: `${HIDE_HUD} ${showWindow('Shop', SHOP)} ${FIND}
      const sh = find(window.components.Windows, 'Shop'); const it = sh.shopData.shopItems;
      for (const [i, n] of [[0, 3], [4, 2], [6, 1], [10, 1], [12, 1]]) for (let k = 0; k < n; k++) sh.addAmount(it[i]); ${wait(300)}
      const st = document.createElement('style'); st.textContent = '.shop_overall_top{zoom:1.1}'; document.head.appendChild(st);`,
  },
  {
    week: 3, part: 1, name: 'wo-ist', title: '„Wo ist?“', subtitle: 'Freunde teilen ihren Standort – nur, wenn beide zustimmen',
    url: UI,
    setup: `${HIDE_HUD} ${showWindow('Smartphone', null)} ${FIND}
      const p = find(window.components.Windows, 'Smartphone'); p.show('whereis'); ${wait(700)}
      const w = find(p, 'whereis'); w.setWhereis(${JSON.stringify(WHEREIS)}); ${wait(500)}
      const st = document.createElement('style');
      st.textContent = '.sp_pos{position:fixed!important;left:50%!important;top:50%!important;right:auto!important;bottom:auto!important;transform:translate(-50%,-50%) scale(1.75)!important}';
      document.head.appendChild(st);
      for (const el of document.querySelectorAll('*')) if (el.children.length === 0 && el.textContent.trim() === 'Raster ohne Kartenbild') el.style.display = 'none';`,
  },
  {
    week: 3, part: 2, name: 'islapic', title: 'IslaPic', subtitle: 'Das soziale Netzwerk von Los Santos – Beiträge, Likes, Kommentare und eigene Fotos',
    url: UI,
    setup: laptopApp({ id: 9, appName: 'IslaPic', page: 'SOCIAL', icon: 'islapic.svg' }, `
      s.setData('me', ${JSON.stringify(JSON.stringify(ISLAPIC_ME))}); ${wait(300)}
      s.setData('feed', ${JSON.stringify(JSON.stringify(ISLAPIC_FEED))}); ${wait(500)}
      s.openComments(s.posts[0]); ${wait(300)} s.setData('comments', ${JSON.stringify(JSON.stringify(ISLAPIC_COMMENTS))}); ${wait(300)}`),
  },
  {
    week: 3, part: 3, name: 'kalender', title: 'Kalender', subtitle: 'Events, Lotto-Ziehungen und Feiertagsaktionen der Woche – mit Erinnerung',
    url: UI,
    setup: phoneApp('calendar', `a.setData(${JSON.stringify(CALENDAR)}); ${wait(300)} a.open = 'e4@1';`),
  },
  {
    week: 4, part: 1, name: 'streifen', title: 'Streifen-Übersicht', subtitle: 'Alle Behörden auf einen Blick: Dienststärke, Leitstellen, DEFCON und Freigaben',
    url: UI,
    setup: `${HIDE_HUD} ${showWindow('Laptop', [{ id: 3, appName: 'Streifen', page: 'STREIFENAPP', icon: 'streifen.svg' }])} ${FIND}
      const l = find(window.components.Windows, 'Laptop'); l.openApp('STREIFENAPP'); ${wait(900)}
      const s = find(window.components.Windows, 'STREIFENAPP');
      s.setContexts({ ownFraction: 2, current: 2, contexts: [{ id: 2, label: 'SAPD' }, { id: 7, label: 'U.S.ARMY' }, { id: 99, label: 'Special Units' }] });
      s.setOverview(${JSON.stringify(STREIFEN_OVERVIEW)}); s.showOverview = true; ${wait(500)}`,
  },
  {
    week: 4, part: 2, name: 'justiz', title: 'Justiz-App', subtitle: 'Durchsuchungsbeschlüsse beantragen und genehmigen – dazu Kautionen, Anwälte und Zulassungen',
    url: UI,
    setup: laptopApp({ id: 4, appName: 'Justiz', page: 'JUSTICE', icon: 'justice.svg' }, `
      s.setData('base', ${JSON.stringify(JSON.stringify(JUSTICE_BASE))}); s.tab = 'warrants';
      s.setData('warrants', ${JSON.stringify(JSON.stringify(JUSTICE_WARRANTS))}); ${wait(300)}`),
  },
  {
    week: 4, part: 3, name: 'dienstzeit', title: 'Dienstzeiten', subtitle: 'Automatisch erfasst – die Leitung sieht alle Mitglieder und das Protokoll',
    url: UI,
    setup: laptopApp({ id: 5, appName: 'LSPD', page: 'LSPD', icon: 'lspd.png' }, `
      const sr = find(s, 'StaffRecords'); sr.kind = 'duty'; sr.memberName = 'Lena Hoffmann'; ${wait(200)}
      const dt = find(sr, 'DUTYTIME'); dt.setData('overview', ${JSON.stringify(JSON.stringify(DUTYTIME))}); ${wait(300)}
      const st = document.createElement('style'); st.textContent = '.dt_content > .dt_subtitle:last-of-type, .dt_content > table:last-of-type{display:none!important}'; document.head.appendChild(st);`),
  },
  {
    week: 5, part: 1, name: 'absturz', title: 'Abgestürzt.', subtitle: 'Militärflugzeug oder Helikopter – wer zuerst da ist, sichert die Ladung',
    url: UI,
    setup: `window.components.Announce.addNotification(JSON.stringify({ sender: 'Militärflugzeug-Absturz', text: 'Ein Militärflugzeug ist abgestürzt!', time: 600000, color: '#b5651d' })); ${wait(800)}
      const st = document.createElement('style'); st.textContent = '.announce_list{zoom:1.9}'; document.head.appendChild(st); ${wait(300)}`,
  },
  {
    week: 5, part: 2, name: 'auftragsbrett', title: 'Auftragsbrett', subtitle: 'Anonyme Aufträge unter Decknamen – die Belohnung ist sicher hinterlegt',
    url: UI,
    setup: laptopApp({ id: 6, appName: 'Aufträge', page: 'CONTRACTS', icon: 'contracts.svg' }, `
      s.setData('data', ${JSON.stringify(JSON.stringify(CONTRACTS))}); ${wait(300)}`),
  },
  {
    week: 5, part: 3, name: 'hehler', title: 'Ab zum Hehler', subtitle: 'Schmuck und Uhren gegen Bargeld – mit Tageslimit und Risiko',
    url: UI,
    setup: `${HIDE_HUD} ${showWindow('NativeUI', FENCE_MENU)}
      const st = document.createElement('style');
      st.textContent = '.native_bg{top:50%!important;right:auto!important;left:50%!important;transform:translate(-50%,-50%) scale(1.7)!important}';
      document.head.appendChild(st); ${FIND}
      const n = find(window.components.Windows, 'NativeUI'); n.selected = 4; n.selectedID = 4; ${wait(300)}`,
  },
  {
    week: 6, part: 1, name: 'rennen', title: 'Rundenzeit läuft', subtitle: 'Zeitfahren mit Checkpoints, Saison-Wertung und Bestenliste',
    url: UI,
    setup: `const rh = window.components.RaceHud;
      rh.setData(JSON.stringify({ state: 'running', name: 'Vinewood Hills Sprint', total: 18, cp: 11, lap: 2, laps: 3, elapsed: 83420, note: 'Bestzeit: 2:04.310' })); ${wait(400)}
      rh.clearTimers(); rh.now = rh.startedAt + 83420; ${wait(200)}
      const st = document.createElement('style'); st.textContent = '.rh_box{position:fixed!important;left:50%!important;top:46%!important;right:auto!important;transform:translate(-50%,-50%) scale(2.6)!important}'; document.head.appendChild(st); ${wait(300)}`,
  },
  {
    week: 6, part: 2, name: 'lotterie', title: 'Staatslotterie', subtitle: 'Jackpot, Lose am Lotto-Stand am Würfelpark, Ziehung live',
    url: UI,
    setup: phoneApp('lottery', `a.setData(${JSON.stringify(LOTTERY)});`),
  },
  {
    week: 6, part: 3, name: 'wettbewerbe', title: 'Angeln & Jagd', subtitle: 'Wochen-Ranglisten – die Sieger bekommen automatisch Geld',
    url: UI,
    setup: phoneApp('competitions', `a.setData(${JSON.stringify(COMPETITIONS)});`),
  },
  {
    week: 7, part: 1, name: 'ucp', title: 'Dein Account im Browser', subtitle: 'Charaktere, Visum, Payday-Countdown, Fahrzeuge und Häuser – auch ohne einzuloggen',
    url: `${WEB}/ucp`, ui: false, before: UCP_FETCH_MOCK, loadMs: 3500,
    // Kopfzeile: Profilbild mit Anfangsbuchstaben, Menü aufgeklappt
    setup: `document.querySelector('.acct .avatar')?.click(); ${wait(500)}`,
  },
  {
    week: 7, part: 2, name: 'regelwerk', title: 'Regelwerk auf der Website', subtitle: 'Vier Kategorien mit Regelnummern und Suche',
    url: `${WEB}/regelwerk`, ui: false, loadMs: 3500,
  },
  {
    week: 7, part: 3, name: 'support', title: 'Support mit Live-Chat', subtitle: 'Tickets mit Verlauf – das Team sieht sofort, wo du bist und was passiert ist',
    url: UI,
    setup: laptopApp({ id: 7, appName: 'Support', page: 'SUPPORT', icon: 'support.png' }, `
      s.setData('tickets', ${JSON.stringify(JSON.stringify(SUPPORT_TICKETS))}); s.openTicketId = 128;
      s.setData('ticketDetail', ${JSON.stringify(JSON.stringify(SUPPORT_DETAIL))}); ${wait(300)}
      s.setData('liveChat', ${JSON.stringify(JSON.stringify({ ticketId: 128, partnerName: 'Marco Rossi', partnerAccount: 'marco_r', lines: [] }))}); ${wait(300)}
      for (const d of document.querySelectorAll('details')) d.open = true; ${wait(200)}
      const m = document.querySelector('.tk_messages'); if (m) m.scrollTop = m.scrollHeight;`),
  },
  {
    week: 8, part: 1, name: 'tutorial', title: 'Tutorial in 7 Schritten', subtitle: 'Der Einstieg für neue Spieler – mit 500 $ am Ende',
    url: UI,
    setup: `${HIDE_HUD} window.components.Tutorial.setData(${JSON.stringify(JSON.stringify(TUTORIAL))}); ${wait(400)}
      const st = document.createElement('style'); st.textContent = '.tut_pos{position:fixed!important;left:50%!important;top:50%!important;right:auto!important;bottom:auto!important;transform:translate(-50%,-50%) scale(1.7)!important}'; document.head.appendChild(st);`,
  },
  {
    week: 8, part: 2, name: 'startpaket', title: 'Startpaket', subtitle: '10.000 $, eigenes Auto und Grundausstattung – dazu 7 Tage Login-Bonus',
    url: UI,
    setup: `const n = window.components.Notification;
      n.addNotification(JSON.stringify({ color: 'green', header: 'Willkommen auf IslandV', text: 'Dein Startpaket: 10.000 $ aufs Konto, 1 × Verbandskasten, 5 × Wasser, 5 × Burger, Starterfahrzeug in der Garage am Flughafen.', time: 600000 })); ${wait(300)}
      n.addNotification(JSON.stringify({ color: 'green', header: 'Login-Bonus', text: 'Tag 1 von 7: 1.500 $ aufs Konto.', time: 600000 })); ${wait(600)}
      const st = document.createElement('style'); st.textContent = '.notification_pos{position:fixed!important;left:50%!important;top:46%!important;right:auto!important;bottom:auto!important;transform:translate(-50%,-50%) scale(2.6)!important}'; document.head.appendChild(st); ${wait(300)}`,
  },
  {
    // Collage aus Bild 1 der Wochen 1–7 (entstehen im selben Lauf davor; ohne Titelbalken der Einzelbilder)
    week: 8, part: 3, name: 'willkommen', title: 'Willkommen zurück auf IslandV', subtitle: 'Alles neu, alles drin – bald geht es los. Alle Infos im Discord',
    url: 'about:blank', ui: false, loadMs: 300,
    setup: () => {
      const tiles = SHOTS.map((n) => `<div style="overflow:hidden;border-radius:8px;min-height:0;box-shadow:0 8px 28px rgba(0,0,0,.6);border:1px solid rgba(255,255,255,.08)"><img src="${readPng(n)}" style="width:100%;display:block;aspect-ratio:1920/896;object-fit:cover;object-position:50% 0"></div>`).join('')
        // 8. Kachel: Logo statt eines Bildes
        + `<div style="grid-column:span 2;display:flex;align-items:center;justify-content:center;border-radius:8px;background:rgba(14,19,24,.82);border:1px solid #4f6c82"><img src="data:image/webp;base64,${readFileSync(resolve(OUT_DIR, '..', '..', '..', '..', 'web', 'public', 'logo-islandv.webp')).toString('base64')}" style="height:72%"></div>`;
      return `const app = document.createElement('div'); app.id = 'app';
        app.innerHTML = ${JSON.stringify(`<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:22px;padding:30px 46px;height:100%;align-content:center;box-sizing:border-box">${tiles}</div>`)};
        document.body.style.margin = '0'; document.body.appendChild(app);
        const st = document.createElement('style'); st.textContent = 'body>#app{box-shadow:none!important;background:transparent!important}'; document.head.appendChild(st); ${wait(600)}`;
    },
  },
];
