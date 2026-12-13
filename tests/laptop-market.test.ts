import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * Marktplatz / Kleinanzeigen im Tablet (12.12.2026): Anzeige aufgeben mit Gebühr, Liste mit Filter/Suche, eigene
 * Anzeigen, Ablauf, Limit, Spam-Schutz, Moderation. Datenbank im Speicher nachgebildet.
 * 13.12.2026: Gebühr immer vom Bankkonto (keine Zahlungsauswahl), Inserent nur als Initialen, Suche ohne Namen.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

/* ---------- market_ads im Speicher ---------- */
let ads: (Row & { expired?: boolean })[] = [];
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let failInsert = false;
const queried: string[] = [];
const active = (a: Row & { expired?: boolean }) => a.status === 'active' && !a.expired;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queried.push(sql);
    if (!sql.includes('`market_ads`')) return [];
    if (sql.includes('COUNT(*)')) return [{ n: ads.filter((a) => a.character_id === params[0] && active(a)).length }] as unknown as T[];
    if (sql.includes('`id` = ? AND `status` = \'active\' LIMIT 1')) return ads.filter((a) => a.id === params[0] && a.status === 'active') as T[];
    if (sql.includes('WHERE `character_id` = ?')) return ads.filter((a) => a.character_id === params[0]).map((a) => ({ ...a, expired: a.expired ? 1 : 0 })).reverse() as unknown as T[];
    let rows = ads.filter(active);
    let i = 0;
    if (sql.includes('`category` = ?')) rows = rows.filter((a) => a.category === params[i++]);
    if (sql.includes('LIKE')) {
      const like = String(params[i]).replaceAll('%', '').toLowerCase();
      rows = rows.filter((a) => String(a.title).toLowerCase().includes(like) || String(a.text).toLowerCase().includes(like));
    }
    return [...rows].reverse() as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('INSERT INTO `market_ads`') && failInsert) throw new Error('DB weg');
    if (sql.startsWith('INSERT INTO `market_ads`')) {
      const [character_id, account_id, author_name, category, title, text, price, phone_number, fee] = params;
      const id = ads.length + 1;
      ads.push({ id, character_id, account_id, author_name, category, title, text, price, phone_number, fee, status: 'active', created_at: '2026-12-12 20:00:00', expires_at: '2026-12-19 20:00:00' });
      return { affectedRows: 1, insertId: id };
    }
    if (sql.startsWith("UPDATE `market_ads` SET `status` = 'deleted'")) {
      const a = ads.find((x) => x.id === params[1] && x.character_id === params[2] && x.status === 'active');
      if (a) a.status = 'deleted';
      return { affectedRows: a ? 1 : 0, insertId: 0 };
    }
    if (sql.startsWith("UPDATE `market_ads` SET `status` = 'removed'")) {
      const a = ads.find((x) => x.id === params[2] && x.status === 'active');
      if (a) Object.assign(a, { status: 'removed', delete_reason: params[1] });
      return { affectedRows: a ? 1 : 0, insertId: 0 };
    }
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let seller: Ch; // src 1, Spieler mit Tablet
let buyer: Ch; // src 2, Spieler mit Tablet
let mod: Ch; // src 3, Teamlevel 3 ohne Tablet
let noTab: Ch; // src 4, ohne Tablet
let M: typeof import('../src/server/laptop/market');
let E: typeof import('../src/server/core/events');

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const lastData = (src: number) => {
  const e = to(src, 'laptop_market_setData').at(-1);
  return e ? (JSON.parse(String(e.args[1])) as { info: Record<string, unknown>; ads: Row[]; own: Row[]; category: string; search: string }) : undefined;
};
const create = (src: number, category = 'vehicles', title = 'Sultan RS', text = 'Top Zustand, voll getunt', price: unknown = 25000) =>
  call('laptop_market_create', src, category, title, text, price);
const paymentWindows = (src: number) => to(src, 'window_show').filter((e) => e.args[0] === 'PaymentSelection');
const seed = (characterId: number, n: number, extra: Partial<Row> = {}) => {
  for (let k = 0; k < n; k++) ads.push({ id: ads.length + 1, character_id: characterId, account_id: characterId / 10, author_name: 'X', category: 'items', title: `Alt ${k}`, text: 'Alte Anzeige Text', price: 1, phone_number: 1, status: 'active', created_at: '2026-12-01 10:00:00', expires_at: '2026-12-08 10:00:00', ...extra });
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  M = await import('../src/server/laptop/market');
  E = await import('../src/server/core/events');
  (await import('../src/server/laptop/core')).registerLaptopCore(); // registriert den Marktplatz
  (await import('../src/server/economy/payment')).registerPayment();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const { setAdminLevel } = await import('../src/server/core/permissions');
  const mk = (src: number, first: string, level: number, tablet: boolean): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = `${first}Acc`;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.phoneNumber = 5550000 + src;
    if (tablet) c.inv.addItem(3, 1);
    chars.characters.set(p.accountId, c);
    setAdminLevel(p, level);
    return c;
  };
  seller = mk(1, 'Sina', 0, true);
  buyer = mk(2, 'Ben', 0, true);
  mod = mk(3, 'Mona', 3, false);
  noTab = mk(4, 'Nils', 0, false);
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  ads = [];
  M.clearMarketCooldowns();
  for (const c of [seller, buyer, mod, noTab]) {
    E.clearPlayerEventState(c.player); // Event-Ratenbegrenzung je Test zurücksetzen (viele Anzeigen nacheinander)
    c.moneyBank = 1000;
    c.moneyHand = 0;
  }
  seller.phoneNumber = 5550001;
});

describe('Anzeige aufgeben', () => {
  it('Gebühr 50 $ direkt vom Bankkonto (keine Zahlungsauswahl), sofort online mit Telefonnummer des Charakters', async () => {
    seller.moneyHand = 1000;
    await create(1);
    expect(paymentWindows(1)).toHaveLength(0);
    expect(seller.moneyBank).toBe(950);
    expect(seller.moneyHand).toBe(1000); // Bargeld bleibt unberührt
    expect(ads[0]).toMatchObject({ character_id: 100, account_id: 10, author_name: 'Sina Test', category: 'vehicles', title: 'Sultan RS', price: 25000, phone_number: 5550001, fee: 50, status: 'active' });
    expect(executed.find((e) => e.sql.startsWith('INSERT INTO `market_ads`'))!.params.at(-1)).toBe(7); // Laufzeit 7 Tage
    expect(texts(1).some((t) => t.includes('ist online (#1)') && t.includes('Gebühr: 50 $ vom Bankkonto'))).toBe(true);
    expect(seller.atmHistory.at(-1)).toMatchObject({ title: 'Marktplatz: Anzeigengebühr „Sultan RS“', amount: -50 });
    expect(lastData(1)!.own.map((a) => a.title)).toEqual(['Sultan RS']); // App aktualisiert
  });

  it('zu wenig Bankguthaben: klare Meldung, nichts gebucht – Bargeld zählt nicht', async () => {
    seller.moneyBank = 49;
    seller.moneyHand = 10_000;
    await create(1);
    expect(texts(1)).toContain('Die Gebühr von 50 $ wird vom Bankkonto abgebucht – dein Kontoguthaben reicht nicht aus. Es wurde nichts gebucht.');
    expect(ads).toHaveLength(0);
    expect(seller.moneyBank).toBe(49);
    expect(seller.moneyHand).toBe(10_000);
    expect(paymentWindows(1)).toHaveLength(0);
    // kein Abstand reserviert
    seller.moneyBank = 1000;
    await create(1);
    expect(ads).toHaveLength(1);
  });

  it('Speicherfehler nach der Abbuchung: sofortige Erstattung, kein Abstand', async () => {
    failInsert = true;
    try {
      await create(1);
    } finally {
      failInsert = false;
    }
    expect(ads).toHaveLength(0);
    expect(seller.moneyBank).toBe(1000);
    expect(texts(1)).toEqual(expect.arrayContaining(['Die Anzeige konnte nicht gespeichert werden – die Gebühr von 50 $ wurde erstattet.', 'Der Marktplatz ist gerade nicht erreichbar.']));
    expect(seller.atmHistory.slice(-2).map((h) => h.amount)).toEqual([-50, 50]);
    await create(1);
    expect(ads).toHaveLength(1);
  });

  it('Preis wird kaufmännisch auf ganze Dollar gerundet, Texte bereinigt', async () => {
    await create(1, 'services', '  Taxi\u0000 Fahrt  ', 'Fahre dich   überall hin', 99.5);
    expect(ads[0]).toMatchObject({ title: 'Taxi Fahrt', text: 'Fahre dich überall hin', price: 100 });
  });

  it('Validierung serverseitig', async () => {
    await create(1, 'drogen');
    await create(1, 'items', 'ab');
    await create(1, 'items', 'Titel ok', 'kurz');
    await create(1, 'items', 'Titel ok', 'Text lang genug', 100_000_001);
    await create(1, 'items', 'Titel ok', 'Text lang genug', -5);
    expect(to(1, 'window_show')).toHaveLength(0);
    expect(texts(1)).toEqual(expect.arrayContaining(['Bitte eine Kategorie wählen.', 'Titel: 3–60 Zeichen.', 'Text: 10–500 Zeichen.']));
    expect(M.validateAd('wanted', 'Suche Haus', 'In Vinewood, max 500k', 0)).toEqual({ category: 'wanted', title: 'Suche Haus', text: 'In Vinewood, max 500k', price: 0 });
  });

  it('ohne Tablet oder Telefonnummer nicht möglich', async () => {
    await create(4);
    expect(texts(4)).toContain('Dafür brauchst du ein Tablet.');
    seller.phoneNumber = 0;
    await create(1);
    expect(texts(1)).toContain('Du brauchst eine Telefonnummer, damit man dich erreichen kann.');
  });

  it('max. 5 aktive Anzeigen; abgelaufene zählen nicht', async () => {
    seed(100, 5);
    await create(1);
    expect(texts(1)).toContain('Du hast bereits 5 aktive Anzeigen – lösche zuerst eine.');
    expect(seller.moneyBank).toBe(1000); // abgelehnt → nichts gebucht
    ads[0]!.expired = true;
    await create(1);
    expect(ads.filter((a) => a.title === 'Sultan RS')).toHaveLength(1);
    expect(seller.moneyBank).toBe(950);
  });

  it('Spam-Schutz: Abstand zwischen zwei Anzeigen; ohne Guthaben keine Anzeige', async () => {
    await create(1);
    await create(1, 'items', 'Zweite Anzeige', 'Noch ein Angebot hier');
    expect(texts(1).some((t) => t.startsWith('Bitte warte noch'))).toBe(true);
    expect(seller.moneyBank).toBe(950); // nur einmal gebucht
    buyer.moneyBank = 10;
    await create(2);
    expect(texts(2)).toContain('Die Gebühr von 50 $ wird vom Bankkonto abgebucht – dein Kontoguthaben reicht nicht aus. Es wurde nichts gebucht.');
  });
  it('parallele Anfragen umgehen Limit und Abstand nicht (In-Flight-Sperre)', async () => {
    const fee = M.MARKET_FEE as unknown as { get: () => number };
    const orig = fee.get;
    fee.get = () => 0; // kostenlos: Prüfen + Speichern direkt
    try {
      seed(100, 4);
      await Promise.all([create(1, 'items', 'Erste parallel'), create(1, 'items', 'Zweite parallel'), create(1, 'items', 'Dritte parallel')]);
      expect(ads.filter((x) => String(x.title).endsWith('parallel'))).toHaveLength(1);
      expect(texts(1).some((t) => t.includes('wird gerade bearbeitet') || t.startsWith('Bitte warte noch'))).toBe(true);
    } finally {
      fee.get = orig;
    }
  });

  it('parallele Anfragen mit Gebühr: nur eine Anzeige, nur einmal abgebucht', async () => {
    await Promise.all([create(1, 'items', 'Eins parallel'), create(1, 'items', 'Zwei parallel'), create(1, 'items', 'Drei parallel')]);
    expect(ads.filter((x) => String(x.title).endsWith('parallel'))).toHaveLength(1);
    expect(seller.moneyBank).toBe(950);
  });

  it('abgelehnte Anzeige (Limit) reserviert keinen Abstand und bucht nichts', async () => {
    seed(100, 5);
    await create(1);
    expect(seller.moneyBank).toBe(1000);
    ads.splice(0, 2); // zwei alte gelöscht → wieder Platz
    await create(1, 'items', 'Neuer Versuch');
    expect(texts(1).some((t) => t.startsWith('Bitte warte noch'))).toBe(false);
    expect(ads.some((a) => a.title === 'Neuer Versuch')).toBe(true);
  });

  it('Abstands-Zeitstempel fällt beim Verlassen weg', async () => {
    await create(1);
    const { hooks } = await import('../src/server/core/hooks');
    await hooks.playerLeaving.run(seller.player);
    emitted.length = 0;
    await create(1, 'items', 'Nach Reconnect');
    expect(texts(1).some((t) => t.startsWith('Bitte warte noch'))).toBe(false);
    expect(ads.some((a) => a.title === 'Nach Reconnect')).toBe(true);
  });
});

describe('Liste, eigene Anzeigen, Löschen', () => {
  beforeEach(() => {
    seed(100, 1, { category: 'vehicles', title: 'Elegy', text: 'Sportwagen in Rot' });
    seed(200, 1, { category: 'realestate', title: 'Haus', text: 'Villa am Strand' });
    seed(200, 1, { category: 'items', title: 'Abgelaufen', expired: true });
  });

  it('Liste mit Filter und Suche, ohne abgelaufene; eigene Anzeigen mit Status', async () => {
    await call('laptop_market_list', 2, '', '');
    const all = lastData(2)!;
    expect(all.ads.map((a) => a.title)).toEqual(['Haus', 'Elegy']);
    expect(all.ads.find((a) => a.title === 'Haus')).toMatchObject({ own: true, phone: 1, categoryLabel: 'Immobilien' });
    expect(all.own.map((a) => [a.title, a.status])).toEqual([
      ['Abgelaufen', 'expired'],
      ['Haus', 'active'],
    ]);
    expect(all.info).toMatchObject({ fee: 50, maxActive: 5, durationDays: 7, phone: 5550002, canModerate: false });
    await call('laptop_market_list', 2, 'vehicles', '');
    expect(lastData(2)!.ads.map((a) => a.title)).toEqual(['Elegy']);
    await call('laptop_market_list', 2, '', 'strand');
    expect(lastData(2)!.ads.map((a) => a.title)).toEqual(['Haus']);
    // 13.12.2026: Suche nur in Titel und Text (nicht im Namen)
    await call('laptop_market_list', 2, '', 'Sina');
    expect(lastData(2)!.ads).toEqual([]);
    const search = queried.filter((q) => q.includes('LIKE')).at(-1)!;
    expect(search).toContain('(`title` LIKE ? OR `text` LIKE ?)');
    expect(search).not.toContain('`author_name` LIKE');
    await call('laptop_market_list', 4, '', '');
    expect(lastData(4)).toBeUndefined(); // ohne Tablet
  });

  it('nur eigene Anzeigen löschen', async () => {
    await call('laptop_market_delete', 2, 1); // gehört Sina
    expect(ads[0]!.status).toBe('active');
    expect(texts(2)).toContain('Anzeige nicht gefunden oder bereits gelöscht.');
    await call('laptop_market_delete', 2, 2);
    expect(ads[1]!.status).toBe('deleted');
    expect(texts(2)).toContain('Anzeige gelöscht.');
  });

  it('Moderation nur mit Recht, mit Grund; Ersteller wird informiert', async () => {
    await call('laptop_market_moderate', 2, 1, 'Spam');
    expect(ads[0]!.status).toBe('active');
    await call('laptop_market_moderate', 3, 1, 'x');
    expect(texts(3)).toContain('Bitte einen Grund angeben.');
    await call('laptop_market_moderate', 3, 1, 'Verstoß gegen Regeln');
    expect(ads[0]).toMatchObject({ status: 'removed', delete_reason: 'Verstoß gegen Regeln' });
    expect(texts(1)).toContain('Deine Anzeige „Elegy“ wurde vom Team entfernt. Grund: Verstoß gegen Regeln');
    expect(executed.some((e) => e.sql.includes('log_admin'))).toBe(true);
    expect(lastData(3)!.info.canModerate).toBe(true); // Moderation auch ohne Tablet
  });
});

describe('Inserent nur als Initialen (13.12.2026)', () => {
  it('authorInitials: Vorname-Initial + Nachname-Initial', () => {
    expect(M.authorInitials('Max Mustermann')).toBe('M. M.');
    expect(M.authorInitials('  anna   maria von berg ')).toBe('A. B.');
    expect(M.authorInitials('Ölaf Übel')).toBe('Ö. Ü.');
    expect(M.authorInitials('Cher')).toBe('C.');
    expect(M.authorInitials('')).toBe('Unbekannt');
  });

  it('Liste und eigene Anzeigen enthalten den vollen Namen nicht', async () => {
    await create(1);
    await call('laptop_market_list', 2, '', '');
    const d = lastData(2)!;
    expect(d.ads[0]).toMatchObject({ title: 'Sultan RS', author: 'S. T.', phone: 5550001, own: false });
    const raw = String(to(2, 'laptop_market_setData').at(-1)!.args[1]);
    expect(raw).not.toContain('Sina Test');
    expect(String(to(1, 'laptop_market_setData').at(-1)!.args[1])).not.toContain('Sina Test');
  });
});
